import test from "node:test";
import assert from "node:assert/strict";
import { autoLayout } from "../src/utils/autoLayout";
import type { NetSchema } from "../src/types";

test("autoLayout returns empty object for empty schema", () => {
  const schema = {
    name: "empty",
    places: {},
    transitions: {},
    arcs: [],
    subnets: {},
  } as unknown as NetSchema;

  assert.deepEqual(autoLayout(schema), {});
});

test("autoLayout positions all nodes and treats secondary source places as resources", () => {
  const schema = {
    name: "demo",
    places: { start: {}, resource: {}, done: {} },
    transitions: { t1: {} },
    arcs: [
      { source: "start", target: "t1" },
      { source: "resource", target: "t1" },
      { source: "t1", target: "done" },
    ],
    subnets: {},
  } as unknown as NetSchema;

  const layout = autoLayout(schema);

  assert.deepEqual(new Set(Object.keys(layout)), new Set(["start", "resource", "t1", "done"]));

  const t1 = layout.t1;
  const resource = layout.resource;
  assert.ok(t1);
  assert.ok(resource);

  // Resource place is anchored to its target transition column.
  assert.equal(resource[0], t1[0]);
  // ...and is lifted above it to avoid interfering with the main flow.
  assert.ok(resource[1] < t1[1]);

  // Main flow should go left-to-right.
  assert.ok(layout.start[0] < layout.t1[0]);
  assert.ok(layout.t1[0] < layout.done[0]);
});

test("autoLayout emits absolute ids for nested subnet nodes", () => {
  const schema = {
    name: "root",
    places: {},
    transitions: {},
    arcs: [],
    subnets: {
      payment: {
        name: "payment",
        places: { pending: {}, done: {} },
        transitions: { settle: {} },
        arcs: [
          { source: "pending", target: "settle" },
          { source: "settle", target: "done" },
        ],
        subnets: {},
      },
    },
  } as unknown as NetSchema;

  const layout = autoLayout(schema);

  assert.deepEqual(
    new Set(Object.keys(layout)),
    new Set(["payment.pending", "payment.settle", "payment.done"]),
  );
  assert.ok(layout["payment.pending"][0] < layout["payment.settle"][0]);
  assert.ok(layout["payment.settle"][0] < layout["payment.done"][0]);
});
