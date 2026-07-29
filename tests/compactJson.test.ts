import test from "node:test";
import assert from "node:assert/strict";
import { compactJson } from "../src/utils/compactJson";

test("compactJson keeps flat structures inline", () => {
  // null values are filtered out; keys sorted alphabetically
  assert.equal(compactJson({ a: 1, b: "x", c: null }), '{\n  "a": 1,\n  "b": "x"\n}');
  assert.equal(compactJson([1, "x", null]), '[1, "x", null]');
});

test("compactJson formats nested objects and arrays with indentation", () => {
  const value = {
    net: "demo",
    marking: { p1: 1, p2: 0 },
    states: [
      { fired: null, marking: { p1: 1 } },
      { fired: "t1", marking: { p2: 1 }, meta: { nested: true } },
    ],
  };

  // Keys sorted alphabetically; null values filtered; inline objects use ": " spacing
  assert.equal(
    compactJson(value),
    '{\n' +
      '  "marking": {"p1": 1, "p2": 0},\n' +
      '  "net": "demo",\n' +
      '  "states": [\n' +
      '    {\n' +
      '      "marking": {"p1": 1}\n' +
      '    },\n' +
      '    {\n' +
      '      "fired": "t1",\n' +
      '      "marking": {"p2": 1},\n' +
      '      "meta": {"nested": true}\n' +
      '    }\n' +
      '  ]\n' +
      '}',
  );
});

test("compactJson omits undefined and null values", () => {
  const obj = {
    keep: 1,
    skip: undefined,
    nested: { a: 1, b: undefined },
  };

  assert.equal(compactJson(obj), '{\n  "keep": 1,\n  "nested": {"a": 1}\n}');
});

test("compactJson keeps shallow objects in arrays compact per-item", () => {
  // null values are filtered from inline objects
  const value = [{ a: 1 }, { b: "x", c: null }];
  assert.equal(compactJson(value), '[\n  {"a": 1},\n  {"b": "x"}\n]');
});

test("compactJson breaks long inline values when they exceed maxInline", () => {
  // A shallow object whose inline form exceeds 120 chars should go multi-line
  const longArc = {
    source: "debit_failure.cancel_request_before_cutoff_and_also_some_extra_long_path",
    target: "client_failed_item_needs_update_with_extra_suffix",
  };
  const inlined = `{"source": "${longArc.source}", "target": "${longArc.target}"}`;
  assert.ok(inlined.length > 120, `expected > 120 chars, got ${inlined.length}`);

  // In an array, the long object should be expanded
  const result = compactJson([longArc]);
  assert.equal(
    result,
    '[\n' +
      '  {\n' +
      `    "source": "${longArc.source}",\n` +
      `    "target": "${longArc.target}"\n` +
      '  }\n' +
      ']',
  );
});

test("compactJson respects custom maxInline threshold", () => {
  // With a tiny maxInline=10, even short objects expand
  const obj = { a: 1, b: 2 };
  const result = compactJson(obj, 0, undefined, 10);
  assert.equal(result, '{\n  "a": 1,\n  "b": 2\n}');

  // With maxInline=Infinity, everything stays inline
  const arr = [{ source: "a_very_long_source_name", target: "a_very_long_target_name" }];
  const resultInf = compactJson(arr, 0, undefined, Infinity);
  assert.equal(resultInf, '[\n  {"source": "a_very_long_source_name", "target": "a_very_long_target_name"}\n]');
});