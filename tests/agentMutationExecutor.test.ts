import test from "node:test";
import assert from "node:assert/strict";
import type { ArcKind } from "../src/types";
import type { MutationOperation } from "../src/agent/protocol";
import { executeMutationBatch, type MutationStoreActions } from "../src/agent/mutationExecutor";

interface Call {
  method: string;
  args: unknown[];
}

function createMockStore(): MutationStoreActions & { calls: Call[] } {
  const calls: Call[] = [];
  const record = (method: string) =>
    (...args: unknown[]) => { calls.push({ method, args }); };

  return {
    calls,
    addPlace: record("addPlace") as MutationStoreActions["addPlace"],
    addTransition: record("addTransition") as MutationStoreActions["addTransition"],
    addArc: record("addArc") as MutationStoreActions["addArc"],
    updateArc: record("updateArc") as MutationStoreActions["updateArc"],
    deleteArc: record("deleteArc") as MutationStoreActions["deleteArc"],
    deleteNode: record("deleteNode") as MutationStoreActions["deleteNode"],
    renameNode: record("renameNode") as MutationStoreActions["renameNode"],
    updateLayouts: record("updateLayouts") as MutationStoreActions["updateLayouts"],
    commitLayout: record("commitLayout") as MutationStoreActions["commitLayout"],
    setPlaceTokens: record("setPlaceTokens") as MutationStoreActions["setPlaceTokens"],
    autoLayout: record("autoLayout") as MutationStoreActions["autoLayout"],
    requestFocusNodes: record("requestFocusNodes") as MutationStoreActions["requestFocusNodes"],
    setFocusedSubnet: record("setFocusedSubnet") as MutationStoreActions["setFocusedSubnet"],
    setTransitionGuard: record("setTransitionGuard") as MutationStoreActions["setTransitionGuard"],
    setTransitionHandler: record("setTransitionHandler") as MutationStoreActions["setTransitionHandler"],
    setTransitionTimer: record("setTransitionTimer") as MutationStoreActions["setTransitionTimer"],
    setPlaceInterface: record("setPlaceInterface") as MutationStoreActions["setPlaceInterface"],
  };
}

test("add-place calls addPlace with correct position", () => {
  const store = createMockStore();
  executeMutationBatch(
    [{ kind: "add-place", nodeId: "p1", position: { x: 100, y: 200 } }],
    store,
  );
  assert.equal(store.calls.length, 1);
  assert.equal(store.calls[0].method, "addPlace");
  assert.deepEqual(store.calls[0].args, ["p1", [100, 200]]);
});

test("add-place with initialTokens calls setPlaceTokens", () => {
  const store = createMockStore();
  executeMutationBatch(
    [{ kind: "add-place", nodeId: "p1", position: { x: 0, y: 0 }, initialTokens: 3 }],
    store,
  );
  assert.equal(store.calls.length, 2);
  assert.equal(store.calls[0].method, "addPlace");
  assert.equal(store.calls[1].method, "setPlaceTokens");
  assert.deepEqual(store.calls[1].args, ["p1", 3]);
});

test("add-place with zero initialTokens does not call setPlaceTokens", () => {
  const store = createMockStore();
  executeMutationBatch(
    [{ kind: "add-place", nodeId: "p1", position: { x: 0, y: 0 }, initialTokens: 0 }],
    store,
  );
  assert.equal(store.calls.length, 1);
  assert.equal(store.calls[0].method, "addPlace");
});

test("add-transition calls addTransition", () => {
  const store = createMockStore();
  executeMutationBatch(
    [{ kind: "add-transition", nodeId: "t1", position: { x: 50, y: 60 } }],
    store,
  );
  assert.equal(store.calls.length, 1);
  assert.equal(store.calls[0].method, "addTransition");
  assert.deepEqual(store.calls[0].args, ["t1", [50, 60]]);
});

test("add-arc calls addArc", () => {
  const store = createMockStore();
  executeMutationBatch(
    [{ kind: "add-arc", source: "p1", target: "t1" }],
    store,
  );
  assert.equal(store.calls.length, 1);
  assert.equal(store.calls[0].method, "addArc");
  assert.deepEqual(store.calls[0].args, ["p1", "t1"]);
});

test("add-arc with kind and weight calls addArc + updateArc", () => {
  const store = createMockStore();
  executeMutationBatch(
    [{ kind: "add-arc", source: "p1", target: "t1", arcKind: "inhibitor", weight: 3 }],
    store,
  );
  assert.equal(store.calls.length, 2);
  assert.equal(store.calls[0].method, "addArc");
  assert.equal(store.calls[1].method, "updateArc");
  assert.deepEqual(store.calls[1].args, ["p1", "t1", { kind: "inhibitor", weight: 3 }]);
});

test("move-nodes calls updateLayouts + commitLayout", () => {
  const store = createMockStore();
  executeMutationBatch(
    [{ kind: "move-nodes", positions: { p1: { x: 10, y: 20 }, t1: { x: 30, y: 40 } } }],
    store,
  );
  assert.equal(store.calls.length, 2);
  assert.equal(store.calls[0].method, "updateLayouts");
  assert.deepEqual(store.calls[0].args, [{ p1: [10, 20], t1: [30, 40] }]);
  assert.equal(store.calls[1].method, "commitLayout");
});

