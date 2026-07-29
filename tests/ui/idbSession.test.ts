import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach } from "vitest";
import { saveSession, loadSession, deleteSession } from "../../src/utils/idb";
import type { SessionData, NetSchema, ViewState, NodeId } from "../../src/types";

function makeSchema(name = "test-net"): NetSchema {
  return {
    name,
    places: { p1: { initial: 1 } } as Record<NodeId, { initial?: number }>,
    transitions: { t1: {} } as Record<NodeId, Record<string, unknown>>,
    arcs: [{ source: "p1" as NodeId, target: "t1" as NodeId }],
    subnets: {},
  };
}

function makeViewState(): ViewState {
  return {
    layout: { p1: [100, 200] } as Record<NodeId, [number, number]>,
    zoom: 1.5,
    pan: [50, 50],
  };
}

function makeSessionData(): SessionData {
  const schema = makeSchema();
  const vs = makeViewState();
  return {
    schemaHistory: [schema],
    schemaHistoryCursor: 0,
    viewStateHistory: [vs],
    state: {
      net: "test-net",
      states: [
        {
          fired: null,
          marking: { p1: 1 } as Record<NodeId, number>,
          context: {},
        },
      ],
      current: 0,
    },
  };
}

// Reset IDB between tests
beforeEach(() => {
  // eslint-disable-next-line no-global-assign
  indexedDB = new IDBFactory();
});

describe("IDB session store", () => {
  it("round-trips session data through save and load", async () => {
    const data = makeSessionData();
    await saveSession("test-file.petri", data);
    const loaded = await loadSession("test-file.petri");
    expect(loaded).toEqual(data);
  });

  it("returns null for a key that was never saved", async () => {
    const loaded = await loadSession("nonexistent.petri");
    expect(loaded).toBeNull();
  });

  it("overwrites existing session for the same key", async () => {
    const data1 = makeSessionData();
    const data2 = makeSessionData();
    data2.schemaHistoryCursor = 1;
    data2.schemaHistory.push(makeSchema("updated-net"));

    await saveSession("file.petri", data1);
    await saveSession("file.petri", data2);
    const loaded = await loadSession("file.petri");
    expect(loaded).toEqual(data2);
  });

  it("stores separate sessions for different keys", async () => {
    const data1 = makeSessionData();
    const data2 = makeSessionData();
    data2.schemaHistoryCursor = 1;

    await saveSession("file-a.petri", data1);
    await saveSession("file-b.petri", data2);

    expect(await loadSession("file-a.petri")).toEqual(data1);
    expect(await loadSession("file-b.petri")).toEqual(data2);
  });

  it("deletes a session by key", async () => {
    const data = makeSessionData();
    await saveSession("file.petri", data);
    await deleteSession("file.petri");
    const loaded = await loadSession("file.petri");
    expect(loaded).toBeNull();
  });

  it("handles session with null state", async () => {
    const data = makeSessionData();
    data.state = null;
    await saveSession("no-state.petri", data);
    const loaded = await loadSession("no-state.petri");
    expect(loaded).toEqual(data);
    expect(loaded!.state).toBeNull();
  });
});
