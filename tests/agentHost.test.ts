import test from "node:test";
import assert from "node:assert/strict";
import type { NetSchema, NetState, NodeId } from "../src/types";
import {
  PETRUS_AGENT_PROTOCOL,
  PETRUS_AGENT_VERSION,
  type DocumentInspectResult,
  type PetrusAgentEvent,
  type SelectionInspectResult,
  type SimulationInspectResult,
  type SubscriptionOpenResult,
  type SubscriptionCloseResult,
  type CanvasInspectResult,
  type MutationPreviewResult,
  type MutationApplyResult,
  type MutationOperation,
  type SimulationCommandResult,
  type TraceImportResult,
} from "../src/agent/protocol";
import { AgentHost, type MutationExecutor, type SimulationExecutor } from "../src/agent/host";
import type { PetrusAgentResponse } from "../src/agent/protocol";

/** Helper: assert handleMessage returned synchronously (not a Promise). */
function sync(result: PetrusAgentResponse | Promise<PetrusAgentResponse>): PetrusAgentResponse {
  if (result instanceof Promise) throw new Error("Expected sync response from handleMessage");
  return result;
}

function createMinimalStore() {
  return {
    mode: "edit" as const,
    netSchema: null,
    viewState: { layout: {} as Record<NodeId, [number, number]> },
    state: null,
    selectedNodeIds: [] as NodeId[],
    selectedEdge: null,
    focusedSubnet: "",
    refViewStates: {} as Record<string, unknown>,
    terminalPlace: null,
    isTerminal: false,
  };
}

test("AgentHost handles handshake and returns session info with capabilities", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const request = {
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-1",
    action: "agent.handshake" as const,
    params: { clientRole: "sidecar" as const, supportedVersions: [PETRUS_AGENT_VERSION] },
  };

  const response = sync(host.handleMessage(request));
  assert.equal(response.kind, "response");
  assert.equal(response.ok, true);
  assert.equal(response.action, "agent.handshake");

  if (response.ok) {
    assert.ok(response.result.sessionId);
    assert.equal(response.result.mode, "edit");
    assert.ok(Array.isArray(response.result.capabilities));
    assert.ok(response.result.capabilities.length > 0);
  }
});

test("AgentHost returns forbidden for unconfigured executors", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  // trace.import without importer → forbidden
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-bad",
    action: "trace.import" as const,
    params: { source: "temporal" as const, workflowId: "wf-1" },
  }));

  assert.equal(response.kind, "response");
  assert.equal(response.ok, false);

  if (!response.ok) {
    assert.equal(response.error.code, "forbidden");
  }
});

test("AgentHost produces a agent.ready event on connect", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const events = host.connect();

  assert.ok(events.length >= 1);
  const readyEvent = events.find((e: PetrusAgentEvent) => e.kind === "event" && e.event === "agent.ready");
  assert.ok(readyEvent, "Should emit agent.ready event");

  assert.ok(readyEvent);
  assert.equal(readyEvent.event, "agent.ready");
  const payload = readyEvent.payload as { sessionId: string; mode: string; capabilities: string[] };
  assert.ok(payload.sessionId);
  assert.equal(payload.mode, "edit");
  assert.ok(Array.isArray(payload.capabilities));
});

test("agent.ready and handshake advertise the same configured capabilities", () => {
  const host = new AgentHost({
    getStore: createMinimalStore,
    openFile: () => {},
    exportFile: () => ({ content: "{}", suggestedName: "net.json" }),
  });
  const readyEvent = host.connect()[0];
  const handshake = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-capabilities",
    action: "agent.handshake" as const,
    params: { clientRole: "sidecar" as const, supportedVersions: [PETRUS_AGENT_VERSION] },
  }));

  assert.equal(readyEvent.event, "agent.ready");
  assert.equal(handshake.ok, true);
  if (readyEvent.event === "agent.ready" && handshake.ok && handshake.action === "agent.handshake") {
    assert.deepEqual(readyEvent.payload.capabilities, handshake.result.capabilities);
    assert.ok(readyEvent.payload.capabilities.includes("open-file"));
    assert.ok(readyEvent.payload.capabilities.includes("export-file"));
  }
});

test("document.inspect returns minimal snapshot with mode and selection", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-doc-1",
    action: "document.inspect" as const,
    params: {},
  }));

  assert.equal(response.ok, true);
  assert.equal(response.action, "document.inspect");
  if (!response.ok) throw new Error("Expected ok");

  const { snapshot } = response.result as DocumentInspectResult;
  assert.ok(snapshot.revision, "revision must be present");
  assert.equal(snapshot.mode, "edit");
  assert.deepEqual(snapshot.selection, {
    nodeIds: [],
    edge: null,
    focusedSubnet: "",
  });
  // When not requested, optional fields should be absent or null
  assert.equal(snapshot.netSchema, undefined);
  assert.equal(snapshot.viewState, undefined);
  assert.equal(snapshot.state, undefined);
});

