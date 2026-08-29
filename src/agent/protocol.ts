import type { ArcKind, NetSchema, NetState, NodeId, ViewState } from "../types";
import type { SelectedEdge } from "../store/shared";

export const PETRUS_AGENT_PROTOCOL = "petrus-agent" as const;
export const PETRUS_AGENT_VERSION = 1 as const;

export type AgentMode = "edit" | "replay" | "live";
export type AgentCapability =
  | "inspect-document"
  | "inspect-canvas"
  | "inspect-selection"
  | "preview-mutations"
  | "apply-mutations"
  | "inspect-simulation"
  | "control-simulation"
  | "import-traces"
  | "open-file"
  | "export-file"
  | "subscriptions";

export type SubscriptionChannel = "document" | "canvas" | "selection" | "simulation";

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface SelectedEdgeRef {
  source: string;
  target: string;
  kind: ArcKind;
  weight: number;
  selectedWaypointIndex?: number;
}

export interface DocumentSelectionSnapshot {
  nodeIds: string[];
  edge: SelectedEdgeRef | null;
  focusedSubnet: string;
}

export interface DocumentSnapshot {
  revision: string;
  mode: AgentMode;
  netSchema?: NetSchema | null;
  viewState?: ViewState | null;
  state?: NetState | null;
  refViewStates?: Record<string, ViewState>;
  selection: DocumentSelectionSnapshot;
}

export type CanvasNodeKind = "place" | "transition" | "namespace-group" | "ref-net" | "text-note";

export interface CanvasNodeSnapshot {
  id: string;
  kind: CanvasNodeKind;
  position: Point;
  size: Size;
  parentId?: string;
  label?: string;
  selected?: boolean;
}

export interface CanvasEdgeSnapshot {
  id: string;
  source: string;
  target: string;
  kind: ArcKind;
  weight: number;
  selected?: boolean;
  waypoints?: Point[];
}

export interface CanvasSnapshot {
  revision: string;
  viewport: {
    zoom: number;
    pan: Point;
  };
  nodes: CanvasNodeSnapshot[];
  edges: CanvasEdgeSnapshot[];
}

export type MutationOperation =
  | {
      kind: "add-place";
      nodeId: string;
      position: Point;
      parentSubnet?: string | null;
      label?: string;
      initialTokens?: number;
    }
  | {
      kind: "add-transition";
      nodeId: string;
      position: Point;
      parentSubnet?: string | null;
      label?: string;
    }
  | {
      kind: "add-arc";
      source: string;
      target: string;
      arcKind?: ArcKind;
      weight?: number;
    }
  | {
      kind: "move-nodes";
      positions: Record<string, Point>;
    }
  | {
      kind: "rename-node";
      nodeId: string;
      nextNodeId: string;
    }
  | {
      kind: "delete-selection";
      nodeIds: string[];
      edge?: SelectedEdgeRef | null;
    }
  | {
      kind: "auto-layout";
    }
  | {
      kind: "focus-nodes";
      nodeIds: string[];
    }
  | {
      kind: "set-focused-subnet";
      path: string;
    }
  | {
      kind: "set-guard";
      nodeId: string;
      guard: string;
    }
  | {
      kind: "set-handler";
      nodeId: string;
      handler: string | null;
    }
  | {
      kind: "set-timer";
      nodeId: string;
      timer: boolean;
    }
  | {
      kind: "set-place-interface";
      nodeId: string;
      iface: "input" | "output" | "awaiting" | null;
    };

export interface AgentStoreSnapshot {
  mode: AgentMode;
  netSchema: NetSchema | null;
  viewState: ViewState;
  state: NetState | null;
  selectedNodeIds: NodeId[];
  selectedEdge: SelectedEdge | null;
  focusedSubnet: string;
  refViewStates: Record<string, unknown>;
  terminalPlace: string | null;
  isTerminal: boolean;
}

export type SimulationCommand =
  | { kind: "step-forward" }
  | { kind: "step-back" }
  | { kind: "fire-transition"; transitionId: string }
  | { kind: "load-scenario"; marking: Record<string, number>; context?: Record<string, unknown> };

export type TraceSource = "temporal";

export interface AgentHandshakeRequest {
  clientRole: "browser" | "sidecar";
  sessionId?: string;
  supportedVersions: number[];
}

export interface AgentHandshakeResult {
  sessionId: string;
  mode: AgentMode;
  capabilities: AgentCapability[];
}

export interface DocumentInspectRequest {
  includeSchema?: boolean;
  includeViewState?: boolean;
  includeRuntime?: boolean;
  includeRefViewStates?: boolean;
}

export interface DocumentInspectResult {
  snapshot: DocumentSnapshot;
}

export interface CanvasInspectRequest {
  includeNodes?: boolean;
  includeEdges?: boolean;
  includeViewport?: boolean;
}

