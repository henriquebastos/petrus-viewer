import test from "node:test";
import assert from "node:assert/strict";
import { temporalWorkflowSchemaToNetFile } from "../src/utils/temporalSchema";
import { buildFlatNet } from "../src/utils/flatFormat";
import { collectRefSubnets, stripRefs } from "../src/utils/fileIO";
import { LIVE_TEMPLATE_METADATA_KEY } from "../src/utils/liveSchemaMetadata";
import type { NodeId } from "../src/types";
import type { TemporalWorkflowSchema } from "../src/utils/temporalSchema";

const id = (value: string) => value as NodeId;

const liveSchema: TemporalWorkflowSchema = {
  net: "payment_net",
  places: {
    "client.client_debit.ready": {},
    "client.client_debit.bank.pending": { interface: "input" },
    "client.client_debit.bank.settled": { interface: "output" },
    "loan.loan_to_client.ready": {},
    "loan.loan_to_client.bank.pending": { interface: "input" },
    "loan.loan_to_client.bank.settled": { interface: "output" },
  },
  transitions: {
    "client.client_debit.process": {},
    "client.client_debit.bank.request_transfer": { handler: "request_transfer" },
    "loan.loan_to_client.process": {},
    "loan.loan_to_client.bank.request_transfer": { handler: "request_transfer" },
  },
  arcs: [
    { source: "client.client_debit.ready", target: "client.client_debit.process" },
    { source: "client.client_debit.bank.pending", target: "client.client_debit.bank.request_transfer" },
    { source: "client.client_debit.bank.request_transfer", target: "client.client_debit.bank.settled" },
  ],
  view_states: {
    payment_net: { layout: { [id("client.client_debit")]: [10, 20], [id("loan.loan_to_client")]: [50, 60] } },
    transfer_leg: { layout: { [id("ready")]: [1, 2], [id("process")]: [3, 4], [id("bank")]: [5, 6] } },
    bank: { layout: { [id("pending")]: [7, 8], [id("request_transfer")]: [9, 10], [id("settled")]: [11, 12] } },
  },
  ref_origins: {
    transfer_leg: ["client.client_debit", "loan.loan_to_client"],
    bank: ["client.client_debit.bank", "loan.loan_to_client.bank"],
  },
};

test("temporalWorkflowSchemaToNetFile builds nested schema from resolved flat schema", () => {
  const { file } = temporalWorkflowSchemaToNetFile(liveSchema);

  assert.equal(file.fileVersion, "2");
  assert.equal(file.netSchema.name, "payment_net");
  assert.ok(file.netSchema.subnets.client);
  assert.ok(file.netSchema.subnets.client.subnets.client_debit);
  const clientDebit = file.netSchema.subnets.client.subnets.client_debit;
  const bank = clientDebit.subnets.bank;
  assert.equal(clientDebit.ref, undefined);
  assert.equal(bank.ref, undefined);
  assert.equal(clientDebit.metadata?.[LIVE_TEMPLATE_METADATA_KEY], "transfer_leg");
  assert.equal(bank.metadata?.[LIVE_TEMPLATE_METADATA_KEY], "bank");
  assert.deepEqual(clientDebit.places[id("ready")], {});
  assert.deepEqual(
    bank.transitions[id("request_transfer")],
    { handler: "request_transfer" },
  );
  assert.deepEqual(Object.keys(collectRefSubnets(file.netSchema)).sort(), [
    "client.client_debit",
    "loan.loan_to_client",
  ]);
  clientDebit.metadata = { ...clientDebit.metadata, keep: "yes" };
  const stripped = stripRefs(file.netSchema);
  const strippedClientDebit = stripped.subnets.client.subnets.client_debit;
  assert.equal(strippedClientDebit.metadata?.[LIVE_TEMPLATE_METADATA_KEY], undefined);
  assert.equal(strippedClientDebit.metadata?.keep, "yes");
  assert.deepEqual(strippedClientDebit.places[id("ready")], {});
  assert.ok(strippedClientDebit.subnets.bank);
  assert.equal(buildFlatNet(file).refs, undefined);
});

