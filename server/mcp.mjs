#!/usr/bin/env node

/**
 * Petrus MCP Server — exposes Petrus tools via the Model Context Protocol.
 *
 * Connects to the Vite bridge relay WebSocket and forwards tool calls
 * as agent protocol requests. Runs as a stdio MCP server.
 *
 * Usage: node server/mcp.mjs
 * Env:   PETRUS_AGENT_URL (default: ws://127.0.0.1:5173/ws/agent)
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { WebSocket } from "ws";

// ── Timing instrumentation ────────────────────────────────────────
const PERF_LOG = process.env.PETRUS_PERF !== '0'; // enabled by default
function perfLog(label, data) {
  if (!PERF_LOG) return;
  const ts = new Date().toISOString();
  process.stderr.write(`[petrus-perf] ${ts} ${label} ${JSON.stringify(data)}\n`);
}

const DEFAULT_AGENT_URLS = [
  "ws://localhost:5173/ws/agent",
  "ws://127.0.0.1:5173/ws/agent",
];
const AGENT_URLS = process.env.PETRUS_AGENT_URL ? [process.env.PETRUS_AGENT_URL] : DEFAULT_AGENT_URLS;
const REQUEST_TIMEOUT_MS = Number(process.env.PETRUS_MCP_REQUEST_TIMEOUT_MS || 5000);
const BRIDGE_WAIT_MS = Number(process.env.PETRUS_MCP_BRIDGE_WAIT_MS || 3000);
const RETRY_INTERVAL_MS = 500;
const DEFAULT_UI_URL = "http://localhost:5173/";
const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "..");

// ── Bridge connection ─────────────────────────────────────────────

let ws = null;
let clientId = null;
let nextRequestId = 1;
let spawnedDevServer = false;
const pendingRequests = new Map();

function uiInitHint() {
  return `Petrus UI is likely not initialized. Start the dev server and open ${DEFAULT_UI_URL} in a browser window.`;
}

function bridgeUnavailableMessage() {
  return `Agent not connected. Petrus bridge unavailable at ${AGENT_URLS.join(", ")}. ${uiInitHint()}`;
}

function timedOutMessage(action) {
  return `Agent request ${action} timed out. ${uiInitHint()}`;
}

function connectBridgeAt(url) {
  return new Promise((resolve) => {
    let settled = false;
    const connectStart = performance.now();
    const socket = new WebSocket(url);

    const finish = (connected) => {
      if (settled) return;
      settled = true;
      perfLog('ws-connect', { url, connected, ms: +(performance.now() - connectStart).toFixed(1) });
      if (!connected) {
        try { socket.close(); } catch { /* ignore */ }
      }
      resolve(connected);
    };

    socket.on("open", () => {});

    socket.on("message", (raw) => {
      let msg;
      try { msg = JSON.parse(String(raw)); } catch { return; }

      if (msg.type === "welcome") {
        ws = socket;
        ws.__petrusUrl = url;
        clientId = msg.clientId;
        finish(true);
        return;
      }
      if (msg.type === "client_count" || msg.type === "leave") return;

      // Handle agent protocol responses
      if (msg.protocol === "petrus-agent" && msg.kind === "response") {
        const pending = pendingRequests.get(msg.requestId);
        if (pending) {
          pendingRequests.delete(msg.requestId);
          clearTimeout(pending.timer);
          const roundtripMs = +(performance.now() - pending.sendTime).toFixed(1);
          perfLog('bridge-response', {
            requestId: msg.requestId,
            action: pending.action,
            ok: msg.ok,
            roundtripMs,
          });
          if (msg.ok) {
            pending.resolve(msg.result);
          } else {
            pending.reject(new Error(msg.error?.message || "Agent error"));
          }
        }
      }
    });

    socket.on("close", () => {
      const wasActive = ws === socket;
      if (wasActive) {
        ws = null;
        clientId = null;
        perfLog('ws-disconnected', { url });
      }
      finish(false);
    });

    socket.on("error", () => {
      finish(false);
    });
  });
}