test("document.inspect includes schema when includeSchema is true", () => {
  const schema = {
    name: "test-net",
    places: { p1: { tokens: 1 } },
    transitions: { t1: {} },
    arcs: [{ source: "p1", target: "t1" }],
    subnets: {},
  } as unknown as NetSchema;
  const store = {
    ...createMinimalStore(),
    netSchema: schema,
  };
  const host = new AgentHost({ getStore: () => store });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-doc-2",
    action: "document.inspect" as const,
    params: { includeSchema: true },
  }));

  assert.equal(response.ok, true);
  if (!response.ok) throw new Error("Expected ok");
  const { snapshot } = response.result as DocumentInspectResult;
  assert.deepEqual(snapshot.netSchema, schema);
});

test("document.inspect includes viewState when includeViewState is true", () => {
  const viewState = { layout: { p1: [100, 200] as [number, number] } };
  const store = {
    ...createMinimalStore(),
    viewState,
  };
  const host = new AgentHost({ getStore: () => store });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-doc-3",
    action: "document.inspect" as const,
    params: { includeViewState: true },
  }));

  assert.equal(response.ok, true);
  if (!response.ok) throw new Error("Expected ok");
  assert.deepEqual((response.result as DocumentInspectResult).snapshot.viewState, viewState);
});

test("document.inspect includes runtime state when includeRuntime is true", () => {
  const netState: NetState = {
    net: "test-net",
    states: [{ fired: null, marking: { p1: 1 } as Record<NodeId, number>, context: {}, enabled: ["t1" as NodeId] }],
    current: 0,
  };
  const store = {
    ...createMinimalStore(),
    state: netState,
  };
  const host = new AgentHost({ getStore: () => store });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-doc-4",
    action: "document.inspect" as const,
    params: { includeRuntime: true },
  }));

  assert.equal(response.ok, true);
  if (!response.ok) throw new Error("Expected ok");
  assert.deepEqual((response.result as DocumentInspectResult).snapshot.state, netState);
});

test("document.inspect includes selection with selected nodes and edge", () => {
  const store = {
    ...createMinimalStore(),
    selectedNodeIds: ["p1" as NodeId, "t1" as NodeId],
    selectedEdge: {
      source: "p1" as NodeId,
      target: "t1" as NodeId,
      kind: "normal" as const,
      weight: 1,
      clickX: 50,
      clickY: 60,
    },
    focusedSubnet: "sub.inner",
  };
  const host = new AgentHost({ getStore: () => store });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-doc-5",
    action: "document.inspect" as const,
    params: {},
  }));

  assert.equal(response.ok, true);
  if (!response.ok) throw new Error("Expected ok");
  const { selection } = (response.result as DocumentInspectResult).snapshot;
  assert.deepEqual(selection.nodeIds, ["p1", "t1"]);
  assert.equal(selection.focusedSubnet, "sub.inner");
  // Edge ref should strip UI-only click coordinates
  assert.ok(selection.edge);
  assert.equal(selection.edge.source, "p1");
  assert.equal(selection.edge.target, "t1");
  assert.equal(selection.edge.kind, "normal");
  assert.equal(selection.edge.weight, 1);
  // clickX/clickY should not be present
  assert.equal("clickX" in selection.edge, false);
  assert.equal("clickY" in selection.edge, false);
});

test("selection.inspect returns current selection state", () => {
  const store = {
    ...createMinimalStore(),
    selectedNodeIds: ["p1" as NodeId],
    focusedSubnet: "sub1",
  };
  const host = new AgentHost({ getStore: () => store });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-sel-1",
    action: "selection.inspect" as const,
    params: {},
  }));

  assert.equal(response.ok, true);
  assert.equal(response.action, "selection.inspect");
  if (!response.ok) throw new Error("Expected ok");
  const { selection } = response.result as SelectionInspectResult;
  assert.deepEqual(selection.nodeIds, ["p1"]);
  assert.equal(selection.edge, null);
  assert.equal(selection.focusedSubnet, "sub1");
});

