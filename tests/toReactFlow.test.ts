import test from "node:test";
import assert from "node:assert/strict";
import { toReactFlow } from "../src/utils/toReactFlow";
import { LIVE_TEMPLATE_METADATA_KEY } from "../src/utils/liveSchemaMetadata";
import type { NetSchema, NodeId, ViewState } from "../src/types";

const cssVars: Record<string, string> = {
  "--text": "#111111",
  "--read-arc": "#3366ff",
  "--inhibitor": "#cc0000",
};

(globalThis as { document?: unknown }).document = { documentElement: {} };
(globalThis as { getComputedStyle?: unknown }).getComputedStyle = (() => ({
  getPropertyValue(name: string) {
    return cssVars[name] ?? "";
  },
})) as unknown;

const id = (s: string) => s as NodeId;

function makeSchema(): NetSchema {
  return {
    name: "root",
    places: { res: {} },
    transitions: { t0: {} },
    arcs: [{ source: "res", target: "t0", kind: "inhibitor" }],
    subnets: {
      payment: {
        name: "payment",
        places: { pending: { initial: 2 }, done: {} },
        transitions: { settle: { guard: "ok", handler: "settle" } },
        arcs: [
          { source: "pending", target: "settle", weight: 2 },
          { source: "done", target: "settle", kind: "read" },
          { source: "settle", target: "done" },
        ],
        subnets: {},
      },
    },
  } as unknown as NetSchema;
}

function makeViewState(): ViewState {
  return {
    layout: {
      [id("res")]: [0, 80],
      [id("t0")]: [120, 80],
      [id("payment.pending")]: [300, 50],
      [id("payment.settle")]: [430, 50],
      [id("payment.done")]: [560, 50],
    },
    zoom: 1,
    pan: [0, 0],
  };
}

test("toReactFlow builds namespace groups, nodes, and styled edges", () => {
  const { nodes, edges } = toReactFlow(
    makeSchema(),
    makeViewState(),
    { [id("res")]: 0, [id("payment.pending")]: 2, [id("payment.done")]: 1 },
    { source: id("payment.done"), target: id("payment.settle") },
    [id("payment.settle")],
    new Set([id("payment.settle")]),
    id("payment.done"),
    true,
  );

  const group = nodes.find((n) => n.id === "__group__payment");
  assert.ok(group);
  assert.equal(group?.type, "namespace-group");

  const terminalPlace = nodes.find((n) => n.id === "payment.done");
  assert.ok(terminalPlace);
  assert.equal(terminalPlace?.parentId, "__group__payment");
  assert.equal((terminalPlace?.data as { terminalActive?: boolean }).terminalActive, true);

  const transition = nodes.find((n) => n.id === "payment.settle");
  assert.ok(transition);
  assert.equal(transition?.selected, true);
  assert.equal((transition?.data as { enabled?: boolean }).enabled, true);

  const readEdge = edges.find((e) => e.source === "payment.done" && e.target === "payment.settle");
  assert.ok(readEdge);
  assert.equal(readEdge?.label, undefined);
  assert.equal(readEdge?.selected, true);
  assert.equal(readEdge?.style?.strokeDasharray, "5 5");
  assert.equal(readEdge?.style?.stroke, "#3366ff");
  assert.equal(readEdge?.sourceHandle !== undefined, true);
  assert.equal(readEdge?.targetHandle !== undefined, true);

  const inhibitorEdge = edges.find((e) => e.source === "res" && e.target === "t0");
  assert.ok(inhibitorEdge);
  assert.equal(inhibitorEdge?.style?.stroke, "#cc0000");

  const normalWeightedEdge = edges.find((e) => e.source === "payment.pending" && e.target === "payment.settle");
  assert.ok(normalWeightedEdge);
  assert.equal(normalWeightedEdge?.label, "2");
  assert.equal(normalWeightedEdge?.style?.stroke, "#111111");
});

test("toReactFlow renders live-template metadata boundaries as ref nodes", () => {
  const schema = makeSchema();
  schema.subnets.payment.metadata = { [LIVE_TEMPLATE_METADATA_KEY]: "transfer_leg" };
  const viewState = makeViewState();
  viewState.layout[id("payment")] = [240, 40];

  const { nodes } = toReactFlow(schema, viewState, {});

  const refNode = nodes.find((n) => n.id === "payment");
  assert.ok(refNode);
  assert.equal(refNode.type, "ref-net");
  assert.equal((refNode.data as { ref?: string }).ref, "transfer_leg");
  assert.equal(nodes.some((n) => n.id === "payment.pending"), false);
});

test("toReactFlow annotates place and transition classifications", () => {
  const { nodes } = toReactFlow(makeSchema(), makeViewState(), { [id("res")]: 0, [id("payment.pending")]: 2, [id("payment.done")]: 0 });

  const resourcePlace = nodes.find((n) => n.id === "payment.pending");
  assert.ok(resourcePlace);
  assert.equal((resourcePlace?.data as { placeType?: string }).placeType, "resource");

  const sourceTransition = nodes.find((n) => n.id === "t0");
  assert.ok(sourceTransition);
  assert.equal((sourceTransition?.data as { isSource?: boolean }).isSource, false);
});
