/**
 * Tests for undo/redo bridge actions via AgentHost.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { AgentHost, type AgentStoreSnapshot } from "../src/agent/host";
import { parseAgentMessage, serializeAgentMessage } from "../src/agent/protocol";
import type { NodeId } from "../src/types";

function createMockStore() {
  const calls: string[] = [];
  const store: AgentStoreSnapshot = {
    mode: "edit",
    netSchema: { name: "test", places: {}, transitions: {}, arcs: [], subnets: {} },
    viewState: { layout: {} as Record<NodeId, [number, number]> },
    state: null,
    selectedNodeIds: [],
    selectedEdge: null,
    focusedSubnet: "",
    refViewStates: {},
    terminalPlace: null,
    isTerminal: false,
  };
  return {
    store,
    calls,
    getStore: () => store,
    schemaUndo: () => { calls.push("undo"); },
    schemaRedo: () => { calls.push("redo"); },
  };
}

function sendAndReceive(host: AgentHost, action: string) {
  const raw = {
    protocol: "petrus-agent",
    version: 1,
    kind: "request",
    requestId: `req-${Date.now()}`,
    action,
    params: {},
  };
  const msg = parseAgentMessage(raw);
  if (msg.kind !== "request") throw new Error("expected request");
  const result = host.handleMessage(msg);
  // schema.undo/redo always return synchronously
  if (result instanceof Promise) throw new Error("expected sync response");
  return result;
}

describe("undo/redo bridge actions", () => {
  it("schema.undo calls store undo and returns success", () => {
    const mock = createMockStore();
    const host = new AgentHost({
      getStore: mock.getStore,
      executeUndo: mock.schemaUndo,
      executeRedo: mock.schemaRedo,
    });
    host.connect();

    const resp = sendAndReceive(host, "schema.undo");
    const obj = JSON.parse(serializeAgentMessage(resp));
    assert.equal(obj.ok, true);
    assert.ok(mock.calls.includes("undo"));
  });

  it("schema.redo calls store redo and returns success", () => {
    const mock = createMockStore();
    const host = new AgentHost({
      getStore: mock.getStore,
      executeUndo: mock.schemaUndo,
      executeRedo: mock.schemaRedo,
    });
    host.connect();

    const resp = sendAndReceive(host, "schema.redo");
    const obj = JSON.parse(serializeAgentMessage(resp));
    assert.equal(obj.ok, true);
    assert.ok(mock.calls.includes("redo"));
  });
});