test("simulation.inspect returns runtime state and terminal info", () => {
  const netState: NetState = {
    net: "test-net",
    states: [{ fired: null, marking: { p1: 3 } as Record<NodeId, number>, context: {} }],
    current: 0,
  };
  const store = {
    ...createMinimalStore(),
    state: netState,
    terminalPlace: "p_end",
    isTerminal: true,
  };
  const host = new AgentHost({ getStore: () => store });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-sim-1",
    action: "simulation.inspect" as const,
    params: {},
  }));

  assert.equal(response.ok, true);
  assert.equal(response.action, "simulation.inspect");
  if (!response.ok) throw new Error("Expected ok");
  const result = response.result as SimulationInspectResult;
  assert.ok(result.revision);
  assert.equal(result.mode, "edit");
  assert.deepEqual(result.state, netState);
  assert.equal(result.terminalPlace, "p_end");
  assert.equal(result.isTerminal, true);
});

test("simulation.inspect returns null state when no simulation active", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-sim-2",
    action: "simulation.inspect" as const,
    params: {},
  }));

  assert.equal(response.ok, true);
  if (!response.ok) throw new Error("Expected ok");
  const result = response.result as SimulationInspectResult;
  assert.equal(result.state, null);
  assert.equal(result.terminalPlace, null);
  assert.equal(result.isTerminal, false);
});

test("document.inspect includes refViewStates when requested", () => {
  const refVS = { "sub.inner": { layout: { sp1: [10, 20] } } };
  const store = {
    ...createMinimalStore(),
    refViewStates: refVS,
  };
  const host = new AgentHost({ getStore: () => store });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-doc-ref",
    action: "document.inspect" as const,
    params: { includeRefViewStates: true },
  }));

  assert.equal(response.ok, true);
  if (!response.ok) throw new Error("Expected ok");
  const { snapshot } = response.result as DocumentInspectResult;
  assert.deepEqual(snapshot.refViewStates, refVS);
});

test("document.inspect revision increments across calls", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const r1 = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-r1",
    action: "document.inspect" as const,
    params: {},
  }));
  const r2 = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-r2",
    action: "document.inspect" as const,
    params: {},
  }));

  assert.ok(r1.ok && r2.ok);
  if (!r1.ok || !r2.ok) throw new Error("Expected ok");
  const s1 = (r1.result as DocumentInspectResult).snapshot;
  const s2 = (r2.result as DocumentInspectResult).snapshot;
  assert.notEqual(s1.revision, s2.revision);
});

test("canvas.inspect returns viewport and node/edge geometry", () => {
  const schema = {
    name: "test-net",
    places: { p1: { tokens: 2 }, p2: { tokens: 0 } },
    transitions: { t1: {} },
    arcs: [
      { source: "p1", target: "t1" },
      { source: "t1", target: "p2", weight: 2, kind: "normal" },
    ],
    subnets: {},
  } as unknown as NetSchema;
  const viewState = {
    layout: {
      p1: [100, 200],
      t1: [300, 200],
      p2: [500, 200],
    } as Record<string, [number, number]>,
    zoom: 1.5,
    pan: [50, 75] as [number, number],
    arcWaypoints: {
      "t1->p2": [[400, 150]] as [number, number][],
    },
  };
  const store = {
    ...createMinimalStore(),
    netSchema: schema,
    viewState,
    selectedNodeIds: ["p1" as NodeId],
  };
  const host = new AgentHost({ getStore: () => store });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-canvas-1",
    action: "canvas.inspect" as const,
    params: { includeNodes: true, includeEdges: true, includeViewport: true },
  }));

  assert.equal(response.ok, true);
  assert.equal(response.action, "canvas.inspect");
  if (!response.ok) throw new Error("Expected ok");
  const { canvas } = response.result as CanvasInspectResult;
  assert.ok(canvas.revision);

  // Viewport
  assert.equal(canvas.viewport.zoom, 1.5);
  assert.deepEqual(canvas.viewport.pan, { x: 50, y: 75 });

  // Nodes — should have p1, p2, t1
  assert.equal(canvas.nodes.length, 3);
  const p1Node = canvas.nodes.find((n) => n.id === "p1");
  assert.ok(p1Node);
  assert.equal(p1Node!.kind, "place");
  assert.deepEqual(p1Node!.position, { x: 100, y: 200 });
  assert.equal(p1Node!.selected, true);

  const t1Node = canvas.nodes.find((n) => n.id === "t1");
  assert.ok(t1Node);
  assert.equal(t1Node!.kind, "transition");
  assert.ok(!t1Node!.selected, "unselected node should not have selected=true");

  // Edges — should have 2 arcs
  assert.equal(canvas.edges.length, 2);
  const edge2 = canvas.edges.find((e) => e.source === "t1" && e.target === "p2");
  assert.ok(edge2);
  assert.equal(edge2!.weight, 2);
  assert.deepEqual(edge2!.waypoints, [{ x: 400, y: 150 }]);
});

