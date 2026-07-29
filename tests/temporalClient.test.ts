import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_HOST, queryWorkflowSchema } from "../src/utils/temporalClient";
import { LIVE_TEMPLATE_METADATA_KEY } from "../src/utils/liveSchemaMetadata";
import type { NodeId } from "../src/types";
import type { TemporalWorkflowSchema } from "../src/utils/temporalSchema";

const id = (value: string) => value as NodeId;

const schemaPayload: TemporalWorkflowSchema = {
  net: "demo",
  places: { "leg.ready": {} },
  transitions: { "leg.go": {} },
  arcs: [{ source: "leg.ready", target: "leg.go" }],
  view_states: {
    demo: { layout: { leg: [10, 20] } as never },
    template: { layout: { ready: [1, 2], go: [3, 4] } as never },
  },
  ref_origins: { template: ["leg"] },
};

const unicodeSchemaPayload: TemporalWorkflowSchema = {
  net: "démo",
  places: { "leg.ready": { label: "ação concluída ✅" } },
  transitions: { "leg.go": {} },
  arcs: [{ source: "leg.ready", target: "leg.go" }],
  view_states: {
    démo: { layout: { leg: [10, 20] } as never },
    témplate: { layout: { ready: [1, 2], go: [3, 4] } as never },
  },
  ref_origins: { témplate: ["leg"] },
};

function base64Utf8(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64");
}

test("queryWorkflowSchema calls Temporal get_schema and returns a Petrus net file", async (t) => {
  const originalFetch = globalThis.fetch;
  const requests: { url: string; init?: RequestInit }[] = [];
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), init });
    return new Response(JSON.stringify({ queryResult: [schemaPayload] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const result = await queryWorkflowSchema(DEFAULT_HOST, "optibox", "workflow-1");

  assert.equal(requests[0].url, "/temporal/api/v1/namespaces/optibox/workflows/workflow-1/query/get_schema");
  assert.equal(requests[0].init?.method, "POST");
  assert.equal(requests[0].init?.body, "{}");
  assert.equal(result.file.netSchema.name, "demo");
  assert.equal(result.file.netSchema.subnets.leg.ref, undefined);
  assert.equal(result.file.netSchema.subnets.leg.metadata?.[LIVE_TEMPLATE_METADATA_KEY], "template");
  assert.deepEqual(result.file.viewState?.layout, { leg: [10, 20] });
  assert.deepEqual(result.refViewStates.leg.layout, { ready: [1, 2], go: [3, 4] });
});

test("queryWorkflowSchema decodes base64 Temporal query payloads as UTF-8", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async () => new Response(
    JSON.stringify({ queryResult: { payloads: [{ data: base64Utf8(unicodeSchemaPayload) }] } }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );

  const result = await queryWorkflowSchema("localhost:7243", "optibox", "workflow-1");

  assert.equal(result.file.netSchema.name, "démo");
  assert.equal(result.file.netSchema.subnets.leg.metadata?.[LIVE_TEMPLATE_METADATA_KEY], "témplate");
  assert.equal(result.file.netSchema.subnets.leg.places[id("ready")].label, "ação concluída ✅");
});

test("queryWorkflowSchema accepts raw JSON Temporal query payload data", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async () => new Response(
    JSON.stringify({ queryResult: { payloads: [{ data: JSON.stringify(schemaPayload) }] } }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );

  const result = await queryWorkflowSchema("localhost:7243", "optibox", "workflow-1");

  assert.equal(result.file.netSchema.name, "demo");
  assert.deepEqual(result.refViewStates.leg.layout, { ready: [1, 2], go: [3, 4] });
});
