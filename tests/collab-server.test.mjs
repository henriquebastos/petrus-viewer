/**
 * Integration test for the collab relay server.
 * Starts the server, connects clients, verifies cursor relay, schema relay,
 * peer counts, and leave messages.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { WebSocketServer } from "ws";
import { WebSocket } from "ws";

// Inline the server logic for testing (matches server/collab.mjs)
function startRelay(port) {
  const wss = new WebSocketServer({ port });
  let nextId = 1;
  const peers = new Map();

  function broadcastPeerCount() {
    const msg = JSON.stringify({ type: "peer_count", count: peers.size });
    for (const [client] of peers) {
      if (client.readyState === 1) client.send(msg);
    }
  }

  wss.on("connection", (ws) => {
    const peerId = String(nextId++);
    peers.set(ws, peerId);
    ws.send(JSON.stringify({ type: "welcome", peerId }));
    broadcastPeerCount();

    ws.on("message", (raw) => {
      let msg;
      try { msg = JSON.parse(String(raw)); } catch { return; }
      msg.peerId = peerId;
      const out = JSON.stringify(msg);
      for (const [client] of peers) {
        if (client !== ws && client.readyState === 1) client.send(out);
      }
    });

    ws.on("close", () => {
      peers.delete(ws);
      const out = JSON.stringify({ type: "leave", peerId });
      for (const [client] of peers) {
        if (client.readyState === 1) client.send(out);
      }
      broadcastPeerCount();
    });
  });

  return wss;
}

function waitForMessage(ws) {
  return new Promise((resolve) => {
    ws.once("message", (data) => resolve(JSON.parse(String(data))));
  });
}

function collectMessages(ws, count) {
  return new Promise((resolve) => {
    const msgs = [];
    const handler = (data) => {
      msgs.push(JSON.parse(String(data)));
      if (msgs.length >= count) {
        ws.removeListener("message", handler);
        resolve(msgs);
      }
    };
    ws.on("message", handler);
  });
}

const PORT = 14567;

test("relay server sends welcome + peer_count on connect", async () => {
  const wss = startRelay(PORT);
  try {
    const client = new WebSocket(`ws://localhost:${PORT}`);
    const msgs = await collectMessages(client, 2);
    assert.equal(msgs[0].type, "welcome");
    assert.ok(msgs[0].peerId);
    assert.equal(msgs[1].type, "peer_count");
    assert.equal(msgs[1].count, 1);
    client.close();
  } finally {
    wss.close();
  }
});

test("relay server broadcasts cursor to other clients", async () => {
  const wss = startRelay(PORT + 1);
  try {
    const client1 = new WebSocket(`ws://localhost:${PORT + 1}`);
    const [welcome1] = await collectMessages(client1, 2); // welcome + peer_count

    const client2 = new WebSocket(`ws://localhost:${PORT + 1}`);
    // client2 gets welcome + peer_count; client1 gets peer_count update
    await collectMessages(client2, 2);
    await collectMessages(client1, 1); // peer_count update

    const receivePromise = waitForMessage(client2);
    client1.send(JSON.stringify({ type: "cursor", x: 42, y: 84, userName: "Alice" }));

    const received = await receivePromise;
    assert.equal(received.type, "cursor");
    assert.equal(received.x, 42);
    assert.equal(received.y, 84);
    assert.equal(received.userName, "Alice");
    assert.equal(received.peerId, welcome1.peerId);

    client1.close();
    client2.close();
  } finally {
    wss.close();
  }
});

test("relay server does not echo back to sender", async () => {
  const wss = startRelay(PORT + 2);
  try {
    const client1 = new WebSocket(`ws://localhost:${PORT + 2}`);
    await collectMessages(client1, 2); // welcome + peer_count

    client1.send(JSON.stringify({ type: "cursor", x: 1, y: 2 }));

    const timeout = await Promise.race([
      waitForMessage(client1).then(() => "got_message"),
      new Promise((resolve) => setTimeout(() => resolve("timeout"), 200)),
    ]);

    assert.equal(timeout, "timeout", "sender should not receive its own message");
    client1.close();
  } finally {
    wss.close();
  }
});

test("relay server sends leave + updated peer_count when client disconnects", async () => {
  const wss = startRelay(PORT + 3);
  try {
    const client1 = new WebSocket(`ws://localhost:${PORT + 3}`);
    const [welcome1] = await collectMessages(client1, 2);

    const client2 = new WebSocket(`ws://localhost:${PORT + 3}`);
    await collectMessages(client2, 2); // welcome + peer_count
    await collectMessages(client1, 1); // peer_count update for client2 joining

    const leaveAndCountPromise = collectMessages(client2, 2);
    client1.close();

    const msgs = await leaveAndCountPromise;
    assert.equal(msgs[0].type, "leave");
    assert.equal(msgs[0].peerId, welcome1.peerId);
    assert.equal(msgs[1].type, "peer_count");
    assert.equal(msgs[1].count, 1);

    client2.close();
  } finally {
    wss.close();
  }
});

test("relay server broadcasts schema snapshots to other clients", async () => {
  const wss = startRelay(PORT + 4);
  try {
    const client1 = new WebSocket(`ws://localhost:${PORT + 4}`);
    await collectMessages(client1, 2);

    const client2 = new WebSocket(`ws://localhost:${PORT + 4}`);
    await collectMessages(client2, 2);
    await collectMessages(client1, 1);

    const schema = {
      type: "schema",
      netSchema: { name: "test", places: { p1: {} }, transitions: {}, arcs: [], subnets: {} },
      viewState: { layout: { p1: [10, 20] }, zoom: 1, pan: [0, 0] },
    };

    const receivePromise = waitForMessage(client2);
    client1.send(JSON.stringify(schema));

    const received = await receivePromise;
    assert.equal(received.type, "schema");
    assert.equal(received.netSchema.name, "test");
    assert.deepEqual(received.viewState.layout.p1, [10, 20]);
    assert.ok(received.peerId);

    client1.close();
    client2.close();
  } finally {
    wss.close();
  }
});

test("peer_count updates correctly as clients join and leave", async () => {
  const wss = startRelay(PORT + 5);
  try {
    const client1 = new WebSocket(`ws://localhost:${PORT + 5}`);
    const [, pc1] = await collectMessages(client1, 2);
    assert.equal(pc1.count, 1);

    const client2 = new WebSocket(`ws://localhost:${PORT + 5}`);
    await collectMessages(client2, 2);
    const [pc2] = await collectMessages(client1, 1);
    assert.equal(pc2.count, 2);

    const client3 = new WebSocket(`ws://localhost:${PORT + 5}`);
    await collectMessages(client3, 2);
    const [pc3] = await collectMessages(client1, 1);
    assert.equal(pc3.count, 3);

    // client3 leaves
    const pcAfterLeave = collectMessages(client1, 2); // leave + peer_count
    client3.close();
    const msgs = await pcAfterLeave;
    assert.equal(msgs[1].type, "peer_count");
    assert.equal(msgs[1].count, 2);

    client1.close();
    client2.close();
  } finally {
    wss.close();
  }
});
