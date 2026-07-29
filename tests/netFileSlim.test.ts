import test from "node:test";
import assert from "node:assert/strict";
import { parseNetFile } from "../src/utils/fileIO";
import { buildFlatNet } from "../src/utils/flatFormat";
import type { NetFile, NodeId } from "../src/types";

// ── Helpers ──────────────────────────────────────────────────────

function makeMinimalFile(): NetFile {
  return {
    fileVersion: "2",
    netSchema: {
      name: "test-net",
      places: { p1: { initial: 1 } } as Record<NodeId, { initial?: number }>,
      transitions: { t1: {} } as Record<NodeId, Record<string, unknown>>,
      arcs: [{ source: "p1" as NodeId, target: "t1" as NodeId }],
      subnets: {},
    },
    viewState: {
      layout: { p1: [100, 200], t1: [300, 200] } as Record<NodeId, [number, number]>,
    },
  };
}

// ── Tests ────────────────────────────────────────────────────────

test("buildFlatNet produces output without state or schemaHistory", () => {
  const file = makeMinimalFile();
  const flat = buildFlatNet(file);
  const json = JSON.parse(JSON.stringify(flat));
  assert.strictEqual(json.state, undefined, "flat output should not contain state");
  assert.strictEqual(json.schemaHistory, undefined, "flat output should not contain schemaHistory");
  assert.strictEqual(json.fileVersion, "2");
  assert.strictEqual(json.net, "test-net");
});

test("parseNetFile reads v2 flat file", () => {
  const raw = JSON.stringify({
    fileVersion: "2",
    net: "flat-net",
    arcs: [{ source: "p1", target: "t1" }],
    places: { p1: { initial: 1 } },
    transitions: { t1: {} },
    viewState: { layout: { p1: [0, 0], t1: [100, 0] } },
  });
  const file = parseNetFile(raw);
  assert.strictEqual(file.netSchema.name, "flat-net");
  assert.strictEqual(file.fileVersion, "2");
});

test("parseNetFile rejects v1 nested files — only v2 flat is supported", () => {
  const raw = JSON.stringify({
    fileVersion: "1",
    netSchema: {
      name: "old-net",
      places: { p1: {} },
      transitions: { t1: {} },
      arcs: [{ source: "p1", target: "t1" }],
      subnets: {},
    },
    viewState: { layout: { p1: [0, 0], t1: [100, 0] } },
  });
  assert.throws(() => parseNetFile(raw), /fileVersion "2"/);
});