export interface CanvasInspectResult {
  canvas: CanvasSnapshot;
}

export interface SelectionInspectResult {
  selection: DocumentSelectionSnapshot;
}

export interface MutationPreviewRequest {
  baseRevision?: string | null;
  operations: MutationOperation[];
  reason?: string;
}

export interface MutationPreviewResult {
  previewId: string;
  baseRevision: string | null;
  mode: AgentMode;
  operations: MutationOperation[];
  summary: string;
  warnings: string[];
}

export interface MutationApplyRequest {
  previewId: string;
  operations?: MutationOperation[];
}

export interface MutationApplyResult {
  previewId: string;
  revision: string;
}

export interface SimulationInspectResult {
  revision: string;
  mode: AgentMode;
  state: NetState | null;
  terminalPlace: string | null;
  isTerminal: boolean;
}

export interface SimulationCommandResult {
  revision: string;
  command: SimulationCommand;
  currentStateIndex: number | null;
}

export interface TraceImportRequest {
  source: TraceSource;
  workflowId?: string;
  runId?: string;
  runtimeState?: unknown;
}

export interface TraceImportResult {
  source: TraceSource;
  revision: string;
  importedStates: number;
  mode: "replay";
}

export interface SubscriptionOpenRequest {
  channel: SubscriptionChannel;
}

export interface SubscriptionOpenResult {
  subscriptionId: string;
  channel: SubscriptionChannel;
  revision: string | null;
}

export interface SubscriptionCloseRequest {
  subscriptionId: string;
}

export interface SubscriptionCloseResult {
  closed: true;
  subscriptionId: string;
}

export interface AgentReadyEvent {
  sessionId: string;
  mode: AgentMode;
  capabilities: AgentCapability[];
}

export interface DocumentChangedEvent {
  revision: string;
  mode: AgentMode;
  reason: "load" | "mutation-preview" | "mutation-apply" | "undo" | "redo" | "remote-sync";
}

export interface CanvasChangedEvent {
  revision: string;
  viewportChanged: boolean;
  selectionChanged: boolean;
}

export interface SelectionChangedEvent {
  revision: string;
  selection: DocumentSelectionSnapshot;
}

export interface SimulationChangedEvent {
  revision: string;
  mode: AgentMode;
  currentStateIndex: number | null;
}

export interface PreviewInvalidatedEvent {
  previewId: string;
  reason: string;
}

export interface SubscriptionClosedEvent {
  subscriptionId: string;
  channel: SubscriptionChannel;
  reason: string;
}

export interface DocumentOpenRequest {
  content: string;
  filePath?: string;
}

export interface DocumentOpenResult {
  netName: string;
}

export interface DocumentExportResult {
  content: string;
  suggestedName: string;
}

export type AgentRequestAction =
  | "agent.handshake"
  | "document.open"
  | "document.export"
  | "document.inspect"
  | "canvas.inspect"
  | "selection.inspect"
  | "mutation.preview"
  | "mutation.apply"
  | "simulation.inspect"
  | "simulation.command"
  | "trace.import"
  | "subscription.open"
  | "subscription.close"
  | "schema.undo"
  | "schema.redo";

export type AgentEventName =
  | "agent.ready"
  | "document.changed"
  | "canvas.changed"
  | "selection.changed"
  | "simulation.changed"
  | "preview.invalidated"
  | "subscription.closed";

interface AgentEnvelope {
  protocol: typeof PETRUS_AGENT_PROTOCOL;
  version: number;
}

export type PetrusAgentRequest = AgentEnvelope & (
  | { kind: "request"; requestId: string; action: "agent.handshake"; params: AgentHandshakeRequest }
  | { kind: "request"; requestId: string; action: "document.export"; params: Record<string, unknown> }
  | { kind: "request"; requestId: string; action: "document.inspect"; params: DocumentInspectRequest }
  | { kind: "request"; requestId: string; action: "canvas.inspect"; params: CanvasInspectRequest }
  | { kind: "request"; requestId: string; action: "selection.inspect"; params: Record<string, unknown> }
  | { kind: "request"; requestId: string; action: "mutation.preview"; params: MutationPreviewRequest }
  | { kind: "request"; requestId: string; action: "mutation.apply"; params: MutationApplyRequest }
  | { kind: "request"; requestId: string; action: "simulation.inspect"; params: Record<string, unknown> }
  | { kind: "request"; requestId: string; action: "simulation.command"; params: SimulationCommand }
  | { kind: "request"; requestId: string; action: "trace.import"; params: TraceImportRequest }
  | { kind: "request"; requestId: string; action: "subscription.open"; params: SubscriptionOpenRequest }
  | { kind: "request"; requestId: string; action: "subscription.close"; params: SubscriptionCloseRequest }
  | { kind: "request"; requestId: string; action: "schema.undo"; params: Record<string, unknown> }
  | { kind: "request"; requestId: string; action: "schema.redo"; params: Record<string, unknown> }
  | { kind: "request"; requestId: string; action: "document.open"; params: DocumentOpenRequest }
);

