import test from "node:test";
import assert from "node:assert/strict";
import { computeEnabled } from "../src/utils/computeEnabled";
import { fireTransition } from "../src/utils/fireTransition";
import type { NetSchema } from "../src/types";
import { id } from "./helpers";

const schema = {
  name: "net",
  places: { p1: {}, p2: {}, p3: {} },
  transitions: { t1: {}, t2: {}, t3: {} },
  arcs: [
    { source: "p1", target: "t1" },
    { source: "p2", target: "t1", kind: "inhibitor", weight: 1 },
    { source: "t1", target: "p3", weight: 2 },
    { source: "p1", target: "t2", kind: "read", weight: 1 },
    { source: "t2", target: "p2", weight: 1 },
    { source: "p2", target: "t3", weight: 2 },
    { source: "t3", target: "p1", weight: 1 },
  ],
  subnets: {},
} as unknown as NetSchema;

test("computeEnabled respects normal/read/inhibitor arc semantics", () => {
  const enabledA = computeEnabled(schema, { [id("p1")]: 1 });
  assert.deepEqual(new Set(["t1", "t2"]), enabledA);

  const enabledB = computeEnabled(schema, { [id("p1")]: 1, [id("p2")]: 1 });
  assert.deepEqual(new Set(["t2"]), enabledB);

  const enabledC = computeEnabled(schema, { [id("p2")]: 2 });
  assert.deepEqual(new Set(["t3"]), enabledC);
});

test("fireTransition consumes and produces tokens correctly", () => {
  const marking = { [id("p1")]: 2 };
  const next = fireTransition(schema, marking, id("t1"));
  assert.ok(next);
  assert.deepEqual(next, { p1: 1, p3: 2 });
});

test("fireTransition read arcs do not consume tokens", () => {
  const marking = { [id("p1")]: 1 };
  const next = fireTransition(schema, marking, id("t2"));
  assert.ok(next);
  assert.deepEqual(next, { p1: 1, p2: 1 });
});

test("fireTransition blocks inhibitor and insufficient-token cases", () => {
  const inhibitorBlocked = fireTransition(schema, { [id("p1")]: 1, [id("p2")]: 1 }, id("t1"));
  assert.equal(inhibitorBlocked, null);

  const notEnoughTokens = fireTransition(schema, { [id("p2")]: 1 }, id("t3"));
  assert.equal(notEnoughTokens, null);
});
