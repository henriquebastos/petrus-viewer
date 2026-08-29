import test from "node:test";
import assert from "node:assert/strict";
import type { NodeId } from "../src/types";
import {
  PETRUS_AGENT_PROTOCOL,
  PETRUS_AGENT_VERSION,
  createErrorResponse,
  createEvent,
  createProtocolFixtures,
  createRequest,
  createSuccessResponse,
  parseAgentMessage,
  selectedEdgeToRef,
  serializeAgentMessage,
} from "../src/agent/protocol";

test("protocol fixtures cover the major browser-sidecar capability shapes", () => {
  const fixtures = createProtocolFixtures();
  const parsed = Object.values(fixtures).map((message) => parseAgentMessage(JSON.parse(serializeAgentMessage(message))));

  assert.equal(parsed.length, 6);
  assert.deepEqual(
    parsed.map((message) => message.kind),
    ["request", "request", "request", "request", "request", "event"],
  );
  assert.deepEqual(
    parsed.map((message) => message.kind === "event" ? message.event : message.action),
    [
      "agent.handshake",
      "document.inspect",
      "mutation.preview",
      "simulation.command",
      "trace.import",
      "agent.ready",
    ],
  );
});

test("request, success response, and error response round-trip through JSON", () => {
  const request = createRequest({
    requestId: "req-1",
    action: "subscription.open",
    params: { channel: "canvas" },
  });
  const success = createSuccessResponse({
    requestId: "req-1",
    action: "subscription.open",
    result: { subscriptionId: "sub-1", channel: "canvas", revision: "rev-1" },
  });
  const failure = createErrorResponse("req-1", "subscription.open", {
    code: "invalid-payload",
    message: "channel is missing",
  });

  assert.deepEqual(parseAgentMessage(JSON.parse(serializeAgentMessage(request))), request);
  assert.deepEqual(parseAgentMessage(JSON.parse(serializeAgentMessage(success))), success);
  assert.deepEqual(parseAgentMessage(JSON.parse(serializeAgentMessage(failure))), failure);
});


test("document.open requests round-trip through JSON", () => {
  const request = createRequest({
    requestId: "req-open",
    action: "document.open",
    params: { content: '{"net":"opened-net"}', filePath: "/tmp/opened-net.json" },
  });

  assert.deepEqual(parseAgentMessage(JSON.parse(serializeAgentMessage(request))), request);
});

test("document.export requests and responses round-trip through JSON", () => {
  const request = createRequest({
    requestId: "req-export",
    action: "document.export",
    params: {},
  });
  const response = createSuccessResponse({
    requestId: "req-export",
    action: "document.export",
    result: { content: '{"fileVersion":"2"}\n', suggestedName: "net.json" },
  });

  assert.deepEqual(parseAgentMessage(JSON.parse(serializeAgentMessage(request))), request);
  assert.deepEqual(parseAgentMessage(JSON.parse(serializeAgentMessage(response))), response);
});

test("parseAgentMessage normalizes legacy protocolVersion and action aliases", () => {
  const legacy = {
    protocol: PETRUS_AGENT_PROTOCOL,
    protocolVersion: PETRUS_AGENT_VERSION,
    kind: "request",
    requestId: "req-legacy",
    action: "runtime.command",
    params: { kind: "fire-transition", transitionId: "t42" },
  };

  const parsed = parseAgentMessage(legacy);
  assert.equal(parsed.kind, "request");
  assert.equal(parsed.version, PETRUS_AGENT_VERSION);
  assert.equal(parsed.action, "simulation.command");
});

test("parseAgentMessage normalizes all legacy request action aliases", () => {
  const aliases: [string, string, Record<string, unknown>][] = [
    ["net.inspect", "document.inspect", {}],
    ["runtime.inspect", "simulation.inspect", {}],
    ["runtime.command", "simulation.command", { kind: "step-forward" }],
    ["temporal.import", "trace.import", { source: "temporal" }],
  ];

  for (const [legacy, expected, params] of aliases) {
    const parsed = parseAgentMessage({
      protocol: PETRUS_AGENT_PROTOCOL,
      version: PETRUS_AGENT_VERSION,
      kind: "request",
      requestId: `req-${legacy}`,
      action: legacy,
      params,
    });
    assert.equal(parsed.kind, "request");
    assert.equal(parsed.action, expected, `${legacy} should normalize to ${expected}`);
  }
});