test("canvas.inspect returns empty arrays when no schema loaded", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-canvas-empty",
    action: "canvas.inspect" as const,
    params: {},
  }));

  assert.equal(response.ok, true);
  if (!response.ok) throw new Error("Expected ok");
  const { canvas } = response.result as CanvasInspectResult;
  assert.deepEqual(canvas.nodes, []);
  assert.deepEqual(canvas.edges, []);
});

test("canvas.inspect respects include flags", () => {
  const schema = {
    name: "test",
    places: { p1: {} },
    transitions: {},
    arcs: [],
    subnets: {},
  } as unknown as NetSchema;
  const store = {
    ...createMinimalStore(),
    netSchema: schema,
    viewState: { layout: { p1: [10, 20] } as Record<string, [number, number]> },
  };
  const host = new AgentHost({ getStore: () => store });

  // Only viewport requested
  const resp = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-canvas-flags",
    action: "canvas.inspect" as const,
    params: { includeNodes: false, includeEdges: false, includeViewport: true },
  }));
  assert.equal(resp.ok, true);
  if (!resp.ok) throw new Error("Expected ok");
  const { canvas } = resp.result as CanvasInspectResult;
  assert.deepEqual(canvas.nodes, []);
  assert.deepEqual(canvas.edges, []);
  assert.ok(canvas.viewport);
});

test("canvas.inspect includes annotations as text-note nodes", () => {
  const schema = {
    name: "test",
    places: {},
    transitions: {},
    arcs: [],
    subnets: {},
  } as unknown as NetSchema;
  const store = {
    ...createMinimalStore(),
    netSchema: schema,
    viewState: {
      layout: { note1: [50, 60] } as Record<string, [number, number]>,
      annotations: { note1: { text: "Hello", width: 200 } },
    },
  };
  const host = new AgentHost({ getStore: () => store });
  const resp = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-canvas-notes",
    action: "canvas.inspect" as const,
    params: { includeNodes: true },
  }));
  assert.equal(resp.ok, true);
  if (!resp.ok) throw new Error("Expected ok");
  const { canvas } = resp.result as CanvasInspectResult;
  const noteNode = canvas.nodes.find((n) => n.id === "note1");
  assert.ok(noteNode);
  assert.equal(noteNode!.kind, "text-note");
  assert.equal(noteNode!.label, "Hello");
  assert.deepEqual(noteNode!.position, { x: 50, y: 60 });
});

test("canvas.inspect includes ref-net subnet nodes", () => {
  const schema = {
    name: "test",
    places: {},
    transitions: {},
    arcs: [],
    subnets: {
      myRef: {
        ref: "some/ref",
        name: "myRef",
        places: {},
        transitions: {},
        arcs: [],
        subnets: {},
      },
    },
  } as unknown as NetSchema;
  const store = {
    ...createMinimalStore(),
    netSchema: schema,
    viewState: {
      layout: { myRef: [200, 300] } as Record<string, [number, number]>,
    },
  };
  const host = new AgentHost({ getStore: () => store });
  const resp = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-canvas-ref",
    action: "canvas.inspect" as const,
    params: { includeNodes: true },
  }));
  assert.equal(resp.ok, true);
  if (!resp.ok) throw new Error("Expected ok");
  const { canvas } = resp.result as CanvasInspectResult;
  const refNode = canvas.nodes.find((n) => n.id === "myRef");
  assert.ok(refNode);
  assert.equal(refNode!.kind, "ref-net");
});

// ── mutation.preview ──────────────────────────────────────────────

test("mutation.preview validates and returns preview with summary", () => {
  const schema = {
    name: "test",
    places: { p1: {} },
    transitions: { t1: {} },
    arcs: [{ source: "p1", target: "t1" }],
    subnets: {},
  } as unknown as NetSchema;
  const store = {
    ...createMinimalStore(),
    netSchema: schema,
  };
  const host = new AgentHost({ getStore: () => store });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-preview-1",
    action: "mutation.preview" as const,
    params: {
      operations: [
        { kind: "add-place" as const, nodeId: "p2", position: { x: 100, y: 200 } },
      ],
    },
  }));

  assert.equal(response.ok, true);
  if (!response.ok) throw new Error("Expected ok");
  const result = response.result as MutationPreviewResult;
  assert.ok(result.previewId);
  assert.equal(result.mode, "edit");
  assert.ok(result.summary.includes("add place"));
  assert.equal(result.warnings.length, 0);
});

test("mutation.preview rejects invalid operations", () => {
  const schema = {
    name: "test",
    places: { p1: {} },
    transitions: {},
    arcs: [],
    subnets: {},
  } as unknown as NetSchema;
  const store = {
    ...createMinimalStore(),
    netSchema: schema,
  };
  const host = new AgentHost({ getStore: () => store });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-preview-bad",
    action: "mutation.preview" as const,
    params: {
      operations: [
        { kind: "add-place" as const, nodeId: "p1", position: { x: 0, y: 0 } },
      ],
    },
  }));

  assert.equal(response.ok, false);
  if (response.ok) throw new Error("Expected error");
  assert.equal(response.error.code, "forbidden");
  assert.ok(response.error.details?.errors);
});

