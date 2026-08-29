/**
 * Tests for the Petrus MCP server.
 *
 * Starts a mock bridge relay, then spawns the MCP server process,
 * sends MCP tool calls via stdin/stdout, and verifies responses.
 */

import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { spawn } from "node:child_process";

/** Attach the same bridge relay as the Vite plugin */
function attachBridgeRelay(httpServer) {
  const wss = new WebSocketServer({ noServer: true });
  let nextId = 1;
  const clients = new Map();

  function broadcastClientCount() {
    const msg = JSON.stringify({ type: "client_count", count: clients.size });
    for (const [client] of clients) {
      if (client.readyState === 1) client.send(msg);
    }
  }

  wss.on("connection", (ws) => {
    const clientId = String(nextId++);
    clients.set(ws, clientId);
    ws.send(JSON.stringify({ type: "welcome", clientId }));
    broadcastClientCount();

    ws.on("message", (raw) => {
      let msg;
      try { msg = JSON.parse(String(raw)); } catch { return; }
      if (typeof msg !== "object" || msg === null || Array.isArray(msg)) return;
      msg.clientId = clientId;
      const out = JSON.stringify(msg);
      if (msg.targetClientId) {
        for (const [client, id] of clients) {
          if (id === msg.targetClientId && client.readyState === 1) {
            client.send(out);
            break;
          }
        }
        return;
      }
      for (const [client] of clients) {
        if (client !== ws && client.readyState === 1) client.send(out);
      }
    });
    ws.on("error", () => {});
    ws.on("close", () => {
      clients.delete(ws);
      const out = JSON.stringify({ type: "leave", clientId });
      for (const [client] of clients) {
        if (client.readyState === 1) client.send(out);
      }
      broadcastClientCount();
    });
  });

  httpServer.on("upgrade", (req, socket, head) => {
    if (req.url === "/ws/agent") {
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
    }
  });
  return wss;
}

/** Connect as a mock browser AgentHost */
function connectMockBrowser(port) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws/agent`);
    let clientId;
    ws.on("message", (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === "welcome") { clientId = msg.clientId; resolve({ ws, clientId }); return; }
      if (msg.type === "client_count" || msg.type === "leave") return;

      // Handle agent protocol requests with mock responses
      if (msg.protocol === "petrus-agent" && msg.kind === "request") {
        let result;
        if (msg.action === "simulation.inspect") {
          result = {
            mode: "edit", revision: "rev-1", isTerminal: false,
            state: { net: "test", states: [{ fired: null, marking: { p1: 1, p2: 0 }, context: {} }, { fired: "t1", marking: { p1: 0, p2: 1 }, context: {} }], current: 1 },
          };
        } else if (msg.action === "document.export") {
          result = {
            content: '{\n  "fileVersion": "2",\n  "net": "test-net",\n  "arcs": [],\n  "places": {},\n  "transitions": {}\n}\n',
            suggestedName: "test-net.json",
          };
        } else {
          result = { snapshot: { mode: "edit", revision: "rev-1", netSchema: { name: "test-net" }, selection: { nodeIds: [], edge: null, focusedSubnet: "" } } };
        }
        ws.send(JSON.stringify({
          protocol: "petrus-agent", version: 1, kind: "response",
          requestId: msg.requestId, action: msg.action, ok: true,
          result, targetClientId: msg.clientId,
        }));
      }
    });
  });
}

/** Send an MCP JSON-RPC request and read the response */
function mcpCall(proc, method, params, id) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`MCP call ${method} timed out`)), 10000);
    let buffer = "";
    const handler = (chunk) => {
      buffer += chunk.toString();
      // MCP uses newline-delimited JSON
      const lines = buffer.split("\n");
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.id === id) {
            clearTimeout(timer);
            proc.stdout.removeListener("data", handler);
            resolve(msg);
            return;
          }
        } catch { /* partial line */ }
      }
      buffer = lines[lines.length - 1]; // keep incomplete line
    };
    proc.stdout.on("data", handler);
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}

test("MCP server initializes and handles tool calls", async () => {
  const httpServer = http.createServer();
  attachBridgeRelay(httpServer);
  await new Promise((r) => httpServer.listen(0, "localhost", r));
  const port = httpServer.address().port;

  const proc = spawn(process.execPath, ["server/mcp.mjs"], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, PETRUS_AGENT_URL: `ws://localhost:${port}/ws/agent` },
  });

  try {
    const initResp = await mcpCall(proc, "initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "test", version: "1.0" },
    }, 1);
    assert.equal(initResp.result.protocolVersion, "2024-11-05");
    assert.ok(initResp.result.capabilities.tools, "should advertise tools capability");
  } finally {
    proc.kill();
    await new Promise((r) => httpServer.close(r));
  }
});