async function connectBridgeOnce() {
  for (const url of AGENT_URLS) {
    if (await connectBridgeAt(url)) return true;
  }
  return false;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Fast check: is a browser UI connected and responding? */
async function hasBrowserUI() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  try {
    const requestId = `ping-${nextRequestId++}`;
    return await new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingRequests.delete(requestId);
        resolve(false);
      }, 1500);
      pendingRequests.set(requestId, {
        resolve: () => { clearTimeout(timer); resolve(true); },
        reject: () => { clearTimeout(timer); resolve(false); },
        timer,
        sendTime: performance.now(),
        action: "document.inspect",
      });
      ws.send(JSON.stringify({
        protocol: "petrus-agent",
        version: 1,
        kind: "request",
        requestId,
        action: "document.inspect",
        params: {},
      }));
    });
  } catch {
    return false;
  }
}

async function ensureBridge() {
  if (await connectBridgeOnce()) return;

  if (!spawnedDevServer) {
    spawnedDevServer = true;
    const child = spawn("pnpm", ["run", "dev"], {
      cwd: PROJECT_ROOT,
      env: process.env,
      stdio: "ignore",
      detached: true,
    });
    child.unref();
  }

  const deadline = Date.now() + BRIDGE_WAIT_MS;
  while (Date.now() < deadline) {
    await sleep(RETRY_INTERVAL_MS);
    if (await connectBridgeOnce()) return;
  }

  throw new Error(bridgeUnavailableMessage());
}

async function sendBridgeRequest(action, params = {}) {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    perfLog('bridge-reconnecting', { action, reason: 'ws not open' });
    try {
      await ensureBridge();
    } catch {
      return Promise.reject(new Error(bridgeUnavailableMessage()));
    }
  }

  const requestId = `mcp-${nextRequestId++}`;
  const sendTime = performance.now();
  perfLog('bridge-send', { requestId, action });

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingRequests.delete(requestId);
      perfLog('bridge-timeout', { requestId, action, ms: +(performance.now() - sendTime).toFixed(1) });
      reject(new Error(timedOutMessage(action)));
    }, REQUEST_TIMEOUT_MS);

    pendingRequests.set(requestId, { resolve, reject, timer, sendTime, action });

    ws.send(JSON.stringify({
      protocol: "petrus-agent",
      version: 1,
      kind: "request",
      requestId,
      action,
      params,
    }));
  });
}

// ── MCP Server ────────────────────────────────────────────────────

const server = new McpServer({
  name: "petrus",
  version: "1.0.0",
});

// Helper: wrap a bridge action as an MCP tool
function bridgeTool(name, description, schema, action, transformParams) {
  const handler = async (params) => {
    const toolStart = performance.now();
    perfLog('mcp-tool-start', { tool: name, action });
    try {
      const bridgeParams = transformParams ? transformParams(params) : params;
      const result = await sendBridgeRequest(action, bridgeParams);
      const totalMs = +(performance.now() - toolStart).toFixed(1);
      const resultSize = JSON.stringify(result).length;
      perfLog('mcp-tool-done', { tool: name, action, totalMs, resultBytes: resultSize });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    } catch (err) {
      perfLog('mcp-tool-error', { tool: name, action, ms: +(performance.now() - toolStart).toFixed(1), error: err.message });
      return { content: [{ type: "text", text: err.message }], isError: true };
    }
  };
  // MCP tool listing expects a schema-like object; null/omitted schemas can break tools/list.
  server.tool(name, description, schema ?? {}, handler);
}

// ── Status (no bridge needed) ─────────────────────────────────────

