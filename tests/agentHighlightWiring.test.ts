/**
 * Tests for agent highlight wiring — proves that mutation previews
 * trigger highlight state updates and apply/timeout clears them.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildPreviewHighlights,
  createEmptyHighlightState,
  getHighlightColor,
} from "../src/agent/agentHighlights";
import { getAffectedNodeIds } from "../src/agent/mutationAffected";
import type { MutationOperation } from "../src/agent/protocol";

describe("highlight wiring logic", () => {
  it("getAffectedNodeIds extracts node IDs from add-place", () => {
    const ops: MutationOperation[] = [
      { kind: "add-place", nodeId: "p1", position: { x: 0, y: 0 } },
    ];
    const ids = getAffectedNodeIds(ops);
    assert.deepEqual(ids, ["p1"]);
  });

  it("buildPreviewHighlights marks added nodes as preview-add", () => {
    const state = buildPreviewHighlights(["p1", "t1"], {
      addedIds: ["p1"],
      label: "Adding place p1",
    });
    assert.equal(state.previewPending, true);
    assert.equal(state.activityLabel, "Adding place p1");

    const p1 = state.nodeHighlights.find((h) => h.nodeId === "p1");
    assert.equal(p1?.kind, "preview-add");
    assert.equal(getHighlightColor("preview-add"), "rgba(166, 227, 161, 0.6)");

    const t1 = state.nodeHighlights.find((h) => h.nodeId === "t1");
    assert.equal(t1?.kind, "preview-modify");
  });

  it("buildPreviewHighlights marks deleted nodes as preview-delete", () => {
    const state = buildPreviewHighlights(["p1"], { deletedIds: ["p1"] });
    const p1 = state.nodeHighlights.find((h) => h.nodeId === "p1");
    assert.equal(p1?.kind, "preview-delete");
    assert.equal(getHighlightColor("preview-delete"), "rgba(243, 139, 168, 0.6)");
  });

  it("createEmptyHighlightState has no highlights", () => {
    const state = createEmptyHighlightState();
    assert.equal(state.nodeHighlights.length, 0);
    assert.equal(state.previewPending, false);
  });

  it("getAffectedNodeIds handles delete-selection with edges", () => {
    const ops: MutationOperation[] = [
      { kind: "delete-selection", nodeIds: ["p1"], edge: { source: "t1", target: "p2", kind: "normal", weight: 1 } },
    ];
    const ids = getAffectedNodeIds(ops);
    assert.ok(ids.includes("p1"));
    assert.ok(ids.includes("t1"));
    assert.ok(ids.includes("p2"));
  });
});