export interface AgentError {
  code:
    | "invalid-message"
    | "unsupported-version"
    | "unknown-action"
    | "invalid-payload"
    | "conflict"
    | "forbidden"
    | "not-found";
  message: string;
  details?: Record<string, unknown>;
}

export type PetrusAgentResponse = AgentEnvelope & (
  | { kind: "response"; requestId: string; action: AgentRequestAction; ok: false; error: AgentError }
  | { kind: "response"; requestId: string; action: "agent.handshake"; ok: true; result: AgentHandshakeResult }
  | { kind: "response"; requestId: string; action: "document.inspect"; ok: true; result: DocumentInspectResult }
  | { kind: "response"; requestId: string; action: "canvas.inspect"; ok: true; result: CanvasInspectResult }
  | { kind: "response"; requestId: string; action: "selection.inspect"; ok: true; result: SelectionInspectResult }
  | { kind: "response"; requestId: string; action: "mutation.preview"; ok: true; result: MutationPreviewResult }
  | { kind: "response"; requestId: string; action: "mutation.apply"; ok: true; result: MutationApplyResult }
  | { kind: "response"; requestId: string; action: "simulation.inspect"; ok: true; result: SimulationInspectResult }
  | { kind: "response"; requestId: string; action: "simulation.command"; ok: true; result: SimulationCommandResult }
  | { kind: "response"; requestId: string; action: "trace.import"; ok: true; result: TraceImportResult }
  | { kind: "response"; requestId: string; action: "subscription.open"; ok: true; result: SubscriptionOpenResult }
  | { kind: "response"; requestId: string; action: "subscription.close"; ok: true; result: SubscriptionCloseResult }
  | { kind: "response"; requestId: string; action: "schema.undo"; ok: true; result: { revision: string } }
  | { kind: "response"; requestId: string; action: "schema.redo"; ok: true; result: { revision: string } }
  | { kind: "response"; requestId: string; action: "document.open"; ok: true; result: DocumentOpenResult }
  | { kind: "response"; requestId: string; action: "document.export"; ok: true; result: DocumentExportResult }
);

export type PetrusAgentEvent = AgentEnvelope & (
  | { kind: "event"; event: "agent.ready"; payload: AgentReadyEvent }
  | { kind: "event"; event: "document.changed"; payload: DocumentChangedEvent }
  | { kind: "event"; event: "canvas.changed"; payload: CanvasChangedEvent }
  | { kind: "event"; event: "selection.changed"; payload: SelectionChangedEvent }
  | { kind: "event"; event: "simulation.changed"; payload: SimulationChangedEvent }
  | { kind: "event"; event: "preview.invalidated"; payload: PreviewInvalidatedEvent }
  | { kind: "event"; event: "subscription.closed"; payload: SubscriptionClosedEvent }
);

export type PetrusAgentMessage = PetrusAgentRequest | PetrusAgentResponse | PetrusAgentEvent;

const legacyRequestActionAliases: Record<string, AgentRequestAction> = {
  "net.inspect": "document.inspect",
  "runtime.inspect": "simulation.inspect",
  "runtime.command": "simulation.command",
  "temporal.import": "trace.import",
};

const legacyEventAliases: Record<string, AgentEventName> = {
  "bridge.connected": "agent.ready",
  "document.updated": "document.changed",
  "runtime.updated": "simulation.changed",
};

export function selectedEdgeToRef(edge: SelectedEdge | null): SelectedEdgeRef | null {
  if (!edge) return null;
  return {
    source: edge.source,
    target: edge.target,
    kind: edge.kind,
    weight: edge.weight,
    selectedWaypointIndex: edge.selectedWaypointIndex,
  };
}

export function createRequest<T extends PetrusAgentRequest>(message: Omit<T, keyof AgentEnvelope | "kind">): T {
  return {
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request",
    ...message,
  } as T;
}

export function createSuccessResponse<T extends Extract<PetrusAgentResponse, { ok: true }>>(
  message: Omit<T, keyof AgentEnvelope | "kind" | "ok">,
): T {
  return {
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "response",
    ok: true,
    ...message,
  } as T;
}

export function createErrorResponse(
  requestId: string,
  action: AgentRequestAction,
  error: AgentError,
): Extract<PetrusAgentResponse, { ok: false }> {
  return {
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "response",
    requestId,
    action,
    ok: false,
    error,
  };
}

export function createEvent<T extends PetrusAgentEvent>(message: Omit<T, keyof AgentEnvelope | "kind">): T {
  return {
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "event",
    ...message,
  } as T;
}

