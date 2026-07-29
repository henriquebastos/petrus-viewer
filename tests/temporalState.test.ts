import test from "node:test";
import assert from "node:assert/strict";
import { normalizeRuntimeState, parseRuntimeState } from "../src/utils/temporalState";
import type { RuntimeState } from "../src/types";

const runtimeState = {
  terminal: true,
  terminal_place: "demo.done",
  marking: { "demo.p1": 1, "demo.done": 1 },
  history: {
    net: "demo",
    states: [
      { fired: null, marking: { "demo.p1": 1 }, context: {} },
      {
        fired: "demo.t1",
        marking: { "demo.done": 1 },
        context: {},
        enabled: ["demo.t2"],
      },
    ],
    current: 1,
  },
} as unknown as RuntimeState;

test("normalizeRuntimeState strips net-name prefix from ids", () => {
  const normalized = normalizeRuntimeState(runtimeState);
  assert.equal(normalized.terminal_place, "done");
  assert.deepEqual(normalized.marking, { p1: 1, done: 1 });
  assert.equal(normalized.history.states[1].fired, "t1");
  assert.deepEqual(normalized.history.states[1].enabled, ["t2"]);
});

test("parseRuntimeState validates shape and normalizes ids", () => {
  const parsed = parseRuntimeState(JSON.stringify(runtimeState));
  assert.equal(parsed.history.current, 1);
  assert.equal(parsed.history.states[1].fired, "t1");
});

test("parseRuntimeState rejects invalid payloads", () => {
  assert.throws(() => parseRuntimeState("{\"history\":{}}"), /history.states/);
  assert.throws(() => parseRuntimeState("not-json"), /Invalid JSON/);
});