test("parseAgentMessage normalizes all legacy event aliases", () => {
  const aliases: [string, string, Record<string, unknown>][] = [
    ["bridge.connected", "agent.ready", { sessionId: "s1", mode: "edit", capabilities: [] }],
    ["document.updated", "document.changed", { revision: "rev-1", mode: "edit", reason: "load" }],
    ["runtime.updated", "simulation.changed", { revision: "rev-1", mode: "edit", currentStateIndex: 0 }],
  ];

  for (const [legacy, expected, payload] of aliases) {
    const parsed = parseAgentMessage({
      protocol: PETRUS_AGENT_PROTOCOL,
      version: PETRUS_AGENT_VERSION,
      kind: "event",
      event: legacy,
      payload,
    });
    assert.equal(parsed.kind, "event");
    assert.equal(parsed.event, expected, `${legacy} should normalize to ${expected}`);
  }
});

test("handshake requests with skewed versions are accepted for negotiation", () => {
  const futureHandshake = {
    protocol: PETRUS_AGENT_PROTOCOL,
    version: 99,
    kind: "request",
    requestId: "req-future",
    action: "agent.handshake",
    params: { clientRole: "sidecar", supportedVersions: [1, 99] },
  };

  const parsed = parseAgentMessage(futureHandshake);
  assert.equal(parsed.kind, "request");
  assert.equal(parsed.version, 99);
  assert.equal(parsed.action, "agent.handshake");
});

test("handshake responses with skewed versions are accepted for negotiation", () => {
  const futureResponse = {
    protocol: PETRUS_AGENT_PROTOCOL,
    version: 99,
    kind: "response",
    requestId: "req-future",
    action: "agent.handshake",
    ok: true,
    result: { sessionId: "s1", mode: "edit", capabilities: [] },
  };

  const parsed = parseAgentMessage(futureResponse);
  assert.equal(parsed.kind, "response");
  assert.equal(parsed.version, 99);
  assert.equal(parsed.action, "agent.handshake");
});

test("non-handshake requests with unsupported versions are rejected", () => {
  assert.throws(
    () => parseAgentMessage({ protocol: PETRUS_AGENT_PROTOCOL, version: 99, kind: "request", requestId: "req", action: "document.inspect", params: {} }),
    /Unsupported agent version/,
  );
});

test("parseAgentMessage rejects invalid discriminants and malformed payloads", () => {

  assert.throws(
    () => parseAgentMessage({ protocol: PETRUS_AGENT_PROTOCOL, version: PETRUS_AGENT_VERSION, kind: "request", requestId: "req", action: "mutation.preview", params: { operations: [{ kind: "explode-net" }] } }),
    /Unknown mutation operation kind/,
  );

  assert.throws(
    () => parseAgentMessage({ protocol: PETRUS_AGENT_PROTOCOL, version: PETRUS_AGENT_VERSION, kind: "request", requestId: "req", action: "subscription.open", params: { channel: "telepathy" } }),
    /Unsupported subscription channel/,
  );

  assert.throws(
    () => parseAgentMessage({ protocol: PETRUS_AGENT_PROTOCOL, version: PETRUS_AGENT_VERSION, kind: "response", requestId: "req", action: "document.inspect", ok: true }),
    /must include a result payload/,
  );
});

test("parseAgentMessage rejects malformed success response results", () => {
  // mutation.apply result missing required 'revision'
  assert.throws(
    () => parseAgentMessage({
      protocol: PETRUS_AGENT_PROTOCOL,
      version: PETRUS_AGENT_VERSION,
      kind: "response",
      requestId: "req",
      action: "mutation.apply",
      ok: true,
      result: { previewId: "p1" },
    }),
    /revision/i,
  );

  // agent.handshake result missing required 'sessionId'
  assert.throws(
    () => parseAgentMessage({
      protocol: PETRUS_AGENT_PROTOCOL,
      version: PETRUS_AGENT_VERSION,
      kind: "response",
      requestId: "req",
      action: "agent.handshake",
      ok: true,
      result: { mode: "edit", capabilities: [] },
    }),
    /sessionId/i,
  );
});