test("MCP scenario_save + scenario_compare works locally", async () => {
  const httpServer = http.createServer();
  attachBridgeRelay(httpServer);
  await new Promise((r) => httpServer.listen(0, "localhost", r));
  const port = httpServer.address().port;

  // Mock browser that responds to simulation.inspect
  const browser = await connectMockBrowser(port);

  const proc = spawn(process.execPath, ["server/mcp.mjs"], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, PETRUS_AGENT_URL: `ws://localhost:${port}/ws/agent` },
  });

  try {
    await mcpCall(proc, "initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "test", version: "1.0" },
    }, 1);
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
    await new Promise((r) => setTimeout(r, 500));

    // Save a scenario
    const saveResp = await mcpCall(proc, "tools/call", {
      name: "petrus_scenario_save",
      arguments: { name: "checkpoint-1" },
    }, 10);
    assert.ok(saveResp.result);
    const saveText = saveResp.result.content[0].text;
    assert.ok(saveText.includes("checkpoint-1"), `save response: ${saveText}`);

    // Save another
    await mcpCall(proc, "tools/call", {
      name: "petrus_scenario_save",
      arguments: { name: "checkpoint-2" },
    }, 11);

    // Compare
    const cmpResp = await mcpCall(proc, "tools/call", {
      name: "petrus_scenario_compare",
      arguments: { scenarioA: "checkpoint-1", scenarioB: "checkpoint-2" },
    }, 12);
    assert.ok(cmpResp.result);
    // Both snapshots came from the same mock, so diff should show no changes
    const cmpText = cmpResp.result.content[0].text;
    assert.ok(cmpText, "compare should return text");
  } finally {
    proc.kill();
    browser.ws.close();
    await new Promise((r) => httpServer.close(r));
  }
});

test("MCP trace_scenarios generates initial and final scenarios", async () => {
  const httpServer = http.createServer();
  attachBridgeRelay(httpServer);
  await new Promise((r) => httpServer.listen(0, "localhost", r));
  const port = httpServer.address().port;
  const browser = await connectMockBrowser(port);

  const proc = spawn(process.execPath, ["server/mcp.mjs"], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, PETRUS_AGENT_URL: `ws://localhost:${port}/ws/agent` },
  });

  try {
    await mcpCall(proc, "initialize", {
      protocolVersion: "2024-11-05", capabilities: {},
      clientInfo: { name: "test", version: "1.0" },
    }, 1);
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
    await new Promise((r) => setTimeout(r, 500));

    const resp = await mcpCall(proc, "tools/call", {
      name: "petrus_trace_scenarios",
      arguments: { prefix: "dbg" },
    }, 20);
    const text = resp.result.content[0].text;
    assert.ok(text.includes("dbg-initial"), `should include initial: ${text}`);
    assert.ok(text.includes("dbg-final"), `should include final: ${text}`);
  } finally {
    proc.kill();
    browser.ws.close();
    await new Promise((r) => httpServer.close(r));
  }
});

