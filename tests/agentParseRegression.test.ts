/**
 * Regression test: parseAgentMessage must accept already-parsed objects.
 *
 * AgentProvider receives messages from the relay server which stamps
 * extra fields (clientId). The message is already JSON.parsed before
 * being passed to parseAgentMessage. Passing a string would throw.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseAgentMessage, PETRUS_AGENT_VERSION } from "../src/agent/protocol";

describe("parseAgentMessage accepts parsed objects with extra relay fields", () => {
  it("parses a request object with extra clientId field", () => {
    const msg = parseAgentMessage({
      protocol: "petrus-agent",
      version: PETRUS_AGENT_VERSION,
      kind: "request",
      requestId: "r1",
      action: "document.inspect",
      params: { includeSchema: true },
      clientId: "3", // stamped by relay server
    });
    assert.equal(msg.kind, "request");
    assert.equal(msg.action, "document.inspect");
  });

  it("throws on string input", () => {
    assert.throws(
      () => parseAgentMessage('{"protocol":"petrus-agent","version":1,"kind":"request"}'),
      /must be an object/,
    );
  });
});
