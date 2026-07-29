/**
 * Tests for the Vite bridge relay WebSocket plugin.
 *
 * Starts a minimal HTTP server, applies the relay logic,
 * and verifies WebSocket message routing — same behavior
 * as the old standalone bridgeServer.mjs.
 */

import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { WebSocket, WebSocketServer } from "ws";

/**
 * Minimal bridge relay extracted from the Vite plugin logic.
 * This is the same code that lives in vite.config.ts bridgeRelay().
 * We test it standalone against a raw HTTP server.
 */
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
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req);
      });
    }
  });

  return wss;
}

/** Start an HTTP server with the bridge relay attached */
function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer();
    attachBridgeRelay(server);
    server.listen(0, "localhost", () => {
      const port = server.address().port;
      resolve({
        port,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

/** Connect a WS client to the bridge path */
function connectClient(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws/agent`);
    ws.on("open", () => {
      ws.once("message", (raw) => {
        const msg = JSON.parse(String(raw));
        resolve({ ws, welcome: msg });
      });
    });
    ws.on("error", reject);
  });
}

/** Drain messages for a period */
function drain(ws, ms = 50) {
  return new Promise((resolve) => {
    const msgs = [];
    const handler = (raw) => msgs.push(JSON.parse(String(raw)));
    ws.on("message", handler);
    setTimeout(() => {
      ws.removeListener("message", handler);
      resolve(msgs);
    }, ms);
  });
}

/** Wait for next message */
function nextMessage(ws, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
    ws.once("message", (raw) => {
      clearTimeout(timer);
      resolve(JSON.parse(String(raw)));
    });
  });
}

function closeWs(ws) {
  return new Promise((resolve) => {
    if (ws.readyState === WebSocket.CLOSED) return resolve();
    ws.on("close", resolve);
    ws.close();
  });
}

test("sends welcome with clientId on connect", async () => {
  const server = await startServer();
  try {
    const { ws, welcome } = await connectClient(server.port);
    assert.equal(welcome.type, "welcome");
    assert.ok(welcome.clientId);
    await closeWs(ws);
  } finally {
    await server.close();
  }
});

test("relays messages between clients", async () => {
  const server = await startServer();
  try {
    const c1 = await connectClient(server.port);
    const c2 = await connectClient(server.port);
    await drain(c1.ws);
    await drain(c2.ws);

    const p = nextMessage(c2.ws);
    c1.ws.send(JSON.stringify({ action: "test.ping" }));
    const relayed = await p;

    assert.equal(relayed.action, "test.ping");
    assert.equal(relayed.clientId, c1.welcome.clientId);

    await closeWs(c1.ws);
    await closeWs(c2.ws);
  } finally {
    await server.close();
  }
});

test("supports targeted messages", async () => {
  const server = await startServer();
  try {
    const c1 = await connectClient(server.port);
    const c2 = await connectClient(server.port);
    const c3 = await connectClient(server.port);
    await drain(c1.ws);
    await drain(c2.ws);
    await drain(c3.ws);

    const c2p = nextMessage(c2.ws);
    c1.ws.send(JSON.stringify({ action: "targeted", targetClientId: c2.welcome.clientId }));
    const msg = await c2p;
    assert.equal(msg.action, "targeted");

    // c3 should NOT get it
    const c3msgs = await drain(c3.ws, 100);
    assert.equal(c3msgs.find((m) => m.action === "targeted"), undefined);

    await closeWs(c1.ws);
    await closeWs(c2.ws);
    await closeWs(c3.ws);
  } finally {
    await server.close();
  }
});

test("overwrites spoofed clientId", async () => {
  const server = await startServer();
  try {
    const c1 = await connectClient(server.port);
    const c2 = await connectClient(server.port);
    await drain(c1.ws);
    await drain(c2.ws);

    const p = nextMessage(c2.ws);
    c1.ws.send(JSON.stringify({ action: "spoof", clientId: "fake" }));
    const msg = await p;
    assert.equal(msg.clientId, c1.welcome.clientId);

    await closeWs(c1.ws);
    await closeWs(c2.ws);
  } finally {
    await server.close();
  }
});

test("ignores non-object JSON", async () => {
  const server = await startServer();
  try {
    const c1 = await connectClient(server.port);
    c1.ws.send("42");
    c1.ws.send("null");
    c1.ws.send("[1,2]");
    c1.ws.send("not json");
    // Should not crash
    const c2 = await connectClient(server.port);
    assert.equal(c2.welcome.type, "welcome");
    await closeWs(c1.ws);
    await closeWs(c2.ws);
  } finally {
    await server.close();
  }
});