export function serializeAgentMessage(message: PetrusAgentMessage): string {
  return JSON.stringify(message);
}

export function parseAgentMessage(input: unknown): PetrusAgentMessage {
  const normalized = normalizeWireShape(input);
  assertAgentEnvelope(normalized);

  switch (normalized.kind) {
    case "request":
      return normalizeRequest(normalized);
    case "response":
      return normalizeResponse(normalized);
    case "event":
      assertSupportedVersion(normalized);
      return normalizeEvent(normalized);
    default:
      throw new Error(`Unsupported agent message kind: ${String((normalized as { kind?: unknown }).kind)}`);
  }
}

function normalizeWireShape(input: unknown): Record<string, unknown> {
  const object = asRecord(input, "Agent message must be an object");
  const version = readNumber(object.version ?? object.protocolVersion, "Agent message version must be a number");
  return {
    ...object,
    version,
  };
}

function assertAgentEnvelope(input: Record<string, unknown>): asserts input is Record<string, unknown> & AgentEnvelope & { kind: string } {
  if (input.protocol !== PETRUS_AGENT_PROTOCOL) {
    throw new Error(`Unsupported agent protocol: ${String(input.protocol)}`);
  }
  readNumber(input.version, "Agent message version must be a number");
  if (typeof input.kind !== "string") {
    throw new Error("Agent message kind must be a string");
  }
}

function assertSupportedVersion(input: Record<string, unknown> & AgentEnvelope): void {
  if (input.version !== PETRUS_AGENT_VERSION) {
    throw new Error(`Unsupported agent version: ${String(input.version)}`);
  }
}

function normalizeRequest(input: Record<string, unknown> & AgentEnvelope & { kind: string }): PetrusAgentRequest {
  const requestId = readString(input.requestId, "Agent requestId must be a string");
  const action = normalizeRequestAction(readString(input.action, "Agent request action must be a string"));
  const params = readParams(input.params);

  // Handshake is allowed at any version so peers can negotiate
  if (action !== "agent.handshake") {
    assertSupportedVersion(input);
  }

  switch (action) {
    case "agent.handshake":
      ensureHandshakeRequest(params);
      return { ...input, kind: "request", requestId, action, params: params as unknown as AgentHandshakeRequest };
    case "document.export":
      ensureEmptyObject(params, "document.export params must be an object");
      return { ...input, kind: "request", requestId, action, params };
    case "document.inspect":
      ensureDocumentInspectRequest(params);
      return { ...input, kind: "request", requestId, action, params: params as DocumentInspectRequest };
    case "canvas.inspect":
      ensureCanvasInspectRequest(params);
      return { ...input, kind: "request", requestId, action, params: params as CanvasInspectRequest };
    case "selection.inspect":
      ensureEmptyObject(params, "selection.inspect params must be an object");
      return { ...input, kind: "request", requestId, action, params };
    case "mutation.preview":
      ensureMutationPreviewRequest(params);
      return { ...input, kind: "request", requestId, action, params: params as unknown as MutationPreviewRequest };
    case "mutation.apply":
      ensureMutationApplyRequest(params);
      return { ...input, kind: "request", requestId, action, params: params as unknown as MutationApplyRequest };
    case "simulation.inspect":
      ensureEmptyObject(params, "simulation.inspect params must be an object");
      return { ...input, kind: "request", requestId, action, params };
    case "simulation.command":
      ensureSimulationCommand(params);
      return { ...input, kind: "request", requestId, action, params: params as SimulationCommand };
    case "trace.import":
      ensureTraceImportRequest(params);
      return { ...input, kind: "request", requestId, action, params: params as unknown as TraceImportRequest };
    case "subscription.open":
      ensureSubscriptionOpenRequest(params);
      return { ...input, kind: "request", requestId, action, params: params as unknown as SubscriptionOpenRequest };
    case "subscription.close":
      ensureSubscriptionCloseRequest(params);
      return { ...input, kind: "request", requestId, action, params: params as unknown as SubscriptionCloseRequest };
    case "schema.undo":
      return { ...input, kind: "request", requestId, action, params: params as Record<string, unknown> };
    case "schema.redo":
      return { ...input, kind: "request", requestId, action, params: params as Record<string, unknown> };
    case "document.open":
      ensureDocumentOpenRequest(params);
      return { ...input, kind: "request", requestId, action, params: params as unknown as DocumentOpenRequest };
  }
}

