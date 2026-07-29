import test from "node:test";
import assert from "node:assert/strict";
import type { NetSchema, NodeId } from "../src/types";
import type { AgentStoreSnapshot } from "../src/agent/host";
import type { MutationOperation } from "../src/agent/protocol";
import { previewMutations } from "../src/agent/mutationOps";

function createStore(overrides: Partial<AgentStoreSnapshot> = {}): AgentStoreSnapshot {
  return {
    mode: "edit",
    netSchema: null,
    viewState: { layout: {} as Record<NodeId, [number, number]> },
    state: null,
    selectedNodeIds: [] as NodeId[],
    selectedEdge: null,
    focusedSubnet: "",
    refViewStates: {},
    terminalPlace: null,
    isTerminal: false,
    ...overrides,
  };
}

const testSchema = {
  name: "test-net",
  places: { p1: { tokens: 1 }, p2: { tokens: 0 } },
  transitions: { t1: {} },
  arcs: [
    { source: "p1", target: "t1" },
    { source: "t1", target: "p2" },
  ],
  subnets: {},
} as unknown as NetSchema;

function storeWithSchema(overrides: Partial<AgentStoreSnapshot> = {}): AgentStoreSnapshot {
  return createStore({ netSchema: testSchema, ...overrides });
}

// ── Mode guard ────────────────────────────────────────────────────

test("previewMutations rejects operations in replay mode", () => {
  const ops: MutationOperation[] = [
    { kind: "add-place", nodeId: "p3", position: { x: 0, y: 0 } },
  ];
  const result = previewMutations(ops, storeWithSchema({ mode: "replay" }));
  assert.equal(result.valid, false);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].kind, "mode-guard");
  assert.ok(result.errors[0].message.includes("replay"));
});

test("previewMutations rejects operations in live mode", () => {
  const ops: MutationOperation[] = [
    { kind: "add-place", nodeId: "p3", position: { x: 0, y: 0 } },
  ];
  const result = previewMutations(ops, storeWithSchema({ mode: "live" }));
  assert.equal(result.valid, false);
  assert.equal(result.errors[0].kind, "mode-guard");
});

// ── add-place ─────────────────────────────────────────────────────

test("previewMutations validates add-place with new id", () => {
  const ops: MutationOperation[] = [
    { kind: "add-place", nodeId: "p3", position: { x: 100, y: 200 } },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, true);
  assert.equal(result.errors.length, 0);
  assert.ok(result.summary.includes("add place"));
});

test("previewMutations rejects add-place with duplicate id", () => {
  const ops: MutationOperation[] = [
    { kind: "add-place", nodeId: "p1", position: { x: 0, y: 0 } },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, false);
  assert.equal(result.errors[0].kind, "duplicate-id");
});

test("previewMutations rejects add-place with negative tokens", () => {
  const ops: MutationOperation[] = [
    { kind: "add-place", nodeId: "p3", position: { x: 0, y: 0 }, initialTokens: -1 },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, false);
  assert.equal(result.errors[0].kind, "invalid-tokens");
});

// ── add-transition ────────────────────────────────────────────────

test("previewMutations validates add-transition with new id", () => {
  const ops: MutationOperation[] = [
    { kind: "add-transition", nodeId: "t2", position: { x: 200, y: 300 } },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, true);
  assert.ok(result.summary.includes("add transition"));
});

test("previewMutations rejects add-transition with duplicate id", () => {
  const ops: MutationOperation[] = [
    { kind: "add-transition", nodeId: "t1", position: { x: 0, y: 0 } },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, false);
  assert.equal(result.errors[0].kind, "duplicate-id");
});

// ── add-arc ───────────────────────────────────────────────────────

test("previewMutations validates add-arc with existing nodes", () => {
  const ops: MutationOperation[] = [
    { kind: "add-arc", source: "p2", target: "t1" },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, true);
  assert.ok(result.summary.includes("add arc"));
});

test("previewMutations rejects add-arc with unknown source", () => {
  const ops: MutationOperation[] = [
    { kind: "add-arc", source: "p_unknown", target: "t1" },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, false);
  assert.equal(result.errors[0].kind, "unknown-node");
});

test("previewMutations rejects add-arc with invalid weight", () => {
  const ops: MutationOperation[] = [
    { kind: "add-arc", source: "p1", target: "t1", weight: 0 },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, false);
  assert.equal(result.errors[0].kind, "invalid-weight");
});

// ── move-nodes ────────────────────────────────────────────────────

test("previewMutations validates move-nodes with existing nodes", () => {
  const ops: MutationOperation[] = [
    { kind: "move-nodes", positions: { p1: { x: 50, y: 60 }, t1: { x: 150, y: 160 } } },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, true);
  assert.equal(result.warnings.length, 0);
  assert.ok(result.summary.includes("move 2 node(s)"));
});

test("previewMutations warns about unknown nodes in move-nodes", () => {
  const ops: MutationOperation[] = [
    { kind: "move-nodes", positions: { p_unknown: { x: 0, y: 0 } } },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, true); // warning, not error
  assert.equal(result.warnings.length, 1);
  assert.ok(result.warnings[0].includes("p_unknown"));
});

test("previewMutations rejects move-nodes with empty positions", () => {
  const ops: MutationOperation[] = [
    { kind: "move-nodes", positions: {} },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, false);
  assert.equal(result.errors[0].kind, "empty-positions");
});

// ── rename-node ───────────────────────────────────────────────────

test("previewMutations validates rename-node", () => {
  const ops: MutationOperation[] = [
    { kind: "rename-node", nodeId: "p1", nextNodeId: "p1_renamed" },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, true);
  assert.ok(result.summary.includes('rename "p1"'));
});

