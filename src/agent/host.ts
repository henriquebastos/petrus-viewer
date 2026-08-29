/**
 * AgentHost — browser-side handler for the Petrus agent protocol.
 *
 * Handles incoming protocol messages from external clients and produces
 * responses/events. This module intentionally does NOT depend on React
 * or the full Zustand store type — it receives a minimal read-only
 * store snapshot via `getStore()`.
 */

import type { NodeId, ViewState } from "../types";
import {
  type AgentStoreSnapshot,
  type AgentCapability,
  type CanvasEdgeSnapshot,
  type CanvasInspectRequest,

  type CanvasSnapshot,
  type DocumentChangedEvent,
  type DocumentExportResult,
  type DocumentInspectRequest,
  type DocumentOpenRequest,
  type DocumentSnapshot,
  type MutationApplyRequest,
  type MutationOperation,
  type MutationPreviewRequest,
  type SimulationCommand,
  type TraceImportRequest,
  type PetrusAgentEvent,
  type PetrusAgentRequest,
  type PetrusAgentResponse,
  type Point,
  type SubscriptionChannel,
  type SubscriptionCloseRequest,
  type SubscriptionOpenRequest,
  createErrorResponse,
  createEvent,
  createSuccessResponse,
  selectedEdgeToRef,
} from "./protocol";
import { previewMutations } from "./mutationOps";
import { walkSchema } from "../utils/netpath";

// AgentStoreSnapshot is defined in protocol.ts to avoid circular imports
export type { AgentStoreSnapshot } from "./protocol";

/**
 * Callback to execute simulation commands against the store.
 */
export type SimulationExecutor = (command: SimulationCommand) => { currentStateIndex: number | null };

/**
 * Callback to import a runtime trace into the store.
 * Returns the number of imported states.
 */
export type TraceImporter = (runtimeState: unknown, opts: { workflowId?: string; runId?: string }) => { importedStates: number };

/**
 * Callback to execute mutation operations against the store.
 * Returns true if all operations applied successfully.
 * Throws or returns false on failure.
 */
export type MutationExecutor = (operations: MutationOperation[]) => boolean;

/** Callback to open a file in the editor (parse + load + resolve refs). */
export type FileOpener = (content: string, filePath?: string) => void | Promise<void>;

/** Callback to serialize the current net in the editor's JSON file format. */
export type FileExporter = () => DocumentExportResult | Promise<DocumentExportResult>;

export interface AgentHostOptions {
  getStore: () => AgentStoreSnapshot;
  executeMutations?: MutationExecutor;
  executeSimulation?: SimulationExecutor;
  importTrace?: TraceImporter;
  executeUndo?: () => void;
  executeRedo?: () => void;
  openFile?: FileOpener;
  exportFile?: FileExporter;
}

const FOUNDATION_CAPABILITIES: AgentCapability[] = [
  "inspect-document",
  "inspect-canvas",
  "inspect-selection",
  "inspect-simulation",
  "subscriptions",
];

function tupleToPoint(tuple: [number, number]): Point {
  return { x: tuple[0], y: tuple[1] };
}

function getLocalName(id: string): string {
  const parts = id.split(".");
  return parts[parts.length - 1];
}