test("MCP server calls document.inspect through bridge", async () => {
  const httpServer = http.createServer();
  attachBridgeRelay(httpServer);
  await new Promise((r) => httpServer.listen(0, "localhost", r));
  const port = httpServer.address().port;

  // Connect mock browser
  const browser = await connectMockBrowser(port);

  const proc = spawn(process.execPath, ["server/mcp.mjs"], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, PETRUS_AGENT_URL: `ws://localhost:${port}/ws/agent` },
  });

  try {
    // Initialize
    await mcpCall(proc, "initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "test", version: "1.0" },
    }, 1);
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");

    // Wait for MCP server to connect to bridge
    await new Promise((r) => setTimeout(r, 500));

    // Call tool
    const callResp = await mcpCall(proc, "tools/call", {
      name: "petrus_inspect_document",
      arguments: { includeSchema: true },
    }, 3);

    assert.ok(callResp.result, "should have result");
    const content = callResp.result.content[0].text;
    const parsed = JSON.parse(content);
    assert.equal(parsed.snapshot.mode, "edit");
    assert.equal(parsed.snapshot.netSchema.name, "test-net");
  } finally {
    proc.kill();
    browser.ws.close();
    await new Promise((r) => httpServer.close(r));
  }
});

test("MCP petrus_export_json returns JSON and can write it to disk", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const os = await import("node:os");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "petrus-mcp-export-test-"));
  const filePath = path.join(dir, "exported.json");

  const httpServer = http.createServer();
  attachBridgeRelay(httpServer);
  await new Promise((r) => httpServer.listen(0, "localhost", r));
  const port = httpServer.address().port;
  const browser = await connectMockBrowser(port);
  const proc = spawn(process.execPath, ["server/mcp.mjs"], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, PETRUS_AGENT_URL: `ws://localhost:${port}/ws/agent` },
  });

  try {
    await mcpCall(proc, "initialize", {
      protocolVersion: "2024-11-05", capabilities: {},
      clientInfo: { name: "test", version: "1.0" },
    }, 1);
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
    await new Promise((r) => setTimeout(r, 500));

    const contentResp = await mcpCall(proc, "tools/call", {
      name: "petrus_export_json",
      arguments: {},
    }, 25);
    assert.equal(JSON.parse(contentResp.result.content[0].text).net, "test-net");

    const fileResp = await mcpCall(proc, "tools/call", {
      name: "petrus_export_json",
      arguments: { path: filePath },
    }, 26);
    assert.ok(!fileResp.result.isError, fileResp.result.content[0].text);
    assert.equal(JSON.parse(fs.readFileSync(filePath, "utf-8")).net, "test-net");

    fs.writeFileSync(filePath, "keep existing content");
    const existingFileResp = await mcpCall(proc, "tools/call", {
      name: "petrus_export_json",
      arguments: { path: filePath },
    }, 27);
    assert.ok(existingFileResp.result.isError, "should refuse to overwrite by default");
    assert.equal(fs.readFileSync(filePath, "utf-8"), "keep existing content");

    const overwriteResp = await mcpCall(proc, "tools/call", {
      name: "petrus_export_json",
      arguments: { path: filePath, overwrite: true },
    }, 28);
    assert.ok(!overwriteResp.result.isError, overwriteResp.result.content[0].text);
    assert.equal(JSON.parse(fs.readFileSync(filePath, "utf-8")).net, "test-net");
  } finally {
    proc.kill();
    browser.ws.close();
    await new Promise((r) => httpServer.close(r));
    fs.rmSync(dir, { recursive: true });
  }
});