function normalizeResponse(input: Record<string, unknown> & AgentEnvelope & { kind: string }): PetrusAgentResponse {
  const requestId = readString(input.requestId, "Agent response requestId must be a string");
  const action = normalizeRequestAction(readString(input.action, "Agent response action must be a string"));

  // Handshake responses are version-flexible (symmetric with handshake requests)
  if (action !== "agent.handshake") {
    assertSupportedVersion(input);
  }

  const ok = readBoolean(input.ok, "Agent response ok flag must be a boolean");

  if (!ok) {
    const error = asRecord(input.error, "Agent error response must include an error object");
    const code = readString(error.code, "Agent error code must be a string");
    ensureErrorCode(code);
    readString(error.message, "Agent error message must be a string");
    return {
      ...input,
      kind: "response",
      requestId,
      action,
      ok: false,
      error: {
        code: code as AgentError["code"],
        message: error.message as string,
        ...(error.details != null ? { details: error.details as Record<string, unknown> } : {}),
      },
    };
  }

  if (!("result" in input)) {
    throw new Error("Successful agent responses must include a result payload");
  }

  const result = asRecord(input.result, "Agent response result must be an object");
  ensureResponseResult(action, result);

  return {
    ...input,
    kind: "response",
    requestId,
    action,
    ok: true,
    result,
  } as unknown as PetrusAgentResponse;
}

function normalizeEvent(input: Record<string, unknown> & AgentEnvelope & { kind: string }): PetrusAgentEvent {
  const event = normalizeEventName(readString(input.event, "Agent event name must be a string"));
  if (!("payload" in input)) {
    throw new Error("Agent events must include a payload");
  }

  const payload = asRecord(input.payload, "Agent event payload must be an object");
  ensureEventPayload(event, payload);

  return {
    ...input,
    kind: "event",
    event,
    payload,
  } as unknown as PetrusAgentEvent;
}

function normalizeRequestAction(action: string): AgentRequestAction {
  const normalized = legacyRequestActionAliases[action] ?? action;
  if (isRequestAction(normalized)) return normalized;
  throw new Error(`Unknown agent request action: ${action}`);
}

function normalizeEventName(event: string): AgentEventName {
  const normalized = legacyEventAliases[event] ?? event;
  if (isEventName(normalized)) return normalized;
  throw new Error(`Unknown agent event: ${event}`);
}

function isRequestAction(action: string): action is AgentRequestAction {
  return (
    action === "agent.handshake"
    || action === "document.open"
    || action === "document.export"
    || action === "document.inspect"
    || action === "canvas.inspect"
    || action === "selection.inspect"
    || action === "mutation.preview"
    || action === "mutation.apply"
    || action === "simulation.inspect"
    || action === "simulation.command"
    || action === "trace.import"
    || action === "subscription.open"
    || action === "subscription.close"
    || action === "schema.undo"
    || action === "schema.redo"
  );
}

function isEventName(event: string): event is AgentEventName {
  return (
    event === "agent.ready"
    || event === "document.changed"
    || event === "canvas.changed"
    || event === "selection.changed"
    || event === "simulation.changed"
    || event === "preview.invalidated"
    || event === "subscription.closed"
  );
}

const VALID_ERROR_CODES: ReadonlySet<string> = new Set([
  "invalid-message",
  "unsupported-version",
  "unknown-action",
  "invalid-payload",
  "conflict",
  "forbidden",
  "not-found",
]);

function ensureErrorCode(code: string): void {
  if (!VALID_ERROR_CODES.has(code)) {
    throw new Error(`Unknown agent error code: ${code}`);
  }
}

function ensureResponseResult(action: AgentRequestAction, result: Record<string, unknown>): void {
  switch (action) {
    case "agent.handshake":
      readString(result.sessionId, "Handshake result sessionId must be a string");
      readString(result.mode, "Handshake result mode must be a string");
      if (!Array.isArray(result.capabilities)) throw new Error("Handshake result capabilities must be an array");
      return;
    case "document.inspect":
      asRecord(result.snapshot, "Document inspect result snapshot must be an object");
      return;
    case "canvas.inspect":
      asRecord(result.canvas, "Canvas inspect result canvas must be an object");
      return;
    case "selection.inspect":
      asRecord(result.selection, "Selection inspect result selection must be an object");
      return;
    case "mutation.preview":
      readString(result.previewId, "Mutation preview result previewId must be a string");
      readString(result.summary, "Mutation preview result summary must be a string");
      readString(result.mode, "Mutation preview result mode must be a string");
      if (!Array.isArray(result.operations)) throw new Error("Mutation preview result operations must be an array");
      if (!Array.isArray(result.warnings)) throw new Error("Mutation preview result warnings must be an array");
      return;
    case "mutation.apply":
      readString(result.previewId, "Mutation apply result previewId must be a string");
      readString(result.revision, "Mutation apply result revision must be a string");
      return;
    case "simulation.inspect":
      readString(result.revision, "Simulation inspect result revision must be a string");
      readString(result.mode, "Simulation inspect result mode must be a string");
      if (!("state" in result)) throw new Error("Simulation inspect result must include state");
      return;
    case "simulation.command":
      readString(result.revision, "Simulation command result revision must be a string");
      asRecord(result.command, "Simulation command result command must be an object");
      return;
    case "trace.import":
      readString(result.source, "Trace import result source must be a string");
      readString(result.revision, "Trace import result revision must be a string");
      readNumber(result.importedStates, "Trace import result importedStates must be a number");
      readString(result.mode, "Trace import result mode must be a string");
      return;
    case "subscription.open":
      readString(result.subscriptionId, "Subscription open result subscriptionId must be a string");
      readString(result.channel, "Subscription open result channel must be a string");
      return;
    case "subscription.close":
      if (result.closed !== true) throw new Error("Subscription close result closed must be true");
      readString(result.subscriptionId, "Subscription close result subscriptionId must be a string");
      return;
    case "document.open":
      readString(result.netName, "Document open result netName must be a string");
      return;
    case "document.export":
      readString(result.content, "Document export result content must be a string");
      readString(result.suggestedName, "Document export result suggestedName must be a string");
      return;
    case "schema.undo":
    case "schema.redo":
      readString(result.revision, "Schema undo/redo result revision must be a string");
      return;
  }
}