server.tool("petrus_status",
  "Check MCP server health: whether the bridge WebSocket is connected and a browser UI is responding. Fast.",
  {},
  async () => {
    const bridgeConnected = ws && ws.readyState === WebSocket.OPEN;
    const browserReady = bridgeConnected ? await hasBrowserUI() : false;
    const result = {
      mcp_server: "running",
      bridge_connected: bridgeConnected,
      browser_ui_ready: browserReady,
      bridge_url: bridgeConnected ? ws.__petrusUrl : null,
      client_id: clientId,
      hint: !bridgeConnected
        ? "Vite dev server not running. Start it with: pnpm dev"
        : !browserReady
        ? "Open http://localhost:5173/ in a browser to connect the Petrus UI."
        : null,
    };
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

// ── Read-only inspection ──────────────────────────────────────────

bridgeTool("petrus_inspect_document",
  "Inspect the live Petrus net schema, view state, simulation state, and selection.",
  { includeSchema: z.boolean().optional(), includeViewState: z.boolean().optional(), includeRuntime: z.boolean().optional(), includeRefViewStates: z.boolean().optional() },
  "document.inspect");

bridgeTool("petrus_inspect_canvas",
  "Get canvas geometry: node positions/sizes, edge routes, viewport zoom/pan.",
  { includeNodes: z.boolean().optional(), includeEdges: z.boolean().optional(), includeViewport: z.boolean().optional() },
  "canvas.inspect");

bridgeTool("petrus_inspect_selection",
  "Get the current selection: selected node IDs, edge, and focused subnet.",
  null, "selection.inspect");

bridgeTool("petrus_inspect_simulation",
  "Get simulation state: marking history, current step, terminal status.",
  null, "simulation.inspect");

// ── Editing ───────────────────────────────────────────────────────

bridgeTool("petrus_preview_mutation",
  "Preview mutation operations. Returns previewId, summary, warnings. Does NOT apply.",
  { operations: z.array(z.object({ kind: z.string() }).passthrough()), reason: z.string().optional() },
  "mutation.preview");

bridgeTool("petrus_apply_mutation",
  "Apply a previously previewed mutation. Requires previewId from preview.",
  { previewId: z.string() },
  "mutation.apply");

bridgeTool("petrus_undo", "Undo the last schema change.", null, "schema.undo");
bridgeTool("petrus_redo", "Redo a previously undone schema change.", null, "schema.redo");

// ── Simulation ────────────────────────────────────────────────────

bridgeTool("petrus_simulation_command",
  "Execute a simulation command: fire a transition, step forward/back, or load a scenario.",
  { kind: z.string(), transitionId: z.string().optional(), marking: z.record(z.string(), z.number()).optional() },
  "simulation.command");

// Scenarios are stored locally in the MCP server process, not in the browser.
const scenarios = new Map();

server.tool("petrus_scenario_save",
  "Save the current simulation marking as a named scenario.",
  { name: z.string() },
  async ({ name }) => {
    const t0 = performance.now();
    perfLog('mcp-tool-start', { tool: 'petrus_scenario_save' });
    try {
      const state = await sendBridgeRequest("simulation.inspect");
      scenarios.set(name, { marking: state.state?.states?.[state.state.current]?.marking ?? {}, savedAt: new Date().toISOString() });
      perfLog('mcp-tool-done', { tool: 'petrus_scenario_save', totalMs: +(performance.now() - t0).toFixed(1) });
      return { content: [{ type: "text", text: `Scenario '${name}' saved.` }] };
    } catch (err) {
      perfLog('mcp-tool-error', { tool: 'petrus_scenario_save', ms: +(performance.now() - t0).toFixed(1), error: err.message });
      return { content: [{ type: "text", text: err.message }], isError: true };
    }
  });

server.tool("petrus_scenario_compare",
  "Compare two saved scenarios by token distributions.",
  { scenarioA: z.string(), scenarioB: z.string() },
  async ({ scenarioA, scenarioB }) => {
    const a = scenarios.get(scenarioA);
    const b = scenarios.get(scenarioB);
    if (!a) return { content: [{ type: "text", text: `Scenario '${scenarioA}' not found.` }], isError: true };
    if (!b) return { content: [{ type: "text", text: `Scenario '${scenarioB}' not found.` }], isError: true };

    const allPlaces = new Set([...Object.keys(a.marking), ...Object.keys(b.marking)]);
    const diff = {};
    for (const place of allPlaces) {
      const va = a.marking[place] ?? 0;
      const vb = b.marking[place] ?? 0;
      if (va !== vb) diff[place] = { from: va, to: vb, delta: vb - va };
    }
    const result = {
      scenarioA, scenarioB,
      changes: diff,
      unchanged: allPlaces.size - Object.keys(diff).length,
    };
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  });

// ── Temporal debugging ────────────────────────────────────────────

bridgeTool("petrus_trace_import",
  "Import a Temporal workflow trace for visual debugging.",
  { workflowId: z.string(), runId: z.string().optional() },
  "trace.import", (params) => ({ source: "temporal", ...params }));

server.tool("petrus_trace_scenarios",
  "Generate replayable scenarios from an imported trace.",
  { prefix: z.string().optional(), checkpointSteps: z.array(z.number()).optional(), includeAllSteps: z.boolean().optional() },
  async ({ prefix, checkpointSteps, includeAllSteps }) => {
    try {
      const state = await sendBridgeRequest("simulation.inspect");
      const states = state.state?.states ?? [];
      if (states.length === 0) return { content: [{ type: "text", text: "No simulation state. Import a trace first." }], isError: true };

      const pfx = prefix || "trace";
      const saved = [];

      // Always save first and last
      if (states.length > 0) {
        scenarios.set(`${pfx}-initial`, { marking: states[0].marking ?? {}, savedAt: new Date().toISOString() });
        saved.push(`${pfx}-initial`);
      }
      if (states.length > 1) {
        scenarios.set(`${pfx}-final`, { marking: states[states.length - 1].marking ?? {}, savedAt: new Date().toISOString() });
        saved.push(`${pfx}-final`);
      }

      // Checkpoints
      if (checkpointSteps) {
        for (const step of checkpointSteps) {
          if (step >= 0 && step < states.length) {
            const name = `${pfx}-step-${step}`;
            scenarios.set(name, { marking: states[step].marking ?? {}, savedAt: new Date().toISOString() });
            saved.push(name);
          }
        }
      }

      // All steps
      if (includeAllSteps) {
        for (let i = 0; i < states.length; i++) {
          const name = `${pfx}-step-${i}`;
          if (!scenarios.has(name)) {
            scenarios.set(name, { marking: states[i].marking ?? {}, savedAt: new Date().toISOString() });
            saved.push(name);
          }
        }
      }

      return { content: [{ type: "text", text: `Generated ${saved.length} scenarios: ${saved.join(", ")}` }] };
    } catch (err) {
      return { content: [{ type: "text", text: err.message }], isError: true };
    }
  });

// ── Screenshot ────────────────────────────────────────────────────

server.tool(
  "petrus_screenshot",
  "Capture a PNG screenshot of the current Petrus canvas.",
  {},
  async () => {
    const t0 = performance.now();
    perfLog('mcp-tool-start', { tool: 'petrus_screenshot' });
    try {
      const result = await sendBridgeRequest("canvas.screenshot");
      const bridgeMs = +(performance.now() - t0).toFixed(1);
      if (!result.base64) return { content: [{ type: "text", text: "Screenshot returned no data." }], isError: true };
      // Save to /tmp and return path — never return base64 to the agent
      const { writeFileSync, mkdirSync } = await import("node:fs");
      const { join } = await import("node:path");
      const dir = join("/tmp", "petrus-screenshots");
      try { mkdirSync(dir, { recursive: true }); } catch { /* exists */ }
      const filePath = join(dir, `canvas-${Date.now()}.png`);
      const writeStart = performance.now();
      writeFileSync(filePath, Buffer.from(result.base64, "base64"));
      const writeMs = +(performance.now() - writeStart).toFixed(1);
      perfLog('mcp-tool-done', { tool: 'petrus_screenshot', bridgeMs, writeMs, totalMs: +(performance.now() - t0).toFixed(1), base64Bytes: result.base64.length });
      return { content: [{ type: "text", text: `Screenshot saved to ${filePath}` }] };
    } catch (err) {
      perfLog('mcp-tool-error', { tool: 'petrus_screenshot', ms: +(performance.now() - t0).toFixed(1), error: err.message });
      return { content: [{ type: "text", text: err.message }], isError: true };
    }
  },
);

// ── File export/opening ───────────────────────────────────────────

server.tool(
  "petrus_export_json",
  "Export the current net in the same flat JSON v2 format as the Petrus UI. Returns the JSON unless a path is provided.",
  {
    path: z.string().min(1).optional().describe("Optional destination path for the exported .json file"),
    overwrite: z.boolean().optional().describe("Set true to replace an existing file. Defaults to false."),
  },
  async ({ path: filePath, overwrite = false }) => {
    const t0 = performance.now();
    perfLog('mcp-tool-start', { tool: 'petrus_export_json', path: filePath, overwrite });
    try {
      const result = await sendBridgeRequest("document.export");
      if (typeof result.content !== "string") throw new Error("Export returned no JSON content.");
      JSON.parse(result.content);

      if (!filePath) {
        perfLog('mcp-tool-done', { tool: 'petrus_export_json', totalMs: +(performance.now() - t0).toFixed(1), fileBytes: result.content.length });
        return { content: [{ type: "text", text: result.content }] };
      }

      const { writeFileSync } = await import("node:fs");
      const absPath = resolve(filePath);
      writeFileSync(absPath, result.content, { encoding: "utf-8", flag: overwrite ? "w" : "wx" });
      perfLog('mcp-tool-done', { tool: 'petrus_export_json', totalMs: +(performance.now() - t0).toFixed(1), fileBytes: result.content.length });
      return { content: [{ type: "text", text: `Exported ${absPath}` }] };
    } catch (err) {
      perfLog('mcp-tool-error', { tool: 'petrus_export_json', ms: +(performance.now() - t0).toFixed(1), error: err.message });
      return { content: [{ type: "text", text: err.message }], isError: true };
    }
  },
);

server.tool(
  "petrus_open_file",
  "Open a net file in Petrus by path. Reads the file from disk and loads it into the editor.",
  { path: z.string().describe("Absolute or relative path to a .json net file") },
  async ({ path: filePath }) => {
    const t0 = performance.now();
    perfLog('mcp-tool-start', { tool: 'petrus_open_file', path: filePath });
    try {
      const { readFileSync, existsSync } = await import("node:fs");
      const { resolve } = await import("node:path");
      const absPath = resolve(filePath);
      if (!existsSync(absPath)) {
        return { content: [{ type: "text", text: `File not found: ${absPath}` }], isError: true };
      }
      const readStart = performance.now();
      const content = readFileSync(absPath, "utf-8");
      const readMs = +(performance.now() - readStart).toFixed(1);
      // Validate it's parseable JSON
      JSON.parse(content);
      const bridgeStart = performance.now();
      const result = await sendBridgeRequest("document.open", { content, filePath: absPath });
      const bridgeMs = +(performance.now() - bridgeStart).toFixed(1);
      perfLog('mcp-tool-done', { tool: 'petrus_open_file', readMs, bridgeMs, totalMs: +(performance.now() - t0).toFixed(1), fileBytes: content.length });
      return { content: [{ type: "text", text: `Opened ${absPath} (net: ${result.netName})` }] };
    } catch (err) {
      perfLog('mcp-tool-error', { tool: 'petrus_open_file', ms: +(performance.now() - t0).toFixed(1), error: err.message });
      return { content: [{ type: "text", text: err.message }], isError: true };
    }
  },
);

// ── Start ─────────────────────────────────────────────────────────

const bridgeStart = performance.now();
await ensureBridge();
perfLog('bridge-ready', { ms: +(performance.now() - bridgeStart).toFixed(1) });
const transport = new StdioServerTransport();
await server.connect(transport);
perfLog('mcp-server-ready', {});
