import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPreviewHighlights,
  buildFocusHighlights,
  createEmptyHighlightState,
  getHighlightColor,
} from "../src/agent/agentHighlights";

test("createEmptyHighlightState returns empty state", () => {
  const state = createEmptyHighlightState();
  assert.deepEqual(state.nodeHighlights, []);
  assert.equal(state.activityLabel, null);
  assert.equal(state.previewPending, false);
});

test("buildPreviewHighlights marks affected nodes as preview-modify by default", () => {
  const state = buildPreviewHighlights(["p1", "t1"]);
  assert.equal(state.nodeHighlights.length, 2);
  assert.equal(state.nodeHighlights[0].kind, "preview-modify");
  assert.equal(state.previewPending, true);
});

test("buildPreviewHighlights distinguishes added and deleted nodes", () => {
  const state = buildPreviewHighlights(
    ["p1", "p2", "p3"],
    { addedIds: ["p2"], deletedIds: ["p3"] },
  );
  const p1 = state.nodeHighlights.find((h) => h.nodeId === "p1");
  const p2 = state.nodeHighlights.find((h) => h.nodeId === "p2");
  const p3 = state.nodeHighlights.find((h) => h.nodeId === "p3");
  assert.equal(p1?.kind, "preview-modify");
  assert.equal(p2?.kind, "preview-add");
  assert.equal(p3?.kind, "preview-delete");
});

test("buildPreviewHighlights includes activity label", () => {
  const state = buildPreviewHighlights(["p1"], { label: "Adding place p1" });
  assert.equal(state.activityLabel, "Adding place p1");
});

test("buildFocusHighlights marks nodes as focus", () => {
  const state = buildFocusHighlights(["p1", "t1"], "Inspecting selection");
  assert.equal(state.nodeHighlights.length, 2);
  assert.ok(state.nodeHighlights.every((h) => h.kind === "focus"));
  assert.equal(state.activityLabel, "Inspecting selection");
  assert.equal(state.previewPending, false);
});

test("getHighlightColor returns distinct colors for each kind", () => {
  const colors = new Set([
    getHighlightColor("focus"),
    getHighlightColor("preview-add"),
    getHighlightColor("preview-modify"),
    getHighlightColor("preview-delete"),
    getHighlightColor("affected"),
  ]);
  assert.equal(colors.size, 5, "Each kind should have a unique color");
});