test("temporalWorkflowSchemaToNetFile maps per-template view states to mounted ref paths", () => {
  const { file, refViewStates } = temporalWorkflowSchemaToNetFile(liveSchema);

  assert.deepEqual(file.viewState?.layout, {
    "client.client_debit": [10, 20],
    "loan.loan_to_client": [50, 60],
  });
  assert.deepEqual(refViewStates["client.client_debit"].layout, {
    ready: [1, 2],
    process: [3, 4],
    bank: [5, 6],
  });
  assert.deepEqual(refViewStates["loan.loan_to_client"].layout, {
    ready: [1, 2],
    process: [3, 4],
    bank: [5, 6],
  });
  assert.notEqual(refViewStates["client.client_debit"], refViewStates["loan.loan_to_client"]);
  assert.deepEqual(refViewStates["client.client_debit.bank"].layout, {
    pending: [7, 8],
    request_transfer: [9, 10],
    settled: [11, 12],
  });
});

test("temporalWorkflowSchemaToNetFile falls back to an empty root view state", () => {
  const { file, refViewStates } = temporalWorkflowSchemaToNetFile({
    ...liveSchema,
    view_states: { transfer_leg: liveSchema.view_states!.transfer_leg },
  });

  assert.deepEqual(file.viewState, { layout: {}, zoom: 1, pan: [0, 0] });
  assert.deepEqual(Object.keys(refViewStates).sort(), ["client.client_debit", "loan.loan_to_client"]);
});

test("stripRefs removes live-only template metadata without polluting prototypes", () => {
  const { file } = temporalWorkflowSchemaToNetFile(liveSchema);
  file.netSchema.metadata = { [LIVE_TEMPLATE_METADATA_KEY]: "payment_net" };
  file.netSchema.subnets.client.subnets.client_debit.metadata = {
    [LIVE_TEMPLATE_METADATA_KEY]: "transfer_leg",
    ["__proto__"]: "polluted",
  };

  const stripped = stripRefs(file.netSchema);

  assert.equal(stripped.metadata, undefined);
  const strippedClientDebit = stripped.subnets.client.subnets.client_debit;
  assert.equal(strippedClientDebit.metadata?.[LIVE_TEMPLATE_METADATA_KEY], undefined);
  assert.equal(strippedClientDebit.metadata?.["__proto__"], "polluted");
  assert.equal(Object.getPrototypeOf(strippedClientDebit.metadata), null);
  assert.deepEqual(strippedClientDebit.places[id("ready")], {});
  assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, "polluted"), false);
});

test("stripRefs removes inherited live template metadata", () => {
  const { file } = temporalWorkflowSchemaToNetFile(liveSchema);
  file.netSchema.metadata = Object.assign(
    Object.create({ [LIVE_TEMPLATE_METADATA_KEY]: "inherited" }),
    { keep: "yes" },
  );

  const stripped = stripRefs(file.netSchema);

  assert.equal(stripped.metadata?.[LIVE_TEMPLATE_METADATA_KEY], undefined);
  assert.equal(stripped.metadata?.keep, "yes");
  assert.equal(Object.getPrototypeOf(stripped.metadata), null);
});

test("temporalWorkflowSchemaToNetFile falls back when root view state key is inherited", () => {
  for (const net of ["constructor", "__proto__"]) {
    const { file } = temporalWorkflowSchemaToNetFile({
      net,
      places: {},
      transitions: {},
      arcs: [],
      view_states: {},
      ref_origins: {},
    });

    assert.equal(file.netSchema.name, net);
    assert.deepEqual(file.viewState, { layout: {}, zoom: 1, pan: [0, 0] });
  }
});

test("temporalWorkflowSchemaToNetFile ignores unsafe ref origin mount paths", () => {
  const { file, refViewStates } = temporalWorkflowSchemaToNetFile({
    ...liveSchema,
    places: {
      ...liveSchema.places,
      "__proto__.polluted": {},
      "client.constructor.polluted": {},
    },
    transitions: {
      ...liveSchema.transitions,
      "loan.prototype.polluted": {},
    },
    arcs: [
      ...liveSchema.arcs,
      { source: "__proto__.polluted", target: "client.client_debit.process" },
    ],
    ref_origins: {
      transfer_leg: ["client.client_debit", "__proto__", "client.constructor", "loan..loan_to_client"],
    },
  });

  assert.equal(Object.prototype.hasOwnProperty.call(refViewStates, "__proto__"), false);
  assert.deepEqual(Object.keys(refViewStates), ["client.client_debit"]);
  assert.equal(file.netSchema.subnets.client.subnets.client_debit.metadata?.[LIVE_TEMPLATE_METADATA_KEY], "transfer_leg");
  assert.equal(Object.prototype.hasOwnProperty.call(file.netSchema.subnets.client.subnets, "constructor"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, "polluted"), false);
});
