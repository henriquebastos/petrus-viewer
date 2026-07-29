import test from "node:test";
import assert from "node:assert/strict";
import {
  computeGroupBounds,
  getLocalName,
  getNamespace,
  getParentNamespace,
  groupNodeId,
} from "../src/utils/namespace";

test("namespace helpers parse dot-path ids", () => {
  assert.equal(getNamespace("payments.retry.counter"), "payments.retry");
  assert.equal(getNamespace("single"), null);

  assert.equal(getLocalName("payments.retry.counter"), "counter");
  assert.equal(getLocalName("single"), "single");

  assert.equal(getParentNamespace("payments.retry"), "payments");
  assert.equal(getParentNamespace("payments"), null);

  assert.equal(groupNodeId("payments.retry"), "__group__payments.retry");
});

test("computeGroupBounds handles direct members", () => {
  const bounds = computeGroupBounds([[10, 20]], [], 40, 50, 50);
  assert.deepEqual(bounds, {
    x: -30,
    y: -20,
    width: 130,
    height: 130,
  });
});

test("computeGroupBounds expands to include child group rects", () => {
  const bounds = computeGroupBounds(
    [[100, 100]],
    [{ x: 0, y: 0, width: 20, height: 30 }],
    10,
    50,
    50,
  );

  assert.deepEqual(bounds, {
    x: -10,
    y: -10,
    width: 170,
    height: 170,
  });
});

test("computeGroupBounds supports child-only groups", () => {
  const bounds = computeGroupBounds([], [{ x: 40, y: 60, width: 80, height: 100 }], 20);

  assert.deepEqual(bounds, {
    x: 20,
    y: 40,
    width: 120,
    height: 140,
  });
});