test("rename-node calls renameNode", () => {
  const store = createMockStore();
  executeMutationBatch(
    [{ kind: "rename-node", nodeId: "p1", nextNodeId: "p1_new" }],
    store,
  );
  assert.equal(store.calls.length, 1);
  assert.equal(store.calls[0].method, "renameNode");
  assert.deepEqual(store.calls[0].args, ["p1", "p1_new"]);
});

test("delete-selection with nodes calls deleteNode per node", () => {
  const store = createMockStore();
  executeMutationBatch(
    [{ kind: "delete-selection", nodeIds: ["p1", "t1"] }],
    store,
  );
  assert.equal(store.calls.length, 2);
  assert.equal(store.calls[0].method, "deleteNode");
  assert.deepEqual(store.calls[0].args, ["p1"]);
  assert.equal(store.calls[1].method, "deleteNode");
  assert.deepEqual(store.calls[1].args, ["t1"]);
});

test("delete-selection with edge calls deleteArc before deleteNode", () => {
  const store = createMockStore();
  executeMutationBatch(
    [{
      kind: "delete-selection",
      nodeIds: ["p1"],
      edge: { source: "p1", target: "t1", kind: "normal" as ArcKind, weight: 1 },
    }],
    store,
  );
  assert.equal(store.calls.length, 2);
  assert.equal(store.calls[0].method, "deleteArc");
  assert.deepEqual(store.calls[0].args, ["p1", "t1"]);
  assert.equal(store.calls[1].method, "deleteNode");
});

test("delete-selection with edge only (no nodes)", () => {
  const store = createMockStore();
  executeMutationBatch(
    [{
      kind: "delete-selection",
      nodeIds: [],
      edge: { source: "p1", target: "t1", kind: "normal" as ArcKind, weight: 1 },
    }],
    store,
  );
  assert.equal(store.calls.length, 1);
  assert.equal(store.calls[0].method, "deleteArc");
});

test("batch operations execute in order", () => {
  const store = createMockStore();
  const ops: MutationOperation[] = [
    { kind: "add-place", nodeId: "p2", position: { x: 0, y: 0 } },
    { kind: "add-transition", nodeId: "t2", position: { x: 100, y: 0 } },
    { kind: "add-arc", source: "p2", target: "t2" },
  ];
  executeMutationBatch(ops, store);
  assert.equal(store.calls[0].method, "addPlace");
  assert.equal(store.calls[1].method, "addTransition");
  assert.equal(store.calls[2].method, "addArc");
});

test("auto-layout calls autoLayout", () => {
  const store = createMockStore();
  executeMutationBatch([{ kind: "auto-layout" }], store);
  assert.equal(store.calls.length, 1);
  assert.equal(store.calls[0].method, "autoLayout");
});

test("focus-nodes calls requestFocusNodes", () => {
  const store = createMockStore();
  executeMutationBatch([{ kind: "focus-nodes", nodeIds: ["p1", "t1"] }], store);
  assert.equal(store.calls.length, 1);
  assert.equal(store.calls[0].method, "requestFocusNodes");
  assert.deepEqual(store.calls[0].args, [["p1", "t1"]]);
});

test("set-focused-subnet calls setFocusedSubnet", () => {
  const store = createMockStore();
  executeMutationBatch([{ kind: "set-focused-subnet", path: "sub.inner" }], store);
  assert.equal(store.calls.length, 1);
  assert.equal(store.calls[0].method, "setFocusedSubnet");
  assert.deepEqual(store.calls[0].args, ["sub.inner"]);
});

test("empty batch executes without error", () => {
  const store = createMockStore();
  executeMutationBatch([], store);
  assert.equal(store.calls.length, 0);
});

test("set-guard calls setTransitionGuard", () => {
  const store = createMockStore();
  executeMutationBatch([{ kind: "set-guard", nodeId: "t1", guard: "is_ready" }], store);
  assert.equal(store.calls.length, 1);
  assert.equal(store.calls[0].method, "setTransitionGuard");
  assert.deepEqual(store.calls[0].args, ["t1", "is_ready"]);
});

test("set-handler calls setTransitionHandler", () => {
  const store = createMockStore();
  executeMutationBatch([{ kind: "set-handler", nodeId: "t1", handler: "process_payment" }], store);
  assert.equal(store.calls[0].method, "setTransitionHandler");
  assert.deepEqual(store.calls[0].args, ["t1", "process_payment"]);
});

test("set-handler with null clears the handler", () => {
  const store = createMockStore();
  executeMutationBatch([{ kind: "set-handler", nodeId: "t1", handler: null }], store);
  assert.deepEqual(store.calls[0].args, ["t1", null]);
});

test("set-timer calls setTransitionTimer", () => {
  const store = createMockStore();
  executeMutationBatch([{ kind: "set-timer", nodeId: "t1", timer: true }], store);
  assert.equal(store.calls[0].method, "setTransitionTimer");
  assert.deepEqual(store.calls[0].args, ["t1", true]);
});

test("set-place-interface calls setPlaceInterface", () => {
  const store = createMockStore();
  executeMutationBatch([{ kind: "set-place-interface", nodeId: "p1", iface: "output" }], store);
  assert.equal(store.calls[0].method, "setPlaceInterface");
  assert.deepEqual(store.calls[0].args, ["p1", "output"]);
});

test("set-place-interface with null clears the interface", () => {
  const store = createMockStore();
  executeMutationBatch([{ kind: "set-place-interface", nodeId: "p1", iface: null }], store);
  assert.deepEqual(store.calls[0].args, ["p1", undefined]);
});
