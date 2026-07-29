/**
 * End-to-end smoke test: AgentHost ↔ sidecar transport round-trip.
 *
 * Wires both sides through an in-memory transport (no WebSocket).
 * Proves protocol handshake and event flow work across the boundary.
 */

import test from "node:test";
import assert from "node:assert/strict";
import type { NodeId } from "../src/types";
import {
  PETRUS_AGENT_VERSION,
  type PetrusAgentRequest,
  type PetrusAgentResponse,
  type PetrusAgentEvent,
  type PetrusAgentMessage,
  createRequest,
  parseAgentMessage,
  serializeAgentMessage,
} from "../src/agent/protocol";
import { AgentHost, type AgentStoreSnapshot } from "../src/agent/host";

function createMinimalStore(): AgentStoreSnapshot {
  return {
    mode: "edit",
    netSchema: null,
    viewState: { layout: {} as Record<NodeId, [number, number]> },
    state: null,
    selectedNodeIds: [],
    selectedEdge: null,
    focusedSubnet: "",
    refViewStates: {},
    terminalPlace: null,
    isTerminal: false,
  };
}

/**
 * In-memory transport bridge: sidecar sends → host handles → response back.
 */
function createInMemoryBridge(host: AgentHost) {
  const received: PetrusAgentMessage[] = [];

  function deliver(message: PetrusAgentMessage) {
    received.push(message);
  }

  return {
    received,

    connect() {
      const events = host.connect();
      for (const event of events) {
        deliver(event);
      }
    },

    disconnect() {
      host.disconnect();
    },

    sendRequest(request: PetrusAgentRequest): PetrusAgentResponse {
      const result = host.handleMessage(request);
      if (result instanceof Promise) throw new Error("Expected sync response");
      deliver(result);
      return result;
    },
  };
}

test("e2e: connect emits agent.ready, handshake returns matching session", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const bridge = createInMemoryBridge(host);

  bridge.connect();

  // agent.ready event should have been delivered
  const readyEvent = bridge.received.find(
    (m): m is Extract<PetrusAgentEvent, { event: "agent.ready" }> =>
      m.kind === "event" && m.event === "agent.ready",
  );
  assert.ok(readyEvent, "agent.ready event should be received");
  assert.ok(readyEvent.payload.sessionId);
  assert.equal(readyEvent.payload.mode, "edit");

  // Handshake should return the same sessionId
  const response = bridge.sendRequest(
    createRequest({
      requestId: "req-hs",
      action: "agent.handshake" as const,
      params: { clientRole: "sidecar" as const, supportedVersions: [PETRUS_AGENT_VERSION] },
    }),
  );
  assert.equal(response.ok, true);
  if (response.ok) {
    const result = response.result as { sessionId: string; capabilities: string[] };
    assert.equal(result.sessionId, readyEvent.payload.sessionId);
    assert.ok(Array.isArray(result.capabilities));
    assert.ok(result.capabilities.length > 0);
  }

  bridge.disconnect();
  assert.equal(host.connected, false);
});

test("e2e: unconfigured executors return structured forbidden errors", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const bridge = createInMemoryBridge(host);

  bridge.connect();

  const response = bridge.sendRequest(
    createRequest({
      requestId: "req-trace",
      action: "trace.import" as const,
      params: { source: "temporal" as const, workflowId: "wf-1" },
    }),
  );

  assert.equal(response.ok, false);
  if (!response.ok) {
    assert.equal(response.error.code, "forbidden");
    assert.ok(response.error.message.includes("not configured"));
  }

  bridge.disconnect();
});

test("e2e: document.inspect returns a valid snapshot", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const bridge = createInMemoryBridge(host);

  bridge.connect();

  const response = bridge.sendRequest(
    createRequest({
      requestId: "req-inspect",
      action: "document.inspect" as const,
      params: { includeSchema: true },
    }),
  );

  assert.equal(response.ok, true);
  assert.equal(response.action, "document.inspect");

  bridge.disconnect();
});

test("e2e: round-trip messages survive JSON serialization boundary", () => {
  const host = new AgentHost({ getStore: createMinimalStore });
  const bridge = createInMemoryBridge(host);

  bridge.connect();

  // Serialize → parse → handle → serialize → parse
  const request = createRequest({
    requestId: "req-json",
    action: "agent.handshake" as const,
    params: { clientRole: "browser" as const, supportedVersions: [PETRUS_AGENT_VERSION] },
  });

  const wireRequest = JSON.parse(serializeAgentMessage(request));
  const parsedRequest = parseAgentMessage(wireRequest) as PetrusAgentRequest;
  const result = host.handleMessage(parsedRequest);
  if (result instanceof Promise) throw new Error("Expected sync response");
  const wireResponse = JSON.parse(serializeAgentMessage(result));
  const parsedResponse = parseAgentMessage(wireResponse);

  assert.equal(parsedResponse.kind, "response");
  assert.equal(parsedResponse.action, "agent.handshake");
  assert.equal(parsedResponse.ok, true);

  bridge.disconnect();
});