function ensureEventPayload(event: AgentEventName, payload: Record<string, unknown>): void {
  switch (event) {
    case "agent.ready":
      readString(payload.sessionId, "agent.ready payload sessionId must be a string");
      readString(payload.mode, "agent.ready payload mode must be a string");
      if (!Array.isArray(payload.capabilities)) throw new Error("agent.ready payload capabilities must be an array");
      return;
    case "document.changed":
      readString(payload.revision, "document.changed payload revision must be a string");
      readString(payload.mode, "document.changed payload mode must be a string");
      readString(payload.reason, "document.changed payload reason must be a string");
      return;
    case "canvas.changed":
      readString(payload.revision, "canvas.changed payload revision must be a string");
      return;
    case "selection.changed":
      readString(payload.revision, "selection.changed payload revision must be a string");
      asRecord(payload.selection, "selection.changed payload selection must be an object");
      return;
    case "simulation.changed":
      readString(payload.revision, "simulation.changed payload revision must be a string");
      readString(payload.mode, "simulation.changed payload mode must be a string");
      return;
    case "preview.invalidated":
      readString(payload.previewId, "preview.invalidated payload previewId must be a string");
      readString(payload.reason, "preview.invalidated payload reason must be a string");
      return;
    case "subscription.closed":
      readString(payload.subscriptionId, "subscription.closed payload subscriptionId must be a string");
      readString(payload.channel, "subscription.closed payload channel must be a string");
      readString(payload.reason, "subscription.closed payload reason must be a string");
      return;
  }
}

function readParams(input: unknown): Record<string, unknown> {
  return asRecord(input ?? {}, "Agent params must be an object");
}

function ensureHandshakeRequest(input: Record<string, unknown>): void {
  const clientRole = readString(input.clientRole, "Handshake clientRole must be a string");
  if (clientRole !== "browser" && clientRole !== "sidecar") {
    throw new Error(`Unsupported handshake clientRole: ${clientRole}`);
  }
  const supportedVersions = input.supportedVersions;
  if (!Array.isArray(supportedVersions) || supportedVersions.some((item) => typeof item !== "number")) {
    throw new Error("Handshake supportedVersions must be an array of numbers");
  }
  if (input.sessionId != null) readString(input.sessionId, "Handshake sessionId must be a string");
}

function ensureDocumentInspectRequest(input: Record<string, unknown>): void {
  readOptionalBoolean(input.includeSchema, "includeSchema must be a boolean");
  readOptionalBoolean(input.includeViewState, "includeViewState must be a boolean");
  readOptionalBoolean(input.includeRuntime, "includeRuntime must be a boolean");
  readOptionalBoolean(input.includeRefViewStates, "includeRefViewStates must be a boolean");
}

function ensureCanvasInspectRequest(input: Record<string, unknown>): void {
  readOptionalBoolean(input.includeNodes, "includeNodes must be a boolean");
  readOptionalBoolean(input.includeEdges, "includeEdges must be a boolean");
  readOptionalBoolean(input.includeViewport, "includeViewport must be a boolean");
}

function ensureMutationPreviewRequest(input: Record<string, unknown>): void {
  if (input.baseRevision != null && input.baseRevision !== null) {
    readString(input.baseRevision, "Mutation preview baseRevision must be a string or null");
  }
  if (input.reason != null) readString(input.reason, "Mutation preview reason must be a string");
  if (!Array.isArray(input.operations) || input.operations.length === 0) {
    throw new Error("Mutation preview operations must be a non-empty array");
  }
  input.operations.forEach((operation, index) => ensureMutationOperation(asRecord(operation, `Mutation operation ${index} must be an object`)));
}