function generateSessionId(): string {
  const bytes = new Uint8Array(8);
  if (typeof globalThis.crypto !== "undefined") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    // Fallback for environments without Web Crypto
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export class AgentHost {
  readonly #getStore: () => AgentStoreSnapshot;
  readonly #executeMutations: MutationExecutor | null;
  readonly #executeSimulation: SimulationExecutor | null;
  readonly #importTrace: TraceImporter | null;
  readonly #executeUndo: (() => void) | null;
  readonly #executeRedo: (() => void) | null;
  readonly #openFile: FileOpener | null;
  readonly #exportFile: FileExporter | null;
  readonly #sessionId: string;
  #connected = false;
  #revision = 0;
  #subscriptionCounter = 0;
  #previewCounter = 0;
  readonly #subscriptions = new Map<string, SubscriptionChannel>();
  readonly #previews = new Map<string, { operations: MutationOperation[]; baseRevision: string | null; createdAt: number }>();

  constructor(options: AgentHostOptions) {
    this.#getStore = options.getStore;
    this.#executeMutations = options.executeMutations ?? null;
    this.#executeSimulation = options.executeSimulation ?? null;
    this.#importTrace = options.importTrace ?? null;
    this.#executeUndo = options.executeUndo ?? null;
    this.#executeRedo = options.executeRedo ?? null;
    this.#openFile = options.openFile ?? null;
    this.#exportFile = options.exportFile ?? null;
    this.#sessionId = generateSessionId();
  }

  #nextRevision(): string {
    return `rev-${++this.#revision}`;
  }

  #capabilities(): AgentCapability[] {
    const capabilities = [...FOUNDATION_CAPABILITIES];
    if (this.#openFile) capabilities.push("open-file");
    if (this.#exportFile) capabilities.push("export-file");
    return capabilities;
  }

  get sessionId(): string {
    return this.#sessionId;
  }

  get connected(): boolean {
    return this.#connected;
  }

  /**
   * Called when a client connects. Returns initial events to send.
   */
  connect(): PetrusAgentEvent[] {
    this.#connected = true;
    const store = this.#getStore();

    return [
      createEvent({
        event: "agent.ready" as const,
        payload: {
          sessionId: this.#sessionId,
          mode: store.mode,
          capabilities: this.#capabilities(),
        },
      }),
    ];
  }

  /**
   * Called when a client disconnects. Returns subscription.closed events.
   */
  disconnect(): PetrusAgentEvent[] {
    this.#connected = false;
    const events: PetrusAgentEvent[] = [];
    for (const [subId, channel] of this.#subscriptions) {
      events.push(
        createEvent({
          event: "subscription.closed" as const,
          payload: { subscriptionId: subId, channel, reason: "disconnect" },
        }),
      );
    }
    this.#subscriptions.clear();
    // Invalidate all previews on disconnect
    for (const [previewId] of this.#previews) {
      events.push(
        createEvent({
          event: "preview.invalidated" as const,
          payload: { previewId, reason: "disconnect" },
        }),
      );
    }
    this.#previews.clear();
    return events;
  }

  /**
   * Handle an incoming agent request and return a response.
   */
  handleMessage(message: PetrusAgentRequest): PetrusAgentResponse | Promise<PetrusAgentResponse> {
    const { requestId, action } = message;

    switch (action) {
      case "agent.handshake":
        return this.#handleHandshake(requestId);

      case "document.open":
        return this.#handleDocumentOpen(requestId, message.params as DocumentOpenRequest);

      case "document.export":
        return this.#handleDocumentExport(requestId);

      case "document.inspect":
        return this.#handleDocumentInspect(requestId, message.params as DocumentInspectRequest);

      case "canvas.inspect":
        return this.#handleCanvasInspect(requestId, message.params as CanvasInspectRequest);

      case "selection.inspect":
        return this.#handleSelectionInspect(requestId);

      case "simulation.inspect":
        return this.#handleSimulationInspect(requestId);

      case "mutation.preview":
        return this.#handleMutationPreview(requestId, message.params as MutationPreviewRequest);

      case "mutation.apply":
        return this.#handleMutationApply(requestId, message.params as MutationApplyRequest);

      case "simulation.command":
        return this.#handleSimulationCommand(requestId, message.params as SimulationCommand);

      case "trace.import":
        return this.#handleTraceImport(requestId, message.params as TraceImportRequest);

      case "subscription.open":
        return this.#handleSubscriptionOpen(requestId, message.params as SubscriptionOpenRequest);

      case "subscription.close":
        return this.#handleSubscriptionClose(requestId, message.params as SubscriptionCloseRequest);

      case "schema.undo":
        return this.#handleSchemaUndo(requestId);

      case "schema.redo":
        return this.#handleSchemaRedo(requestId);

      default:
        return createErrorResponse(requestId, action, {
          code: "unknown-action",
          message: `Action "${action}" is not yet implemented`,
        });
    }
  }

  #handleHandshake(requestId: string): PetrusAgentResponse {
    const store = this.#getStore();

    return createSuccessResponse({
      requestId,
      action: "agent.handshake" as const,
      result: {
        sessionId: this.#sessionId,
        mode: store.mode,
        capabilities: this.#capabilities(),
      },
    });
  }

  async #handleDocumentOpen(requestId: string, params: DocumentOpenRequest): Promise<PetrusAgentResponse> {
    if (!this.#openFile) {
      return createErrorResponse(requestId, "document.open", {
        code: "forbidden",
        message: "File opening is not available",
      });
    }
    try {
      await this.#openFile(params.content, params.filePath);
      return createSuccessResponse({
        requestId,
        action: "document.open" as const,
        result: { netName: "(loading)" },
      });
    } catch (err: unknown) {
      return createErrorResponse(requestId, "document.open", {
        code: "invalid-payload",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async #handleDocumentExport(requestId: string): Promise<PetrusAgentResponse> {
    if (!this.#exportFile) {
      return createErrorResponse(requestId, "document.export", {
        code: "forbidden",
        message: "File export is not available",
      });
    }
    try {
      const result = await this.#exportFile();
      return createSuccessResponse({
        requestId,
        action: "document.export" as const,
        result,
      });
    } catch (err: unknown) {
      return createErrorResponse(requestId, "document.export", {
        code: "invalid-payload",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  #handleDocumentInspect(requestId: string, params: DocumentInspectRequest): PetrusAgentResponse {
    const store = this.#getStore();
    const snapshot: DocumentSnapshot = {
      revision: this.#nextRevision(),
      mode: store.mode,
      selection: {
        nodeIds: store.selectedNodeIds.map(String),
        edge: selectedEdgeToRef(store.selectedEdge),
        focusedSubnet: store.focusedSubnet,
      },
    };

    if (params.includeSchema) {
      snapshot.netSchema = store.netSchema;
    }
    if (params.includeViewState) {
      snapshot.viewState = store.viewState;
    }
    if (params.includeRuntime) {
      snapshot.state = store.state;
    }
    if (params.includeRefViewStates) {
      snapshot.refViewStates = store.refViewStates as Record<string, ViewState>;
    }

    return createSuccessResponse({
      requestId,
      action: "document.inspect" as const,
      result: { snapshot },
    });
  }

  #handleSelectionInspect(requestId: string): PetrusAgentResponse {
    const store = this.#getStore();
    return createSuccessResponse({
      requestId,
      action: "selection.inspect" as const,
      result: {
        selection: {
          nodeIds: store.selectedNodeIds.map(String),
          edge: selectedEdgeToRef(store.selectedEdge),
          focusedSubnet: store.focusedSubnet,
        },
      },
    });
  }

  #handleSimulationInspect(requestId: string): PetrusAgentResponse {
    const store = this.#getStore();
    return createSuccessResponse({
      requestId,
      action: "simulation.inspect" as const,
      result: {
        revision: this.#nextRevision(),
        mode: store.mode,
        state: store.state,
        terminalPlace: store.terminalPlace ?? null,
        isTerminal: store.isTerminal ?? false,
      },
    });
  }

  #handleCanvasInspect(requestId: string, params: CanvasInspectRequest): PetrusAgentResponse {
    const store = this.#getStore();
    const includeNodes = params.includeNodes !== false;
    const includeEdges = params.includeEdges !== false;
    const revision = this.#nextRevision();

    const canvas: CanvasSnapshot = {
      revision,
      viewport: {
        zoom: store.viewState.zoom ?? 1,
        pan: tupleToPoint(store.viewState.pan ?? [0, 0]),
      },
      nodes: [],
      edges: [],
    };

    if (store.netSchema && (includeNodes || includeEdges)) {
      const selectedSet = new Set(store.selectedNodeIds.map(String));
      const { places, transitions, arcs } = walkSchema(store.netSchema);

      if (includeNodes) {
        // Places
        for (const id of Object.keys(places)) {
          const pos = store.viewState.layout[id as NodeId] ?? [0, 0];
          canvas.nodes.push({
            id,
            kind: "place",
            position: { x: pos[0], y: pos[1] },
            size: { width: 50, height: 50 },
            label: getLocalName(id),
            selected: selectedSet.has(id) || undefined,
          });
        }

        // Transitions
        for (const id of Object.keys(transitions)) {
          const pos = store.viewState.layout[id as NodeId] ?? [0, 0];
          canvas.nodes.push({
            id,
            kind: "transition",
            position: { x: pos[0], y: pos[1] },
            size: { width: 40, height: 40 },
            label: getLocalName(id),
            selected: selectedSet.has(id) || undefined,
          });
        }

        // Ref subnets
        for (const [key, sub] of Object.entries(store.netSchema.subnets ?? {})) {
          if (sub.ref) {
            const pos = store.viewState.layout[key as NodeId] ?? [0, 0];
            canvas.nodes.push({
              id: key,
              kind: "ref-net",
              position: { x: pos[0], y: pos[1] },
              size: { width: 180, height: 120 },
              label: getLocalName(key),
              selected: selectedSet.has(key) || undefined,
            });
          }
        }

        // Annotations
        for (const [id, ann] of Object.entries(store.viewState.annotations ?? {})) {
          const pos = store.viewState.layout[id as NodeId] ?? [0, 0];
          canvas.nodes.push({
            id,
            kind: "text-note",
            position: { x: pos[0], y: pos[1] },
            size: { width: ann.width ?? 200, height: 60 },
            label: ann.text,
          });
        }
      }

      if (includeEdges) {
        const selectedEdge = store.selectedEdge;
        for (const arc of arcs) {
          const source = String(arc.source);
          const target = String(arc.target);
          const kind = arc.kind ?? "normal";
          const weight = arc.weight ?? 1;
          const arcKey = `${source}->${target}`;
          const rawWaypoints = store.viewState.arcWaypoints?.[arcKey];
          const isSelected =
            selectedEdge &&
            String(selectedEdge.source) === source &&
            String(selectedEdge.target) === target;

          const edge: CanvasEdgeSnapshot = {
            id: arcKey,
            source,
            target,
            kind,
            weight,
            selected: isSelected || undefined,
          };
          if (rawWaypoints && rawWaypoints.length > 0) {
            edge.waypoints = rawWaypoints.map(([x, y]) => ({ x, y }));
          }
          canvas.edges.push(edge);
        }
      }
    }

    // Strip nodes/edges if explicitly excluded
    if (params.includeNodes === false) canvas.nodes = [];
    if (params.includeEdges === false) canvas.edges = [];

    return createSuccessResponse({
      requestId,
      action: "canvas.inspect" as const,
      result: { canvas },
    });
  }

  #handleMutationPreview(requestId: string, params: MutationPreviewRequest): PetrusAgentResponse {
    const store = this.#getStore();
    const preview = previewMutations(params.operations, store);

    if (!preview.valid) {
      return createErrorResponse(requestId, "mutation.preview", {
        code: "forbidden",
        message: preview.errors.map((e) => e.message).join("; "),
        details: { errors: preview.errors, warnings: preview.warnings },
      });
    }

    const previewId = `preview-${++this.#previewCounter}`;
    const baseRevision = params.baseRevision ?? null;
    this.#previews.set(previewId, { operations: params.operations, baseRevision, createdAt: Date.now() });

    return createSuccessResponse({
      requestId,
      action: "mutation.preview" as const,
      result: {
        previewId,
        baseRevision,
        mode: store.mode,
        operations: params.operations,
        summary: preview.summary,
        warnings: preview.warnings,
      },
    });
  }

  #handleMutationApply(requestId: string, params: MutationApplyRequest): PetrusAgentResponse {
    const stored = this.#previews.get(params.previewId);
    if (!stored) {
      return createErrorResponse(requestId, "mutation.apply", {
        code: "not-found",
        message: `Preview "${params.previewId}" not found or already applied`,
      });
    }

    // Use override operations if provided, otherwise use the previewed ones
    const operations = params.operations ?? stored.operations;

    // Re-validate before apply (state may have changed since preview)
    const store = this.#getStore();
    const revalidation = previewMutations(operations, store);
    if (!revalidation.valid) {
      return createErrorResponse(requestId, "mutation.apply", {
        code: "conflict",
        message: `Validation failed at apply time: ${revalidation.errors.map((e) => e.message).join("; ")}`,
        details: { errors: revalidation.errors },
      });
    }

    if (!this.#executeMutations) {
      return createErrorResponse(requestId, "mutation.apply", {
        code: "forbidden",
        message: "Mutation executor not configured",
      });
    }

    try {
      const success = this.#executeMutations(operations);
      if (!success) {
        return createErrorResponse(requestId, "mutation.apply", {
          code: "conflict",
          message: "Mutation executor returned failure",
        });
      }
    } catch (err) {
      return createErrorResponse(requestId, "mutation.apply", {
        code: "conflict",
        message: `Mutation execution failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }

    // Consume the preview
    this.#previews.delete(params.previewId);

    return createSuccessResponse({
      requestId,
      action: "mutation.apply" as const,
      result: {
        previewId: params.previewId,
        revision: this.#nextRevision(),
      },
    });
  }

  #handleSimulationCommand(requestId: string, command: SimulationCommand): PetrusAgentResponse {
    if (!this.#executeSimulation) {
      return createErrorResponse(requestId, "simulation.command", {
        code: "forbidden",
        message: "Simulation executor not configured",
      });
    }

    try {
      const result = this.#executeSimulation(command);
      return createSuccessResponse({
        requestId,
        action: "simulation.command" as const,
        result: {
          revision: this.#nextRevision(),
          command,
          currentStateIndex: result.currentStateIndex,
        },
      });
    } catch (err) {
      return createErrorResponse(requestId, "simulation.command", {
        code: "conflict",
        message: `Simulation command failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  #handleTraceImport(requestId: string, params: TraceImportRequest): PetrusAgentResponse {
    if (!this.#importTrace) {
      return createErrorResponse(requestId, "trace.import", {
        code: "forbidden",
        message: "Trace importer not configured",
      });
    }

    if (!params.runtimeState) {
      return createErrorResponse(requestId, "trace.import", {
        code: "invalid-payload",
        message: "trace.import requires runtimeState payload",
      });
    }

    try {
      const result = this.#importTrace(params.runtimeState, {
        workflowId: params.workflowId,
        runId: params.runId,
      });
      return createSuccessResponse({
        requestId,
        action: "trace.import" as const,
        result: {
          source: params.source,
          revision: this.#nextRevision(),
          importedStates: result.importedStates,
          mode: "replay" as const,
        },
      });
    } catch (err) {
      return createErrorResponse(requestId, "trace.import", {
        code: "invalid-payload",
        message: `Trace import failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  #handleSubscriptionOpen(requestId: string, params: SubscriptionOpenRequest): PetrusAgentResponse {
    const subId = `sub-${++this.#subscriptionCounter}`;
    this.#subscriptions.set(subId, params.channel);
    return createSuccessResponse({
      requestId,
      action: "subscription.open" as const,
      result: {
        subscriptionId: subId,
        channel: params.channel,
        revision: this.#nextRevision(),
      },
    });
  }

  #handleSubscriptionClose(requestId: string, params: SubscriptionCloseRequest): PetrusAgentResponse {
    if (!this.#subscriptions.has(params.subscriptionId)) {
      return createErrorResponse(requestId, "subscription.close", {
        code: "not-found",
        message: `Subscription "${params.subscriptionId}" not found`,
      });
    }
    this.#subscriptions.delete(params.subscriptionId);
    return createSuccessResponse({
      requestId,
      action: "subscription.close" as const,
      result: {
        closed: true,
        subscriptionId: params.subscriptionId,
      },
    });
  }

  /**
   * Notify of a state change. Returns events to send to connected clients.
   * Call this from the app layer when relevant store state changes.
   */
  #handleSchemaUndo(requestId: string): PetrusAgentResponse {
    if (!this.#executeUndo) {
      return createErrorResponse(requestId, "schema.undo", {
        code: "forbidden",
        message: "Undo not available",
      });
    }
    try {
      this.#executeUndo();
      return createSuccessResponse({
        requestId,
        action: "schema.undo" as const,
        result: { revision: this.#nextRevision() },
      });
    } catch (err) {
      return createErrorResponse(requestId, "schema.undo", {
        code: "conflict",
        message: err instanceof Error ? err.message : "Undo failed",
      });
    }
  }

  #handleSchemaRedo(requestId: string): PetrusAgentResponse {
    if (!this.#executeRedo) {
      return createErrorResponse(requestId, "schema.redo", {
        code: "forbidden",
        message: "Redo not available",
      });
    }
    try {
      this.#executeRedo();
      return createSuccessResponse({
        requestId,
        action: "schema.redo" as const,
        result: { revision: this.#nextRevision() },
      });
    } catch (err) {
      return createErrorResponse(requestId, "schema.redo", {
        code: "conflict",
        message: err instanceof Error ? err.message : "Redo failed",
      });
    }
  }

  notifyChange(channel: SubscriptionChannel, opts?: { reason?: DocumentChangedEvent["reason"] }): PetrusAgentEvent[] {
    const activeForChannel = [...this.#subscriptions.entries()].filter(([, ch]) => ch === channel);
    if (activeForChannel.length === 0) return [];

    const store = this.#getStore();
    const revision = this.#nextRevision();

    switch (channel) {
      case "document": {
        const events: PetrusAgentEvent[] = [
          createEvent({
            event: "document.changed" as const,
            payload: {
              revision,
              mode: store.mode,
              reason: opts?.reason ?? "load",
            },
          }),
        ];
        // Invalidate active previews when document changes (state they were validated against is stale)
        if (opts?.reason !== "mutation-apply") {
          for (const [previewId] of this.#previews) {
            events.push(
              createEvent({
                event: "preview.invalidated" as const,
                payload: { previewId, reason: "document-changed" },
              }),
            );
          }
          this.#previews.clear();
        }
        return events;
      }
      case "selection":
        return [
          createEvent({
            event: "selection.changed" as const,
            payload: {
              revision,
              selection: {
                nodeIds: store.selectedNodeIds.map(String),
                edge: selectedEdgeToRef(store.selectedEdge),
                focusedSubnet: store.focusedSubnet,
              },
            },
          }),
        ];
      case "canvas":
        return [
          createEvent({
            event: "canvas.changed" as const,
            payload: {
              revision,
              viewportChanged: true,
              selectionChanged: false,
            },
          }),
        ];
      case "simulation":
        return [
          createEvent({
            event: "simulation.changed" as const,
            payload: {
              revision,
              mode: store.mode,
              currentStateIndex: store.state?.current ?? null,
            },
          }),
        ];
    }
  }
}
