import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  handleMessage,
  subscribeCursors,
  subscribeSchema,
  subscribeStatus,
  setUserName,
  getUserName,
  _resetForTest,
  _cursorsForTest,
} from "../../src/collaboration";

describe("collaboration — cursor handling", () => {
  beforeEach(() => {
    _resetForTest();
  });

  it("handles cursor messages and notifies subscribers", () => {
    const listener = vi.fn();
    subscribeCursors(listener);

    handleMessage(JSON.stringify({
      type: "cursor",
      peerId: "p1",
      x: 100,
      y: 200,
      userName: "Alice",
      color: "#e74c3c",
    }));

    expect(listener).toHaveBeenCalledOnce();
    expect(_cursorsForTest.has("p1")).toBe(true);

    const cursor = _cursorsForTest.get("p1")!;
    expect(cursor.x).toBe(100);
    expect(cursor.y).toBe(200);
    expect(cursor.userName).toBe("Alice");
    expect(cursor.color).toBe("#e74c3c");
  });

  it("handles leave messages by removing the cursor", () => {
    const listener = vi.fn();
    subscribeCursors(listener);

    handleMessage(JSON.stringify({
      type: "cursor",
      peerId: "p1",
      x: 10,
      y: 20,
      userName: "Bob",
      color: "#3498db",
    }));

    expect(_cursorsForTest.size).toBe(1);

    handleMessage(JSON.stringify({ type: "leave", peerId: "p1" }));

    expect(_cursorsForTest.size).toBe(0);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("ignores malformed JSON", () => {
    const listener = vi.fn();
    subscribeCursors(listener);

    handleMessage("not valid json {{{");

    expect(listener).not.toHaveBeenCalled();
    expect(_cursorsForTest.size).toBe(0);
  });

  it("tracks multiple peers independently", () => {
    handleMessage(JSON.stringify({
      type: "cursor", peerId: "p1", x: 10, y: 20, userName: "Alice", color: "#e74c3c",
    }));
    handleMessage(JSON.stringify({
      type: "cursor", peerId: "p2", x: 30, y: 40, userName: "Bob", color: "#3498db",
    }));

    expect(_cursorsForTest.size).toBe(2);

    handleMessage(JSON.stringify({ type: "leave", peerId: "p1" }));
    expect(_cursorsForTest.size).toBe(1);
    expect(_cursorsForTest.has("p2")).toBe(true);
  });

  it("updates cursor position when same peer sends again", () => {
    handleMessage(JSON.stringify({
      type: "cursor", peerId: "p1", x: 10, y: 20, userName: "Alice", color: "#e74c3c",
    }));
    handleMessage(JSON.stringify({
      type: "cursor", peerId: "p1", x: 50, y: 60, userName: "Alice", color: "#e74c3c",
    }));

    expect(_cursorsForTest.size).toBe(1);
    expect(_cursorsForTest.get("p1")!.x).toBe(50);
    expect(_cursorsForTest.get("p1")!.y).toBe(60);
  });

  it("unsubscribe stops notifications", () => {
    const listener = vi.fn();
    const unsub = subscribeCursors(listener);

    handleMessage(JSON.stringify({
      type: "cursor", peerId: "p1", x: 10, y: 20, userName: "Test", color: "#000",
    }));
    expect(listener).toHaveBeenCalledOnce();

    unsub();

    handleMessage(JSON.stringify({
      type: "cursor", peerId: "p2", x: 30, y: 40, userName: "Test2", color: "#fff",
    }));
    expect(listener).toHaveBeenCalledOnce();
  });

  it("assigns fallback userName from peerId when missing", () => {
    handleMessage(JSON.stringify({ type: "cursor", peerId: "p1", x: 0, y: 0 }));
    expect(_cursorsForTest.get("p1")!.userName).toBe("p1");
  });
});

describe("collaboration — schema sync", () => {
  beforeEach(() => {
    _resetForTest();
  });

  it("notifies schema subscribers on schema message", () => {
    const listener = vi.fn();
    subscribeSchema(listener);

    const netSchema = {
      name: "test", version: "1", places: { p1: {} }, transitions: {}, arcs: [], subnets: {},
    };
    const viewState = { layout: { p1: [10, 20] }, zoom: 1, pan: [0, 0] };

    handleMessage(JSON.stringify({
      type: "schema",
      peerId: "p1",
      userName: "Alice",
      netSchema,
      viewState,
      state: null,
    }));

    expect(listener).toHaveBeenCalledOnce();
    const snapshot = listener.mock.calls[0][0];
    expect(snapshot.netSchema.name).toBe("test");
    expect(snapshot.viewState.layout.p1).toEqual([10, 20]);
    expect(snapshot.peerId).toBe("p1");
    expect(snapshot.userName).toBe("Alice");
    expect(snapshot.state).toBeNull();
  });

  it("unsubscribe stops schema notifications", () => {
    const listener = vi.fn();
    const unsub = subscribeSchema(listener);

    handleMessage(JSON.stringify({
      type: "schema",
      peerId: "p1",
      netSchema: { name: "x", places: {}, transitions: {}, arcs: [], subnets: {} },
      viewState: { layout: {}, zoom: 1, pan: [0, 0] },
    }));
    expect(listener).toHaveBeenCalledOnce();

    unsub();

    handleMessage(JSON.stringify({
      type: "schema",
      peerId: "p1",
      netSchema: { name: "y", places: {}, transitions: {}, arcs: [], subnets: {} },
      viewState: { layout: {}, zoom: 1, pan: [0, 0] },
    }));
    expect(listener).toHaveBeenCalledOnce();
  });

  it("passes state through in schema message", () => {
    const listener = vi.fn();
    subscribeSchema(listener);

    const state = {
      net: "test",
      states: [{ fired: null, marking: { p1: 3 }, context: {} }],
      current: 0,
    };

    handleMessage(JSON.stringify({
      type: "schema",
      peerId: "p1",
      netSchema: { name: "test", places: { p1: { initial: 3 } }, transitions: {}, arcs: [], subnets: {} },
      viewState: { layout: {}, zoom: 1, pan: [0, 0] },
      state,
    }));

    expect(listener.mock.calls[0][0].state).toEqual(state);
  });

  it("passes refViewStates through in schema message", () => {
    const listener = vi.fn();
    subscribeSchema(listener);

    const refViewStates = {
      "payment": { layout: { "payment.pending": [50, 60] }, zoom: 1, pan: [0, 0] },
    };

    handleMessage(JSON.stringify({
      type: "schema",
      peerId: "p1",
      netSchema: { name: "test", places: {}, transitions: {}, arcs: [], subnets: {} },
      viewState: { layout: {}, zoom: 1, pan: [0, 0] },
      state: null,
      refViewStates,
    }));

    expect(listener.mock.calls[0][0].refViewStates).toEqual(refViewStates);
  });

  it("defaults refViewStates to empty object when missing", () => {
    const listener = vi.fn();
    subscribeSchema(listener);

    handleMessage(JSON.stringify({
      type: "schema",
      peerId: "p1",
      netSchema: { name: "test", places: {}, transitions: {}, arcs: [], subnets: {} },
      viewState: { layout: {}, zoom: 1, pan: [0, 0] },
    }));

    expect(listener.mock.calls[0][0].refViewStates).toEqual({});
  });
});

describe("collaboration — status tracking", () => {
  beforeEach(() => {
    _resetForTest();
  });

  it("notifies status on welcome", () => {
    const listener = vi.fn();
    subscribeStatus(listener);

    handleMessage(JSON.stringify({ type: "welcome", peerId: "local1" }));

    expect(listener).toHaveBeenCalledOnce();
    expect(listener.mock.calls[0][0]).toBe(true); // connected
  });

  it("notifies status on peer_count", () => {
    const listener = vi.fn();
    subscribeStatus(listener);

    handleMessage(JSON.stringify({ type: "peer_count", count: 3 }));

    expect(listener).toHaveBeenCalledOnce();
    const [connected, peerCount] = listener.mock.calls[0];
    expect(connected).toBe(true);
    expect(peerCount).toBe(2); // count - 1 (exclude self)
  });
});

describe("collaboration — schema_response handling", () => {
  beforeEach(() => {
    _resetForTest();
  });

  it("schema_response dispatches to schema listeners (same as schema)", () => {
    const listener = vi.fn();
    subscribeSchema(listener);

    const netSchema = {
      name: "resp", version: "1", places: { p1: {} }, transitions: {}, arcs: [], subnets: {},
    };

    handleMessage(JSON.stringify({
      type: "schema_response",
      peerId: "p2",
      userName: "Bob",
      netSchema,
      viewState: { layout: {}, zoom: 1, pan: [0, 0] },
      state: null,
    }));

    expect(listener).toHaveBeenCalledOnce();
    expect(listener.mock.calls[0][0].peerId).toBe("p2");
    expect(listener.mock.calls[0][0].netSchema.name).toBe("resp");
  });

  it("schema_response includes refViewStates", () => {
    const listener = vi.fn();
    subscribeSchema(listener);

    const refViewStates = {
      "order": { layout: { "order.created": [10, 20] }, zoom: 1.5, pan: [5, 5] },
    };

    handleMessage(JSON.stringify({
      type: "schema_response",
      peerId: "p2",
      userName: "Bob",
      netSchema: { name: "resp", places: {}, transitions: {}, arcs: [], subnets: {} },
      viewState: { layout: {}, zoom: 1, pan: [0, 0] },
      state: null,
      refViewStates,
    }));

    expect(listener.mock.calls[0][0].refViewStates).toEqual(refViewStates);
  });
});

describe("collaboration — broadcast ping-pong suppression", () => {
  beforeEach(() => {
    _resetForTest();
  });

  it("incoming schema does not echo back through schema listeners", () => {
    const received: unknown[] = [];
    subscribeSchema((snap) => received.push(snap));

    handleMessage(JSON.stringify({
      type: "schema",
      peerId: "p1",
      userName: "Alice",
      netSchema: { name: "a", places: {}, transitions: {}, arcs: [], subnets: {} },
      viewState: { layout: {}, zoom: 1, pan: [0, 0] },
      state: null,
    }));

    // The listener is called exactly once for the incoming message.
    // The App uses isRemoteUpdateRef to avoid calling broadcastSchema
    // back, but at the collaboration.ts level the listener fires once.
    expect(received).toHaveLength(1);
  });

  it("schema broadcast includes state (token sync)", () => {
    const listener = vi.fn();
    subscribeSchema(listener);

    const state = {
      net: "test",
      states: [{ fired: null, marking: { p1: 5 }, context: {} }],
      current: 0,
    };

    handleMessage(JSON.stringify({
      type: "schema",
      peerId: "p1",
      netSchema: { name: "test", places: { p1: { initial: 5 } }, transitions: {}, arcs: [], subnets: {} },
      viewState: { layout: {}, zoom: 1, pan: [0, 0] },
      state,
    }));

    const snapshot = listener.mock.calls[0][0];
    expect(snapshot.state).toEqual(state);
    expect(snapshot.state.states[0].marking.p1).toBe(5);
  });
});

describe("collaboration — user name", () => {
  it("setUserName / getUserName work", () => {
    setUserName("CustomName");
    expect(getUserName()).toBe("CustomName");
  });
});
