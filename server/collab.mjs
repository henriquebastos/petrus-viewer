/**
 * Minimal WebSocket relay for multi-user collaboration.
 *
 * Usage:  node server/collab.mjs [port]
 * Default port: 4567
 *
 * Protocol (JSON messages):
 *   → Server receives: { type: "cursor"|"schema", ... }
 *   ← Server broadcasts to all OTHER clients: { ...msg, peerId }
 *   ← Server sends on new connection:  { type: "welcome", peerId }
 *   ← Server broadcasts peer_count on join/leave: { type: "peer_count", count }
 *   ← Server broadcasts on disconnect: { type: "leave", peerId }
 */

import { WebSocketServer } from "ws";

const PORT = Number(process.argv[2]) || 4567;
const wss = new WebSocketServer({ port: PORT });

let nextId = 1;
const peers = new Map(); // ws → peerId

function broadcastPeerCount() {
  const msg = JSON.stringify({ type: "peer_count", count: peers.size });
  for (const [client] of peers) {
    if (client.readyState === 1) {
      client.send(msg);
    }
  }
}

wss.on("connection", (ws) => {
  const peerId = String(nextId++);
  peers.set(ws, peerId);

  ws.send(JSON.stringify({ type: "welcome", peerId }));
  broadcastPeerCount();

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    msg.peerId = peerId;
    const out = JSON.stringify(msg);

    // Targeted message: send only to the specified peer
    if (msg.targetPeerId) {
      for (const [client, id] of peers) {
        if (id === msg.targetPeerId && client.readyState === 1) {
          client.send(out);
          break;
        }
      }
      return;
    }

    for (const [client] of peers) {
      if (client !== ws && client.readyState === 1) {
        client.send(out);
      }
    }
  });

  ws.on("close", () => {
    peers.delete(ws);
    const out = JSON.stringify({ type: "leave", peerId });
    for (const [client] of peers) {
      if (client.readyState === 1) {
        client.send(out);
      }
    }
    broadcastPeerCount();
  });
});

console.log(`Collab relay listening on ws://localhost:${PORT}`);