function ensureMutationApplyRequest(input: Record<string, unknown>): void {
  readString(input.previewId, "Mutation apply previewId must be a string");
  if (input.operations != null) {
    if (!Array.isArray(input.operations)) {
      throw new Error("Mutation apply operations must be an array when provided");
    }
    input.operations.forEach((operation, index) => ensureMutationOperation(asRecord(operation, `Mutation apply operation ${index} must be an object`)));
  }
}

function ensureMutationOperation(input: Record<string, unknown>): void {
  const kind = readString(input.kind, "Mutation operation kind must be a string");
  switch (kind) {
    case "add-place":
      readString(input.nodeId, "add-place nodeId must be a string");
      ensurePoint(asRecord(input.position, "add-place position must be an object"), "add-place position must be numeric");
      if (input.parentSubnet != null && input.parentSubnet !== null) {
        readString(input.parentSubnet, "add-place parentSubnet must be a string or null");
      }
      if (input.label != null) readString(input.label, "add-place label must be a string");
      if (input.initialTokens != null) readNumber(input.initialTokens, "add-place initialTokens must be a number");
      return;
    case "add-transition":
      readString(input.nodeId, "add-transition nodeId must be a string");
      ensurePoint(asRecord(input.position, "add-transition position must be an object"), "add-transition position must be numeric");
      if (input.parentSubnet != null && input.parentSubnet !== null) {
        readString(input.parentSubnet, "add-transition parentSubnet must be a string or null");
      }
      if (input.label != null) readString(input.label, "add-transition label must be a string");
      return;
    case "add-arc":
      readString(input.source, "add-arc source must be a string");
      readString(input.target, "add-arc target must be a string");
      if (input.arcKind != null) ensureArcKind(input.arcKind, "add-arc arcKind must be a valid arc kind");
      if (input.weight != null) readNumber(input.weight, "add-arc weight must be a number");
      return;
    case "move-nodes": {
      const positions = asRecord(input.positions, "move-nodes positions must be an object");
      for (const [nodeId, point] of Object.entries(positions)) {
        if (!nodeId) throw new Error("move-nodes positions must use non-empty node ids");
        ensurePoint(asRecord(point, `move-nodes point for ${nodeId} must be an object`), `move-nodes point for ${nodeId} must be numeric`);
      }
      return;
    }
    case "rename-node":
      readString(input.nodeId, "rename-node nodeId must be a string");
      readString(input.nextNodeId, "rename-node nextNodeId must be a string");
      return;
    case "delete-selection":
      if (!Array.isArray(input.nodeIds) || input.nodeIds.some((nodeId) => typeof nodeId !== "string")) {
        throw new Error("delete-selection nodeIds must be an array of strings");
      }
      if (input.edge != null && input.edge !== null) ensureSelectedEdgeRef(asRecord(input.edge, "delete-selection edge must be an object or null"));
      return;
    case "auto-layout":
      return;
    case "focus-nodes":
      if (!Array.isArray(input.nodeIds) || input.nodeIds.some((nodeId) => typeof nodeId !== "string")) {
        throw new Error("focus-nodes nodeIds must be an array of strings");
      }
      return;
    case "set-focused-subnet":
      readString(input.path, "set-focused-subnet path must be a string");
      return;
    case "set-guard":
      readString(input.nodeId, "set-guard nodeId must be a string");
      readString(input.guard, "set-guard guard must be a string");
      return;
    case "set-handler":
      readString(input.nodeId, "set-handler nodeId must be a string");
      if (input.handler !== null) readString(input.handler, "set-handler handler must be a string or null");
      return;
    case "set-timer":
      readString(input.nodeId, "set-timer nodeId must be a string");
      readBoolean(input.timer, "set-timer timer must be a boolean");
      return;
    case "set-place-interface":
      readString(input.nodeId, "set-place-interface nodeId must be a string");
      if (input.iface !== null) {
        const iface = readString(input.iface, "set-place-interface iface must be a string or null");
        if (!["input", "output", "awaiting"].includes(iface)) {
          throw new Error("set-place-interface iface must be 'input', 'output', 'awaiting', or null");
        }
      }
      return;
    default:
      throw new Error(`Unknown mutation operation kind: ${kind}`);
  }
}

function ensureSimulationCommand(input: Record<string, unknown>): void {
  const kind = readString(input.kind, "Simulation command kind must be a string");
  switch (kind) {
    case "step-forward":
    case "step-back":
      return;
    case "fire-transition":
      readString(input.transitionId, "fire-transition transitionId must be a string");
      return;
    case "load-scenario": {
      const marking = asRecord(input.marking, "load-scenario marking must be an object");
      for (const [placeId, tokens] of Object.entries(marking)) {
        if (!placeId) throw new Error("load-scenario marking keys must be non-empty");
        readNumber(tokens, `load-scenario token count for ${placeId} must be a number`);
      }
      if (input.context != null) asRecord(input.context, "load-scenario context must be an object");
      return;
    }
    default:
      throw new Error(`Unknown simulation command kind: ${kind}`);
  }
}