test("previewMutations rejects rename of unknown node", () => {
  const ops: MutationOperation[] = [
    { kind: "rename-node", nodeId: "p_unknown", nextNodeId: "p_new" },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, false);
  assert.equal(result.errors[0].kind, "unknown-node");
});

test("previewMutations rejects rename to existing name", () => {
  const ops: MutationOperation[] = [
    { kind: "rename-node", nodeId: "p1", nextNodeId: "t1" },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, false);
  assert.equal(result.errors[0].kind, "duplicate-id");
});

test("previewMutations warns on rename to same name", () => {
  const ops: MutationOperation[] = [
    { kind: "rename-node", nodeId: "p1", nextNodeId: "p1" },
  ];
  const result = previewMutations(ops, storeWithSchema());
  // valid but warns — it's a no-op
  assert.equal(result.warnings.length, 1);
  assert.ok(result.warnings[0].includes("no-op"));
});

// ── delete-selection ──────────────────────────────────────────────

test("previewMutations validates delete-selection with known nodes", () => {
  const ops: MutationOperation[] = [
    { kind: "delete-selection", nodeIds: ["p1", "t1"] },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, true);
  assert.ok(result.summary.includes("delete 2 node(s)"));
});

test("previewMutations warns about unknown nodes in delete-selection", () => {
  const ops: MutationOperation[] = [
    { kind: "delete-selection", nodeIds: ["p_unknown"] },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, true); // warning, not error
  assert.equal(result.warnings.length, 1);
});

test("previewMutations rejects empty delete-selection", () => {
  const ops: MutationOperation[] = [
    { kind: "delete-selection", nodeIds: [] },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, false);
  assert.equal(result.errors[0].kind, "empty-selection");
});

test("previewMutations accepts delete-selection with edge only", () => {
  const ops: MutationOperation[] = [
    {
      kind: "delete-selection",
      nodeIds: [],
      edge: { source: "p1", target: "t1", kind: "normal", weight: 1 },
    },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, true);
  assert.ok(result.summary.includes("1 edge"));
});

// ── Batch operations ──────────────────────────────────────────────

test("previewMutations validates batch with forward references", () => {
  const ops: MutationOperation[] = [
    { kind: "add-place", nodeId: "p_new", position: { x: 0, y: 0 } },
    { kind: "add-arc", source: "p_new", target: "t1" },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, true);
  assert.equal(result.errors.length, 0);
});

test("previewMutations detects duplicate ids across batch operations", () => {
  const ops: MutationOperation[] = [
    { kind: "add-place", nodeId: "p_new", position: { x: 0, y: 0 } },
    { kind: "add-transition", nodeId: "p_new", position: { x: 100, y: 0 } },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, false);
  assert.equal(result.errors[0].kind, "duplicate-id");
});

test("previewMutations with null netSchema validates structural ops", () => {
  const ops: MutationOperation[] = [
    { kind: "add-place", nodeId: "p1", position: { x: 0, y: 0 } },
    { kind: "add-arc", source: "p1", target: "t1" },
  ];
  const result = previewMutations(ops, createStore());
  // p1 is added in batch, t1 doesn't exist and isn't added
  assert.equal(result.valid, false);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].kind, "unknown-node");
  assert.ok(result.errors[0].message.includes("t1"));
});

// ── Summary formatting ───────────────────────────────────────────

test("previewMutations generates readable summary for multiple ops", () => {
  const ops: MutationOperation[] = [
    { kind: "add-place", nodeId: "p3", position: { x: 0, y: 0 } },
    { kind: "add-transition", nodeId: "t2", position: { x: 100, y: 0 } },
    { kind: "add-arc", source: "p3", target: "t2" },
  ];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, true);
  assert.ok(result.summary.includes("add place"));
  assert.ok(result.summary.includes("add transition"));
  assert.ok(result.summary.includes("add arc"));
});

// ── auto-layout ───────────────────────────────────────────────────

test("previewMutations validates auto-layout", () => {
  const ops: MutationOperation[] = [{ kind: "auto-layout" }];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, true);
  assert.ok(result.summary.includes("auto-layout"));
});

// ── focus-nodes ───────────────────────────────────────────────────

test("previewMutations validates focus-nodes", () => {
  const ops: MutationOperation[] = [{ kind: "focus-nodes", nodeIds: ["p1", "t1"] }];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, true);
  assert.ok(result.summary.includes("focus 2 node(s)"));
});

test("previewMutations rejects empty focus-nodes", () => {
  const ops: MutationOperation[] = [{ kind: "focus-nodes", nodeIds: [] }];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, false);
  assert.equal(result.errors[0].kind, "empty-focus");
});

test("previewMutations warns about unknown focus-nodes", () => {
  const ops: MutationOperation[] = [{ kind: "focus-nodes", nodeIds: ["unknown"] }];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, true);
  assert.ok(result.warnings.length > 0);
});

// ── set-focused-subnet ────────────────────────────────────────────

test("previewMutations validates set-focused-subnet", () => {
  const ops: MutationOperation[] = [{ kind: "set-focused-subnet", path: "sub.inner" }];
  const result = previewMutations(ops, storeWithSchema());
  assert.equal(result.valid, true);
  assert.ok(result.summary.includes("set focused subnet"));
});

test("previewMutations returns 'No operations' for empty array", () => {
  const result = previewMutations([], storeWithSchema());
  assert.equal(result.valid, true);
  assert.equal(result.summary, "No operations");
});