test("mutation.preview rejects in non-edit mode", () => {
  const store = {
    ...createMinimalStore(),
    mode: "replay" as const,
  };
  const host = new AgentHost({ getStore: () => store });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-preview-mode",
    action: "mutation.preview" as const,
    params: {
      operations: [
        { kind: "add-place" as const, nodeId: "p1", position: { x: 0, y: 0 } },
      ],
    },
  }));

  assert.equal(response.ok, false);
  if (response.ok) throw new Error("Expected error");
  assert.equal(response.error.code, "forbidden");
});

// ── mutation.apply ────────────────────────────────────────────────

test("mutation.apply executes a previewed operation set", () => {
  const schema = {
    name: "test",
    places: { p1: {} },
    transitions: {},
    arcs: [],
    subnets: {},
  } as unknown as NetSchema;
  const store = {
    ...createMinimalStore(),
    netSchema: schema,
  };
  const applied: MutationOperation[][] = [];
  const executor: MutationExecutor = (ops) => {
    applied.push(ops);
    return true;
  };
  const host = new AgentHost({ getStore: () => store, executeMutations: executor });

  // Preview first
  const previewResp = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-p",
    action: "mutation.preview" as const,
    params: {
      operations: [
        { kind: "add-place" as const, nodeId: "p2", position: { x: 100, y: 200 } },
      ],
    },
  }));
  assert.ok(previewResp.ok);
  const previewId = (previewResp.result as MutationPreviewResult).previewId;

  // Apply
  const applyResp = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-a",
    action: "mutation.apply" as const,
    params: { previewId },
  }));

  assert.equal(applyResp.ok, true);
  if (!applyResp.ok) throw new Error("Expected ok");
  const result = applyResp.result as MutationApplyResult;
  assert.equal(result.previewId, previewId);
  assert.ok(result.revision);
  assert.equal(applied.length, 1);
  assert.equal(applied[0][0].kind, "add-place");
});

test("mutation.apply rejects unknown preview id", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-apply-bad",
    action: "mutation.apply" as const,
    params: { previewId: "nonexistent" },
  }));

  assert.equal(response.ok, false);
  if (response.ok) throw new Error("Expected error");
  assert.equal(response.error.code, "not-found");
});

test("mutation.apply rejects when no executor configured", () => {
  const schema = {
    name: "test",
    places: {},
    transitions: {},
    arcs: [],
    subnets: {},
  } as unknown as NetSchema;
  const store = {
    ...createMinimalStore(),
    netSchema: schema,
  };
  const host = new AgentHost({ getStore: () => store }); // no executor

  // Preview
  const previewResp = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-p2",
    action: "mutation.preview" as const,
    params: {
      operations: [
        { kind: "add-place" as const, nodeId: "p1", position: { x: 0, y: 0 } },
      ],
    },
  }));
  assert.ok(previewResp.ok);
  const previewId = (previewResp.result as MutationPreviewResult).previewId;

  // Apply without executor
  const applyResp = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-a2",
    action: "mutation.apply" as const,
    params: { previewId },
  }));

  assert.equal(applyResp.ok, false);
  if (applyResp.ok) throw new Error("Expected error");
  assert.equal(applyResp.error.code, "forbidden");
});

test("mutation.apply consumes preview (cannot apply twice)", () => {
  const schema = {
    name: "test",
    places: {},
    transitions: {},
    arcs: [],
    subnets: {},
  } as unknown as NetSchema;
  const store = { ...createMinimalStore(), netSchema: schema };
  const host = new AgentHost({
    getStore: () => store,
    executeMutations: () => true,
  });

  const previewResp = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-p3",
    action: "mutation.preview" as const,
    params: {
      operations: [
        { kind: "add-place" as const, nodeId: "p1", position: { x: 0, y: 0 } },
      ],
    },
  }));
  assert.ok(previewResp.ok);
  const previewId = (previewResp.result as MutationPreviewResult).previewId;

  // First apply
  const first = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-a3",
    action: "mutation.apply" as const,
    params: { previewId },
  }));
  assert.ok(first.ok);

  // Second apply
  const second = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-a4",
    action: "mutation.apply" as const,
    params: { previewId },
  }));
  assert.equal(second.ok, false);
  if (second.ok) throw new Error("Expected error");
  assert.equal(second.error.code, "not-found");
});

// ── simulation.command ────────────────────────────────────────────────────────

