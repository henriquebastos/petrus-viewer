import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach } from "vitest";
import { create } from "zustand";
import type { NetSchema, ViewState, NodeId, NetFile, SessionData } from "../../src/types";
import { createSchemaDomain } from "../../src/store/domain/schema";
import { defaultViewState } from "../../src/store/shared";
import type { NetStore as Store } from "../../src/store/shared";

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

function makeFile(name = "test-net"): NetFile {
  return {
    fileVersion: "2",
    netSchema: makeSchema(name),
    viewState: makeViewState(),
  };
}

function createTestStore() {
  return create<Store>((set, get) => ({
    netSchema: null,
    viewState: defaultViewState(),
    state: null,
    mode: "edit" as const,
    terminalPlace: null,
    isTerminal: false,
    focusedSubnet: "",
    refViewStates: {},
    selectedEdge: null,
    selectedNodeIds: [],
    fileHandle: null,
    fileLoadGen: 0,
    firingAnimation: null,
    temporalConnection: null,
    collabConnected: false,
    collabPeerCount: 0,
    theme: "dark" as const,
    schemaHistory: [],
    viewStateHistory: [],
    schemaHistoryCursor: -1,
    focusNodeRequest: null,
    showShortcuts: false,
    debugOverlay: false,
    expandedRefNodes: new Set<string>(),
    // Stub out all actions we don't need
    setCollabStatus: () => {},
    applyRemoteSchema: () => {},
    setFocusedSubnet: () => {},
    setMarking: () => {},
    setFileHandle: () => {},
    setTemporalConnection: () => {},
    setTheme: () => {},
    requestFocusNodes: () => {},
    toggleShortcuts: () => {},
    toggleDebugOverlay: () => {},
    toggleRefNodeExpanded: () => {},
    setSelectedNodeIds: () => {},
    setSelectedEdge: () => {},
    // Wire the real schema domain
    ...createSchemaDomain(set, get),
  } as Store));
}

describe("loadFile without session data", () => {
  it("creates fresh single-snapshot history", () => {
    const store = createTestStore();
    const file = makeFile();
    store.getState().loadFile(file, null);

    const s = store.getState();
    expect(s.netSchema?.name).toBe("test-net");
    expect(s.schemaHistory).toHaveLength(1);
    expect(s.schemaHistoryCursor).toBe(0);
    expect(s.state).not.toBeNull();
    expect(s.mode).toBe("edit");
  });

  it("ignores schemaHistory on file even if present (backward compat)", () => {
    const store = createTestStore();
    const file: NetFile = {
      ...makeFile(),
      schemaHistory: {
        snapshots: [makeSchema(), makeSchema()],
        current: 1,
      },
    };
    store.getState().loadFile(file, null);

    // loadFile should still start fresh — session restores from IDB
    const s = store.getState();
    expect(s.schemaHistory).toHaveLength(1);
    expect(s.schemaHistoryCursor).toBe(0);
  });
});

describe("restoreSession", () => {
  it("applies session data after loadFile", () => {
    const store = createTestStore();
    const file = makeFile();
    store.getState().loadFile(file, null);

    const session: SessionData = {
      schemaHistory: [makeSchema(), { ...makeSchema(), version: "2.0" }],
      schemaHistoryCursor: 1,
      viewStateHistory: [makeViewState(), makeViewState()],
      state: {
        net: "test-net",
        states: [
          { fired: null, marking: { p1: 1 } as Record<NodeId, number>, context: {} },
          { fired: "t1" as NodeId, marking: { p1: 0 } as Record<NodeId, number>, context: {} },
        ],
        current: 1,
      },
    };
    store.getState().restoreSession(session);

    const s = store.getState();
    expect(s.schemaHistory).toHaveLength(2);
    expect(s.schemaHistoryCursor).toBe(1);
    expect(s.state?.current).toBe(1);
    expect(s.viewStateHistory).toHaveLength(2);
  });

  it("is a no-op with null data", () => {
    const store = createTestStore();
    const file = makeFile();
    store.getState().loadFile(file, null);

    store.getState().restoreSession(null);

    const s = store.getState();
    expect(s.schemaHistory).toHaveLength(1);
    expect(s.schemaHistoryCursor).toBe(0);
  });
});