function ensureTraceImportRequest(input: Record<string, unknown>): void {
  const source = readString(input.source, "trace.import source must be a string");
  if (source !== "temporal") {
    throw new Error(`Unsupported trace source: ${source}`);
  }
  if (input.workflowId != null) readString(input.workflowId, "trace.import workflowId must be a string");
  if (input.runId != null) readString(input.runId, "trace.import runId must be a string");
}

function ensureSubscriptionOpenRequest(input: Record<string, unknown>): void {
  const channel = readString(input.channel, "subscription.open channel must be a string");
  if (channel !== "document" && channel !== "canvas" && channel !== "selection" && channel !== "simulation") {
    throw new Error(`Unsupported subscription channel: ${channel}`);
  }
}

function ensureSubscriptionCloseRequest(input: Record<string, unknown>): void {
  readString(input.subscriptionId, "subscription.close subscriptionId must be a string");
}

function ensureDocumentOpenRequest(input: Record<string, unknown>): void {
  readString(input.content, "document.open content must be a string");
  if (input.filePath != null) readString(input.filePath, "document.open filePath must be a string");
}

function ensureSelectedEdgeRef(input: Record<string, unknown>): void {
  readString(input.source, "Selected edge source must be a string");
  readString(input.target, "Selected edge target must be a string");
  ensureArcKind(input.kind, "Selected edge kind must be a valid arc kind");
  readNumber(input.weight, "Selected edge weight must be a number");
  if (input.selectedWaypointIndex != null) readNumber(input.selectedWaypointIndex, "Selected edge waypoint index must be a number");
}

function ensurePoint(input: Record<string, unknown>, errorPrefix: string): void {
  readNumber(input.x, `${errorPrefix}: x`);
  readNumber(input.y, `${errorPrefix}: y`);
}

function ensureArcKind(input: unknown, errorMessage: string): asserts input is ArcKind {
  if (input !== "normal" && input !== "inhibitor" && input !== "read") {
    throw new Error(errorMessage);
  }
}

function ensureEmptyObject(input: Record<string, unknown>, errorMessage: string): void {
  if (Object.keys(input).length > 0) {
    throw new Error(errorMessage);
  }
}

function asRecord(input: unknown, errorMessage: string): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error(errorMessage);
  }
  return input as Record<string, unknown>;
}

function readString(input: unknown, errorMessage: string): string {
  if (typeof input !== "string") throw new Error(errorMessage);
  return input;
}

function readNumber(input: unknown, errorMessage: string): number {
  if (typeof input !== "number" || !Number.isFinite(input)) throw new Error(errorMessage);
  return input;
}

function readBoolean(input: unknown, errorMessage: string): boolean {
  if (typeof input !== "boolean") throw new Error(errorMessage);
  return input;
}

function readOptionalBoolean(input: unknown, errorMessage: string): void {
  if (input != null && typeof input !== "boolean") throw new Error(errorMessage);
}

export type AgentFixtureSet = {
  handshake: PetrusAgentRequest;
  documentInspect: PetrusAgentRequest;
  mutationPreview: PetrusAgentRequest;
  simulationCommand: PetrusAgentRequest;
  traceImport: PetrusAgentRequest;
  readyEvent: PetrusAgentEvent;
};

export function createProtocolFixtures(nodeId: NodeId = "p1" as NodeId): AgentFixtureSet {
  return {
    handshake: createRequest({
      requestId: "req-handshake",
      action: "agent.handshake",
      params: { clientRole: "sidecar", supportedVersions: [PETRUS_AGENT_VERSION] },
    }),
    documentInspect: createRequest({
      requestId: "req-document",
      action: "document.inspect",
      params: { includeSchema: true, includeViewState: true, includeRuntime: true },
    }),
    mutationPreview: createRequest({
      requestId: "req-preview",
      action: "mutation.preview",
      params: {
        baseRevision: "rev-1",
        operations: [{ kind: "add-place", nodeId, position: { x: 120, y: 80 }, initialTokens: 1 }],
      },
    }),
    simulationCommand: createRequest({
      requestId: "req-sim",
      action: "simulation.command",
      params: { kind: "fire-transition", transitionId: "t1" },
    }),
    traceImport: createRequest({
      requestId: "req-trace",
      action: "trace.import",
      params: { source: "temporal", workflowId: "workflow-123", runId: "run-456" },
    }),
    readyEvent: createEvent({
      event: "agent.ready",
      payload: {
        sessionId: "session-1",
        mode: "edit",
        capabilities: ["inspect-document", "preview-mutations", "subscriptions"],
      },
    }),
  };
}