test("MCP petrus_open_file reads a file and sends document.open", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const os = await import("node:os");

  // Create a temp net file
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "petrus-mcp-test-"));
  const filePath = path.join(dir, "mcp-test-net.json");
  fs.writeFileSync(filePath, JSON.stringify({
    fileVersion: "2",
    net: "mcp-opened-net",
    arcs: [{ source: "p1", target: "t1" }],
    places: { p1: { initial: 1 } },
    transitions: { t1: {} },
    viewState: { layout: { p1: [0, 0], t1: [100, 0] } },
  }));

  const httpServer = http.createServer();
  attachBridgeRelay(httpServer);
  await new Promise((r) => httpServer.listen(0, "localhost", r));
  const port = httpServer.address().port;

  // Connect mock browser that handles document.open
  const browser = await connectMockBrowser(port);
  let receivedOpenAction = null;
  let receivedContent = null;
  const origHandler = browser.ws.listeners("message").pop();
  browser.ws.removeListener("message", origHandler);
  browser.ws.on("message", (raw) => {
    const msg = JSON.parse(String(raw));
    if (msg.type === "client_count" || msg.type === "leave") return;
    if (msg.protocol === "petrus-agent" && msg.kind === "request") {
      if (msg.action === "document.open") {
        receivedOpenAction = msg.action;
        receivedContent = msg.params?.content;
        browser.ws.send(JSON.stringify({
          protocol: "petrus-agent", version: 1, kind: "response",
          requestId: msg.requestId, action: msg.action, ok: true,
          result: { netName: "mcp-opened-net" },
          targetClientId: msg.clientId,
        }));
        return;
      }
      // Fall through to default handler for other actions
      origHandler(raw);
    }
  });

  const proc = spawn(process.execPath, ["server/mcp.mjs"], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, PETRUS_AGENT_URL: `ws://localhost:${port}/ws/agent` },
  });

  try {
    await mcpCall(proc, "initialize", {
      protocolVersion: "2024-11-05", capabilities: {},
      clientInfo: { name: "test", version: "1.0" },
    }, 1);
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
    await new Promise((r) => setTimeout(r, 500));

    const resp = await mcpCall(proc, "tools/call", {
      name: "petrus_open_file",
      arguments: { path: filePath },
    }, 30);

    assert.ok(resp.result, "should have result");
    assert.ok(!resp.result.isError, `should not be error: ${resp.result.content?.[0]?.text}`);
    assert.equal(receivedOpenAction, "document.open");
    assert.ok(receivedContent, "should have sent file content");
    const parsed = JSON.parse(receivedContent);
    assert.equal(parsed.net, "mcp-opened-net");
  } finally {
    proc.kill();
    browser.ws.close();
    await new Promise((r) => httpServer.close(r));
    fs.rmSync(dir, { recursive: true });
  }
});

test("MCP petrus_open_file returns error for nonexistent file", async () => {
  const httpServer = http.createServer();
  attachBridgeRelay(httpServer);
  await new Promise((r) => httpServer.listen(0, "localhost", r));
  const port = httpServer.address().port;
  const browser = await connectMockBrowser(port);

  const proc = spawn(process.execPath, ["server/mcp.mjs"], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, PETRUS_AGENT_URL: `ws://localhost:${port}/ws/agent` },
  });

  try {
    await mcpCall(proc, "initialize", {
      protocolVersion: "2024-11-05", capabilities: {},
      clientInfo: { name: "test", version: "1.0" },
    }, 1);
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
    await new Promise((r) => setTimeout(r, 500));

    const resp = await mcpCall(proc, "tools/call", {
      name: "petrus_open_file",
      arguments: { path: "/nonexistent/file.json" },
    }, 31);

    assert.ok(resp.result.isError, "should be error");
  } finally {
    proc.kill();
    browser.ws.close();
    await new Promise((r) => httpServer.close(r));
  }
});


test("MCP shows a UI initialization hint when no browser session is connected", async () => {
  const httpServer = http.createServer();
  attachBridgeRelay(httpServer);
  await new Promise((r) => httpServer.listen(0, "localhost", r));
  const port = httpServer.address().port;

  const proc = spawn(process.execPath, ["server/mcp.mjs"], {
    stdio: ["pipe", "pipe", "pipe"],
    env: {
      ...process.env,
      PETRUS_AGENT_URL: `ws://localhost:${port}/ws/agent`,
      PETRUS_MCP_REQUEST_TIMEOUT_MS: "200",
    },
  });

  try {
    await mcpCall(proc, "initialize", {
      protocolVersion: "2024-11-05", capabilities: {},
      clientInfo: { name: "test", version: "1.0" },
    }, 1);
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
    await new Promise((r) => setTimeout(r, 500));

    const resp = await mcpCall(proc, "tools/call", {
      name: "petrus_inspect_document",
      arguments: {},
    }, 32);

    assert.ok(resp.result.isError, "should be error");
    assert.match(resp.result.content[0].text, /Petrus UI is likely not initialized/i);
    assert.match(resp.result.content[0].text, /http:\/\/localhost:5173\//i);
  } finally {
    proc.kill();
    await new Promise((r) => httpServer.close(r));
  }
});
