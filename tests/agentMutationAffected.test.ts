import test from "node:test";
import assert from "node:assert/strict";
import type { MutationOperation } from "../src/agent/protocol";
import { getAffectedNodeIds } from "../src/agent/mutationAffected";

test("getAffectedNodeIds returns nodeId for add-place", () => {
  const ops: MutationOperation[] = [
    { kind: "add-place", nodeId: "p1", position: { x: 0, y: 0 } },
  ];
  assert.deepEqual(getAffectedNodeIds(ops), ["p1"]);
});

test("getAffectedNodeIds returns source and target for add-arc", () => {
  const ops: MutationOperation[] = [
    { kind: "add-arc", source: "p1", target: "t1" },
  ];
  const ids = getAffectedNodeIds(ops);
  assert.ok(ids.includes("p1"));
  assert.ok(ids.includes("t1"));
});

test("getAffectedNodeIds returns all position keys for move-nodes", () => {
  const ops: MutationOperation[] = [
    { kind: "move-nodes", positions: { p1: { x: 0, y: 0 }, t1: { x: 10, y: 20 } } },
  ];
  const ids = getAffectedNodeIds(ops);
  assert.ok(ids.includes("p1"));
  assert.ok(ids.includes("t1"));
});

test("getAffectedNodeIds returns both old and new id for rename-node", () => {
  const ops: MutationOperation[] = [
    { kind: "rename-node", nodeId: "p1", nextNodeId: "p1_new" },
  ];
  const ids = getAffectedNodeIds(ops);
  assert.ok(ids.includes("p1"));
  assert.ok(ids.includes("p1_new"));
});

test("getAffectedNodeIds returns nodes and edge endpoints for delete-selection", () => {
  const ops: MutationOperation[] = [
    {
      kind: "delete-selection",
      nodeIds: ["p1"],
      edge: { source: "p2", target: "t1", kind: "normal", weight: 1 },
    },
  ];
  const ids = getAffectedNodeIds(ops);
  assert.ok(ids.includes("p1"));
  assert.ok(ids.includes("p2"));
  assert.ok(ids.includes("t1"));
});

test("getAffectedNodeIds deduplicates across operations", () => {
  const ops: MutationOperation[] = [
    { kind: "add-place", nodeId: "p1", position: { x: 0, y: 0 } },
    { kind: "add-arc", source: "p1", target: "t1" },
  ];
  const ids = getAffectedNodeIds(ops);
  assert.equal(ids.filter((id) => id === "p1").length, 1);
});

test("getAffectedNodeIds returns empty for auto-layout", () => {
  assert.deepEqual(getAffectedNodeIds([{ kind: "auto-layout" }]), []);
});

test("getAffectedNodeIds returns empty for set-focused-subnet", () => {
  assert.deepEqual(getAffectedNodeIds([{ kind: "set-focused-subnet", path: "sub" }]), []);
});

test("getAffectedNodeIds returns nodeIds for focus-nodes", () => {
  const ids = getAffectedNodeIds([{ kind: "focus-nodes", nodeIds: ["p1", "t1"] }]);
  assert.ok(ids.includes("p1"));
  assert.ok(ids.includes("t1"));
});
