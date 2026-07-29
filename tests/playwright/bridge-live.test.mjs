/**
 * Playwright integration tests — live bridge round-trips through real browser.
 *
 * Starts vite dev server (which includes the bridge relay plugin),
 * launches headless Chromium, connects a WS client as the "MCP server",
 * and verifies end-to-end flows through the actual React rendering.
 *
 * Run: npm run test:playwright
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { WebSocket } from "ws";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const REQUEST_TIMEOUT_MS = 10000;

let viteProc;
let vitePort;
let browser;
let page;
let ws;
let nextReqId = 1;
const pendingRequests = new Map();

/** Start vite dev server and wait for it to print its port */
function startVite() {
  return new Promise((resolve, reject) => {
    const port = 15000 + Math.floor(Math.random() * 10000);
    const proc = spawn(process.execPath, ["./node_modules/.bin/vite", "--port", String(port)], {
      cwd: ROOT,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let output = "";
    const timer = setTimeout(() => reject(new Error("Vite start timeout: " + output)), 15000);
    proc.stdout.on("data", (chunk) => {
      output += chunk.toString();
      const match = output.match(/http:\/\/localhost:(\d+)/);
      if (match) { clearTimeout(timer); resolve({ proc, port: Number(match[1]) }); }
    });
    proc.stderr.on("data", (chunk) => { output += chunk.toString(); });
    proc.on("exit", (code) => { clearTimeout(timer); reject(new Error(`Vite exited ${code}`)); });
  });
}

/** Connect WS to bridge relay and wait for welcome */
function connectBridge(port) {
  return new Promise((resolve) => {
    const socket = new WebSocket(`ws://localhost:${port}/ws/agent`);
    socket.on("message", (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === "welcome") { resolve(socket); return; }
      if (msg.type === "client_count" || msg.type === "leave") return;
      // Handle agent responses
      if (msg.protocol === "petrus-agent" && msg.kind === "response") {
        const pending = pendingRequests.get(msg.requestId);
        if (pending) {
          pendingRequests.delete(msg.requestId);
          clearTimeout(pending.timer);
          if (msg.ok) pending.resolve(msg.result);
          else pending.reject(new Error(msg.error?.message || "Agent error"));
        }
      }
    });
  });
}

function sendRequest(action, params = {}) {
  const requestId = `test-${nextReqId++}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingRequests.delete(requestId);
      reject(new Error(`${action} timed out`));
    }, REQUEST_TIMEOUT_MS);
    pendingRequests.set(requestId, { resolve, reject, timer });
    ws.send(JSON.stringify({
      protocol: "petrus-agent", version: 1, kind: "request", requestId, action, params,
    }));
  });
}

describe("live bridge integration", { timeout: 30000 }, () => {
  before(async () => {
    // Start vite dev server (includes bridge relay plugin)
    const vite = await startVite();
    viteProc = vite.proc;
    vitePort = vite.port;

    // Launch browser and navigate
    browser = await chromium.launch({ headless: true });
    page = await browser.newPage();
    await page.goto(`http://localhost:${vitePort}`, { waitUntil: "networkidle", timeout: 15000 });

    // Wait for AgentProvider to connect
    await page.waitForFunction(() => {
      const badge = document.querySelector(".pi-status-badge");
      return badge && badge.getAttribute("title")?.includes("connected");
    }, { timeout: 8000 }).catch(() => {});

    // Connect our test WS as the "MCP server"
    ws = await connectBridge(vitePort);
  });

  after(async () => {
    if (ws) ws.close();
    if (page) await page.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    if (viteProc) viteProc.kill("SIGTERM");
  });

  it("document.inspect returns the live net schema", async () => {
    const result = await sendRequest("document.inspect", { includeSchema: true });
    assert.ok(result.snapshot);
    assert.equal(result.snapshot.mode, "edit");
    assert.ok(result.snapshot.netSchema);
  });

  it("selection.inspect returns current selection", async () => {
    const result = await sendRequest("selection.inspect");
    assert.ok(result.selection);
    assert.ok(Array.isArray(result.selection.nodeIds));
  });

  it("simulation.inspect returns live state", async () => {
    const result = await sendRequest("simulation.inspect");
    assert.equal(result.mode, "edit");
    assert.equal(typeof result.isTerminal, "boolean");
  });

  it("mutation preview + apply adds and removes a place", async () => {
    const prev = await sendRequest("mutation.preview", {
      operations: [{ kind: "add-place", nodeId: "pw_test", position: { x: 500, y: 100 } }],
    });
    assert.ok(prev.previewId);

    await sendRequest("mutation.apply", { previewId: prev.previewId });

    const doc = await sendRequest("document.inspect", { includeSchema: true });
    assert.ok(doc.snapshot.netSchema.places?.pw_test !== undefined);

    // Clean up
    const del = await sendRequest("mutation.preview", {
      operations: [{ kind: "delete-selection", nodeIds: ["pw_test"] }],
    });
    await sendRequest("mutation.apply", { previewId: del.previewId });
  });
});