test("parseAgentMessage rejects malformed event payloads", () => {
  // document.changed missing required 'revision'
  assert.throws(
    () => parseAgentMessage({
      protocol: PETRUS_AGENT_PROTOCOL,
      version: PETRUS_AGENT_VERSION,
      kind: "event",
      event: "document.changed",
      payload: { mode: "edit", reason: "load" },
    }),
    /revision/i,
  );

  // simulation.changed missing required 'mode'
  assert.throws(
    () => parseAgentMessage({
      protocol: PETRUS_AGENT_PROTOCOL,
      version: PETRUS_AGENT_VERSION,
      kind: "event",
      event: "simulation.changed",
      payload: { revision: "rev-1", currentStateIndex: 0 },
    }),
    /mode/i,
  );
});

test("parseAgentMessage rejects response results missing additional required fields", () => {
  // mutation.preview result missing 'warnings' array
  assert.throws(
    () => parseAgentMessage({
      protocol: PETRUS_AGENT_PROTOCOL,
      version: PETRUS_AGENT_VERSION,
      kind: "response",
      requestId: "req",
      action: "mutation.preview",
      ok: true,
      result: { previewId: "p1", summary: "ok", baseRevision: "rev-1", mode: "edit", operations: [] },
    }),
    /warnings/i,
  );

  // simulation.inspect result missing 'state'
  assert.throws(
    () => parseAgentMessage({
      protocol: PETRUS_AGENT_PROTOCOL,
      version: PETRUS_AGENT_VERSION,
      kind: "response",
      requestId: "req",
      action: "simulation.inspect",
      ok: true,
      result: { revision: "rev-1", mode: "edit" },
    }),
    /state/i,
  );

  // trace.import result missing 'mode'
  assert.throws(
    () => parseAgentMessage({
      protocol: PETRUS_AGENT_PROTOCOL,
      version: PETRUS_AGENT_VERSION,
      kind: "response",
      requestId: "req",
      action: "trace.import",
      ok: true,
      result: { source: "temporal", revision: "rev-1", importedStates: 5 },
    }),
    /mode/i,
  );
});

test("parseAgentMessage rejects Infinity in numeric fields", () => {
  assert.throws(
    () => parseAgentMessage({
      protocol: PETRUS_AGENT_PROTOCOL,
      version: PETRUS_AGENT_VERSION,
      kind: "request",
      requestId: "req",
      action: "mutation.preview",
      params: {
        operations: [{ kind: "add-place", nodeId: "p1", position: { x: Infinity, y: 0 } }],
      },
    }),
    /must be a finite number|must be numeric/i,
  );
});

test("parseAgentMessage rejects unknown error codes", () => {
  assert.throws(
    () => parseAgentMessage({
      protocol: PETRUS_AGENT_PROTOCOL,
      version: PETRUS_AGENT_VERSION,
      kind: "response",
      requestId: "req",
      action: "document.inspect",
      ok: false,
      error: { code: "teapot", message: "I am a teapot" },
    }),
    /Unknown agent error code/i,
  );
});

test("selectedEdgeToRef strips UI-only click coordinates while preserving edge identity", () => {
  const edgeRef = selectedEdgeToRef({
    source: "p1" as NodeId,
    target: "t1" as NodeId,
    kind: "read",
    weight: 2,
    clickX: 100,
    clickY: 200,
    selectedWaypointIndex: 1,
  });

  assert.deepEqual(edgeRef, {
    source: "p1",
    target: "t1",
    kind: "read",
    weight: 2,
    selectedWaypointIndex: 1,
  });
  assert.equal(selectedEdgeToRef(null), null);
});

test("events keep named payloads for subscriptions and live updates", () => {
  const event = createEvent({
    event: "simulation.changed",
    payload: {
      revision: "rev-2",
      mode: "live",
      currentStateIndex: 4,
    },
  });

  const parsed = parseAgentMessage(JSON.parse(serializeAgentMessage(event)));
  assert.equal(parsed.kind, "event");
  assert.equal(parsed.event, "simulation.changed");
  assert.deepEqual(parsed.payload, {
    revision: "rev-2",
    mode: "live",
    currentStateIndex: 4,
  });
});