test("simulation.command fires a transition", () => {
  const executor: SimulationExecutor = (cmd) => {
    assert.equal(cmd.kind, "fire-transition");
    return { currentStateIndex: 1 };
  };
  const host = new AgentHost({ getStore: createMinimalStore, executeSimulation: executor });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-sim-cmd",
    action: "simulation.command" as const,
    params: { kind: "fire-transition" as const, transitionId: "t1" },
  }));

  assert.equal(response.ok, true);
  if (!response.ok) throw new Error("Expected ok");
  const result = response.result as SimulationCommandResult;
  assert.ok(result.revision);
  assert.equal(result.currentStateIndex, 1);
  assert.equal(result.command.kind, "fire-transition");
});

test("simulation.command step-forward", () => {
  const executor: SimulationExecutor = () => ({ currentStateIndex: 2 });
  const host = new AgentHost({ getStore: createMinimalStore, executeSimulation: executor });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-step",
    action: "simulation.command" as const,
    params: { kind: "step-forward" as const },
  }));
  assert.equal(response.ok, true);
});

test("simulation.command rejects when no executor", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-sim-no-exec",
    action: "simulation.command" as const,
    params: { kind: "step-forward" as const },
  }));
  assert.equal(response.ok, false);
  if (!response.ok) assert.equal(response.error.code, "forbidden");
});

test("simulation.command handles executor error", () => {
  const executor: SimulationExecutor = () => { throw new Error("No active simulation"); };
  const host = new AgentHost({ getStore: createMinimalStore, executeSimulation: executor });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-sim-err",
    action: "simulation.command" as const,
    params: { kind: "step-back" as const },
  }));
  assert.equal(response.ok, false);
  if (!response.ok) assert.equal(response.error.code, "conflict");
});

// ── trace.import ──────────────────────────────────────────────────────────────

test("trace.import imports a runtime trace", () => {
  const imported: unknown[] = [];
  const host = new AgentHost({
    getStore: createMinimalStore,
    importTrace: (rs, opts) => { imported.push({ rs, opts }); return { importedStates: 5 }; },
  });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-trace",
    action: "trace.import" as const,
    params: { source: "temporal" as const, workflowId: "wf-1", runId: "run-1", runtimeState: { terminal: false, terminal_place: null, marking: {}, history: { net: "test", states: [], current: 0 } } },
  }));

  assert.equal(response.ok, true);
  if (!response.ok) throw new Error("Expected ok");
  const result = response.result as TraceImportResult;
  assert.equal(result.source, "temporal");
  assert.equal(result.importedStates, 5);
  assert.equal(result.mode, "replay");
  assert.equal(imported.length, 1);
});

test("trace.import rejects when runtimeState is missing", () => {
  const host = new AgentHost({
    getStore: createMinimalStore,
    importTrace: () => ({ importedStates: 0 }),
  });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-trace-no-rs",
    action: "trace.import" as const,
    params: { source: "temporal" as const, workflowId: "wf-1" },
  }));
  assert.equal(response.ok, false);
  if (!response.ok) assert.equal(response.error.code, "invalid-payload");
});

test("trace.import rejects when no importer configured", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-trace-no",
    action: "trace.import" as const,
    params: { source: "temporal" as const, workflowId: "wf-1" },
  }));
  assert.equal(response.ok, false);
  if (!response.ok) assert.equal(response.error.code, "forbidden");
});

test("trace.import handles importer error", () => {
  const host = new AgentHost({
    getStore: createMinimalStore,
    importTrace: () => { throw new Error("Bad trace data"); },
  });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-trace-err",
    action: "trace.import" as const,
    params: { source: "temporal" as const, workflowId: "wf-1" },
  }));
  assert.equal(response.ok, false);
  if (!response.ok) assert.equal(response.error.code, "invalid-payload");
});

// ── Preview invalidation ──────────────────────────────────────────────────────

test("mutation.preview is invalidated on document change", () => {
  const schema = {
    name: "test",
    places: {},
    transitions: {},
    arcs: [],
    subnets: {},
  } as unknown as NetSchema;
  const store = { ...createMinimalStore(), netSchema: schema };
  const host = new AgentHost({ getStore: () => store, executeMutations: () => true });

  // Open subscription and create preview
  sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-sub",
    action: "subscription.open" as const,
    params: { channel: "document" as const },
  }));
  const previewResp = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-p",
    action: "mutation.preview" as const,
    params: {
      operations: [{ kind: "add-place" as const, nodeId: "p1", position: { x: 0, y: 0 } }],
    },
  }));
  assert.ok(previewResp.ok);
  const previewId = (previewResp.result as MutationPreviewResult).previewId;

  // Trigger a document change (not from apply)
  const events = host.notifyChange("document", { reason: "undo" });
  const invalidated = events.find((e) => e.event === "preview.invalidated");
  assert.ok(invalidated, "Should emit preview.invalidated");
  if (invalidated && invalidated.event === "preview.invalidated") {
    assert.equal(invalidated.payload.previewId, previewId);
    assert.equal(invalidated.payload.reason, "document-changed");
  }

  // Applying the old preview should now fail
  const applyResp = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-a",
    action: "mutation.apply" as const,
    params: { previewId },
  }));
  assert.equal(applyResp.ok, false);
  if (!applyResp.ok) {
    assert.equal(applyResp.error.code, "not-found");
  }
});

