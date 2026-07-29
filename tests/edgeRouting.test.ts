import test from "node:test";
import assert from "node:assert/strict";
import { Position } from "@xyflow/react";
import { nodesToRects, routeEdge } from "../src/utils/edgeRouting";

test("routeEdge uses default bezier when unobstructed", () => {
  const result = routeEdge(
    0,
    0,
    240,
    0,
    [
      { id: "s", cx: 0, cy: 0, w: 50, h: 50 },
      { id: "t", cx: 240, cy: 0, w: 20, h: 50 },
    ],
    "s",
    "t",
    Position.Right,
    Position.Left,
  );

  assert.equal(result.path.startsWith("M"), true);
  assert.ok(result.path.includes("C"));
  assert.equal(Number.isFinite(result.labelX), true);
  assert.equal(Number.isFinite(result.labelY), true);
});

test("routeEdge creates obstacle-avoiding polyline when blocked", () => {
  const result = routeEdge(
    0,
    0,
    300,
    0,
    [
      { id: "s", cx: 0, cy: 0, w: 50, h: 50 },
      { id: "t", cx: 300, cy: 0, w: 20, h: 50 },
      { id: "blocker", cx: 150, cy: 0, w: 120, h: 120 },
    ],
    "s",
    "t",
    Position.Right,
    Position.Left,
  );

  // Routed path should not be the default bezier in this case.
  assert.ok(!result.path.includes("C"));
  assert.equal(result.path.startsWith("M"), true);
});

test("routeEdge ignores obstacles that contain source/target handle points", () => {
  const result = routeEdge(
    0,
    0,
    240,
    0,
    [
      { id: "s", cx: 0, cy: 0, w: 50, h: 50 },
      { id: "t", cx: 240, cy: 0, w: 20, h: 50 },
      // This obstacle contains the source point, so routeEdge skips it.
      { id: "near-source", cx: 0, cy: 0, w: 120, h: 120 },
    ],
    "s",
    "t",
    Position.Right,
    Position.Left,
  );

  assert.ok(result.path.includes("C"));
});

test("nodesToRects computes absolute bounds, including parent-group offsets", () => {
  const rects = nodesToRects([
    { id: "group.a", type: "namespace-group", position: { x: 100, y: 200 } },
    {
      id: "group.a.p1",
      type: "place",
      position: { x: 10, y: 20 },
      measured: { width: 50, height: 50 },
      parentId: "group.a",
    },
    {
      id: "group.a.t1",
      type: "transition",
      position: { x: 70, y: 20 },
      measured: { width: 20, height: 50 },
      parentId: "group.a",
    },
  ]);

  assert.equal(rects.length, 2);

  const place = rects.find((r) => r.id === "group.a.p1");
  const transition = rects.find((r) => r.id === "group.a.t1");
  assert.ok(place);
  assert.ok(transition);

  assert.deepEqual(place, {
    id: "group.a.p1",
    cx: 135,
    cy: 255,
    w: 60,
    h: 70,
  });

  assert.deepEqual(transition, {
    id: "group.a.t1",
    cx: 180,
    cy: 246,
    w: 60,
    h: 88,
  });
});
