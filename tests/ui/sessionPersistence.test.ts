import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach } from "vitest";
import type { NetSchema, NetState, ViewState, NodeId } from "../../src/types";
import { loadSession } from "../../src/utils/idb";
import {
  snapshotToFile,
  persistSessionToIDB,
  loadSessionFromIDB,
  getSessionKey,
} from "../../src/store/app/session";
import type { NetStore } from "../../src/store/shared";

// Reset IDB between tests
beforeEach(() => {
  // eslint-disable-next-line no-global-assign
  indexedDB = new IDBFactory();
});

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
    layout: { p1: [100, 200], t1: [300, 200] } as Record<NodeId, [number, number]>,
    zoom: 1,
    pan: [0, 0],
  };
}

function makeState(name = "test-net"): NetState {
  return {
    net: name,
    states: [{ fired: null, marking: { p1: 1 } as Record<NodeId, number>, context: {} }],
    current: 0,
  };
}

function makeStoreState(overrides: Partial<NetStore> = {}): NetStore {
  const schema = makeSchema();
  const vs = makeViewState();
  return {
    netSchema: schema,
    viewState: vs,
    state: makeState(),
    mode: "edit",
    schemaHistory: [schema],
    viewStateHistory: [vs],
    schemaHistoryCursor: 0,
    fileHandle: null,
    fileLoadGen: 0,
    focusedSubnet: "",
    refViewStates: {},
    selectedEdge: null,
    selectedNodeIds: [],
    theme: "dark",
    temporalConnection: null,
    firingAnimation: null,
    collabConnected: false,
    collabPeerCount: 0,
    terminalPlace: null,
    isTerminal: false,
    focusNodeRequest: null,
    showShortcuts: false,
    debugOverlay: false,
    expandedRefNodes: new Set(),
    ...overrides,
  } as NetStore;
}

describe("snapshotToFile", () => {
  it("produces a NetFile without state or schemaHistory", () => {
    const store = makeStoreState();
    const file = snapshotToFile(store);
    expect(file).not.toBeNull();
    expect(file!.netSchema.name).toBe("test-net");
    expect(file!.viewState).toBeTruthy();
    expect(file!.state).toBeUndefined();
    expect(file!.schemaHistory).toBeUndefined();
  });

  it("returns null when no schema is loaded", () => {
    const store = makeStoreState({ netSchema: null });
    expect(snapshotToFile(store)).toBeNull();
  });
});

describe("getSessionKey", () => {
  it("uses file handle name when available", () => {
    const handle = { name: "my-net.json" } as FileSystemFileHandle;
    const key = getSessionKey(handle, makeSchema());
    expect(key).toBe("my-net.json");
  });

  it("falls back to schema name", () => {
    const key = getSessionKey(null, makeSchema("fallback-net"));
    expect(key).toBe("fallback-net");
  });
});

describe("persistSessionToIDB + loadSessionFromIDB", () => {
  it("round-trips session data through IDB", async () => {
    const store = makeStoreState();
    await persistSessionToIDB(store);

    const key = getSessionKey(store.fileHandle, store.netSchema!);
    const session = await loadSessionFromIDB(key);
    expect(session).not.toBeNull();
    expect(session!.schemaHistory).toHaveLength(1);
    expect(session!.schemaHistoryCursor).toBe(0);
    expect(session!.state).toEqual(store.state);
    expect(session!.viewStateHistory).toHaveLength(1);
  });

  it("skips persist when no schema is loaded", async () => {
    const store = makeStoreState({ netSchema: null });
    await persistSessionToIDB(store);
    // Should not throw, should just no-op
    const session = await loadSession("test-net");
    expect(session).toBeNull();
  });

  it("uses file handle name as session key", async () => {
    const handle = { name: "specific-file.json" } as FileSystemFileHandle;
    const store = makeStoreState({ fileHandle: handle });
    await persistSessionToIDB(store);

    const session = await loadSessionFromIDB("specific-file.json");
    expect(session).not.toBeNull();
    expect(session!.schemaHistory).toHaveLength(1);
  });
});