test("disconnect invalidates active previews", () => {
  const schema = {
    name: "test",
    places: {},
    transitions: {},
    arcs: [],
    subnets: {},
  } as unknown as NetSchema;
  const store = { ...createMinimalStore(), netSchema: schema };
  const host = new AgentHost({ getStore: () => store });

  host.connect();
  sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-p",
    action: "mutation.preview" as const,
    params: {
      operations: [{ kind: "add-place" as const, nodeId: "p1", position: { x: 0, y: 0 } }],
    },
  }));

  const events = host.disconnect();
  const invalidated = events.find((e) => e.event === "preview.invalidated");
  assert.ok(invalidated, "Should emit preview.invalidated on disconnect");
});

// ── Subscriptions ─────────────────────────────────────────────────

test("subscription.open creates a subscription and returns an id", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-sub-1",
    action: "subscription.open" as const,
    params: { channel: "document" as const },
  }));

  assert.equal(response.ok, true);
  assert.equal(response.action, "subscription.open");
  if (!response.ok) throw new Error("Expected ok");
  const result = response.result as SubscriptionOpenResult;
  assert.ok(result.subscriptionId);
  assert.equal(result.channel, "document");
  assert.ok(result.revision !== undefined);
});

test("subscription.close removes an active subscription", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  // Open
  const openResp = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-sub-open",
    action: "subscription.open" as const,
    params: { channel: "selection" as const },
  }));
  assert.ok(openResp.ok);
  const subId = (openResp.result as SubscriptionOpenResult).subscriptionId;

  // Close
  const closeResp = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-sub-close",
    action: "subscription.close" as const,
    params: { subscriptionId: subId },
  }));
  assert.equal(closeResp.ok, true);
  assert.equal(closeResp.action, "subscription.close");
  if (!closeResp.ok) throw new Error("Expected ok");
  const result = closeResp.result as SubscriptionCloseResult;
  assert.equal(result.closed, true);
  assert.equal(result.subscriptionId, subId);
});

test("subscription.close returns not-found for unknown subscription", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const response = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-sub-bad",
    action: "subscription.close" as const,
    params: { subscriptionId: "nonexistent" },
  }));
  assert.equal(response.ok, false);
  if (!response.ok) {
    assert.equal(response.error.code, "not-found");
  }
});

test("notifyChange produces events for active document subscriptions", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  // Open document subscription
  const openResp = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-sub-doc",
    action: "subscription.open" as const,
    params: { channel: "document" as const },
  }));
  assert.ok(openResp.ok);

  const events = host.notifyChange("document", { reason: "mutation-apply" });
  assert.equal(events.length, 1);
  const evt = events[0];
  assert.equal(evt.kind, "event");
  assert.equal(evt.event, "document.changed");
  if (evt.event === "document.changed") {
    assert.ok(evt.payload.revision);
    assert.equal(evt.payload.mode, "edit");
    assert.equal(evt.payload.reason, "mutation-apply");
  }
});

test("notifyChange produces no events when no subscriptions active for channel", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const events = host.notifyChange("document", { reason: "load" });
  assert.equal(events.length, 0);
});

test("notifyChange for selection produces selection.changed events", () => {
  const store = {
    ...createMinimalStore(),
    selectedNodeIds: ["p1" as NodeId],
    focusedSubnet: "sub1",
  };
  const host = new AgentHost({ getStore: () => store });
  sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-sub-sel",
    action: "subscription.open" as const,
    params: { channel: "selection" as const },
  }));

  const events = host.notifyChange("selection");
  assert.equal(events.length, 1);
  assert.equal(events[0].event, "selection.changed");
  if (events[0].event === "selection.changed") {
    assert.deepEqual(events[0].payload.selection.nodeIds, ["p1"]);
    assert.equal(events[0].payload.selection.focusedSubnet, "sub1");
  }
});

test("closed subscription does not receive events", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const openResp = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-sub-x",
    action: "subscription.open" as const,
    params: { channel: "document" as const },
  }));
  assert.ok(openResp.ok);
  const subId = (openResp.result as SubscriptionOpenResult).subscriptionId;

  // Close it
  sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-sub-x-close",
    action: "subscription.close" as const,
    params: { subscriptionId: subId },
  }));

  const events = host.notifyChange("document", { reason: "load" });
  assert.equal(events.length, 0);
});

test("notifyChange for simulation produces simulation.changed events", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-sub-sim",
    action: "subscription.open" as const,
    params: { channel: "simulation" as const },
  }));

  const events = host.notifyChange("simulation");
  assert.equal(events.length, 1);
  assert.equal(events[0].event, "simulation.changed");
  if (events[0].event === "simulation.changed") {
    assert.ok(events[0].payload.revision);
    assert.equal(events[0].payload.mode, "edit");
  }
});

test("disconnect clears all subscriptions and produces closed events", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  host.connect();
  sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-sub-dc",
    action: "subscription.open" as const,
    params: { channel: "document" as const },
  }));

  const events = host.disconnect();
  // Should get subscription.closed event
  assert.ok(events.length >= 1);
  const closedEvt = events.find((e: PetrusAgentEvent) => e.event === "subscription.closed");
  assert.ok(closedEvt);
  if (closedEvt && closedEvt.event === "subscription.closed") {
    assert.equal(closedEvt.payload.channel, "document");
    assert.equal(closedEvt.payload.reason, "disconnect");
  }

  // No events after disconnect
  const postEvents = host.notifyChange("document", { reason: "load" });
  assert.equal(postEvents.length, 0);
});

test("AgentHost sessionId is stable across calls", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const events = host.connect();
  const readyEvent = events.find((e: PetrusAgentEvent) => e.kind === "event" && e.event === "agent.ready");

  const handshakeResponse = sync(host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "req-2",
    action: "agent.handshake" as const,
    params: { clientRole: "sidecar" as const, supportedVersions: [PETRUS_AGENT_VERSION] },
  }));

  assert.ok(readyEvent);
  assert.ok(handshakeResponse.ok);
  const readyPayload = readyEvent.payload as { sessionId: string };
  const hsResult = handshakeResponse.result as { sessionId: string };
  assert.equal(readyPayload.sessionId, hsResult.sessionId);
});

// ── document.open ───────────────────────────────────────────────

test("document.open loads a net file into the store", async () => {
  let openedContent: string | undefined;
  let openedPath: string | undefined;

  const host = new AgentHost({
    getStore: createMinimalStore,
    openFile: async (content, filePath) => {
      openedContent = content;
      openedPath = filePath;
    },
  });

  const fileContent = JSON.stringify({
    fileVersion: "2",
    net: "opened-net",
    arcs: [{ source: "p1", target: "t1" }],
    places: { p1: { initial: 1 } },
    transitions: { t1: {} },
    viewState: { layout: { p1: [0, 0], t1: [100, 0] } },
  });

  const response = await host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "open-1",
    action: "document.open" as const,
    params: { content: fileContent, filePath: "/tmp/test.json" },
  });

  assert.equal(response.kind, "response");
  assert.equal(response.ok, true);
  assert.equal(response.action, "document.open");
  assert.equal(openedContent, fileContent);
  assert.equal(openedPath, "/tmp/test.json");
});

test("document.open returns forbidden when openFile is not configured", async () => {
  const host = new AgentHost({ getStore: createMinimalStore });

  const response = await host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "open-2",
    action: "document.open" as const,
    params: { content: "{}" },
  });

  assert.equal(response.kind, "response");
  assert.equal(response.ok, false);
  if (!response.ok) {
    assert.equal(response.error.code, "forbidden");
  }
});

// ── document.export ─────────────────────────────────────────────

test("document.export returns the serialized net", async () => {
  const exported = { content: '{"fileVersion":"2"}\n', suggestedName: "test-net.json" };
  const host = new AgentHost({
    getStore: createMinimalStore,
    exportFile: () => exported,
  });

  const response = await host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "export-1",
    action: "document.export" as const,
    params: {},
  });

  assert.equal(response.ok, true);
  if (response.ok && response.action === "document.export") {
    assert.deepEqual(response.result, exported);
  }
});

test("document.export returns forbidden when exportFile is not configured", async () => {
  const host = new AgentHost({ getStore: createMinimalStore });

  const response = await host.handleMessage({
    protocol: PETRUS_AGENT_PROTOCOL,
    version: PETRUS_AGENT_VERSION,
    kind: "request" as const,
    requestId: "export-2",
    action: "document.export" as const,
    params: {},
  });

  assert.equal(response.ok, false);
  if (!response.ok) assert.equal(response.error.code, "forbidden");
});
