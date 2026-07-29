import { describe, expect, it } from "vitest";
import { withHistory, initialState, defaultViewState } from "../../src/store/shared";
import type { NetStore, StoreSet, StoreGet } from "../../src/store/shared";
import type { NetSchema, ViewState } from "../../src/types";

function makeSchema(name: string): NetSchema {
  return { name, version: "1", places: {}, transitions: {}, arcs: [], subnets: {} } as NetSchema;
}

function makeStoreState(overrides: Partial<NetStore> = {}): NetStore {
  const schema = makeSchema("test");
  return {
    netSchema: schema,
    viewState: defaultViewState(),
    state: initialState(schema),
    mode: "edit",
    terminalPlace: null,
    isTerminal: false,
    selectedEdge: null,
    selectedNodeIds: [],
    focusedSubnet: "",
    refViewStates: {},
    fileHandle: null,
    fileLoadGen: 0,
    theme: "dark",
    temporalConnection: null,
    firingAnimation: null,
    collabConnected: false,
    collabPeerCount: 0,
    schemaHistory: [structuredClone(schema)],
    viewStateHistory: [defaultViewState()],
    schemaHistoryCursor: 0,
    focusNodeRequest: null,
    showShortcuts: false,
    // Stub out all functions
    ...Object.fromEntries([
      "setFocusedSubnet", "loadNet", "loadFile", "newNet", "setMarking",
      "addPlace", "addTransition", "addRefSubnet", "deleteRefSubnet", "renameRefSubnet",
      "renameNode", "addArc", "deleteArc", "updateArc", "deleteNode", "updateLayout",
      "commitLayout", "reconnectArc", "setSelectedNodeIds", "setSelectedEdge",
      "setTransitionGuard", "setTransitionHandler", "setPlaceInterface", "setPlaceTokens",
      "fire", "startFire", "clearFiringAnimation", "stepFirst", "stepBack", "stepForward",
      "stepLast", "loadState", "loadRuntimeState", "jumpToState", "enterLive", "exitLive",
      "appendLiveStates", "exitReplay", "setFileHandle", "setTemporalConnection", "setTheme",
      "autoLayout", "schemaUndo", "schemaRedo", "compressFile", "requestFocusNodes",
      "toggleShortcuts", "setCollabStatus", "applyRemoteSchema",
    ].map(k => [k, () => {}])),
    ...overrides,
  } as unknown as NetStore;
}

describe("withHistory in collab mode", () => {
  it("accumulates history when not in collab mode", () => {
    const prev = makeStoreState({ collabConnected: false });
    const newSchema = makeSchema("updated");
    const result = withHistory(prev, { netSchema: newSchema });

    expect(result.schemaHistory).toBeDefined();
    expect(result.schemaHistory!.length).toBe(2);
    expect(result.schemaHistoryCursor).toBe(1);
  });

  it("skips history accumulation when in collab mode", () => {
    const prev = makeStoreState({ collabConnected: true });
    const newSchema = makeSchema("updated");
    const result = withHistory(prev, { netSchema: newSchema });

    // Should return result without history fields
    expect(result.schemaHistory).toBeUndefined();
    expect(result.schemaHistoryCursor).toBeUndefined();
    expect(result.netSchema).toBe(newSchema);
  });

  it("returns result unchanged when schema hasn't changed", () => {
    const prev = makeStoreState({ collabConnected: false });
    const result = withHistory(prev, { selectedEdge: null });

    // No schema/viewState change → no history push
    expect(result.schemaHistory).toBeUndefined();
    expect(result.selectedEdge).toBeNull();
  });
});

describe("collab store actions", () => {
  it("applyRemoteSchema replaces schema and viewState", async () => {
    // Import the actual store to test the real action
    const { createCollabDomain } = await import("../../src/store/domain/collab");

    let storeState: Partial<NetStore> = {};
    const set = (updater: Partial<NetStore>) => {
      storeState = { ...storeState, ...updater };
    };
    const get = () => storeState as NetStore;

    const domain = createCollabDomain(set as unknown as StoreSet, get as StoreGet);

    const remoteSchema = makeSchema("remote-net");
    remoteSchema.places = { p1: { initial: 5 } } as NetSchema["places"];
    const remoteViewState: ViewState = { layout: { p1: [100, 200] } as ViewState["layout"], zoom: 2, pan: [10, 20] };

    domain.applyRemoteSchema(remoteSchema, remoteViewState, null);

    expect(storeState.netSchema).toBe(remoteSchema);
    expect(storeState.viewState).toBe(remoteViewState);
    expect(storeState.state).toBeDefined();
    expect(storeState.state!.net).toBe("remote-net");
  });

  it("applyRemoteSchema sets refViewStates when provided", async () => {
    const { createCollabDomain } = await import("../../src/store/domain/collab");

    let storeState: Partial<NetStore> = {};
    const set = (updater: Partial<NetStore>) => {
      storeState = { ...storeState, ...updater };
    };
    const get = () => storeState as NetStore;

    const domain = createCollabDomain(set as unknown as StoreSet, get as StoreGet);

    const remoteSchema = makeSchema("remote-net");
    const remoteViewState: ViewState = { layout: {}, zoom: 1, pan: [0, 0] };
    const remoteRefViewStates = {
      "payment": { layout: { "payment.pending": [30, 40] } as ViewState["layout"], zoom: 1, pan: [0, 0] as [number, number] },
    };

    domain.applyRemoteSchema(remoteSchema, remoteViewState, null, remoteRefViewStates);

    expect(storeState.refViewStates).toEqual(remoteRefViewStates);
  });

  it("applyRemoteSchema does not overwrite refViewStates when not provided", async () => {
    const { createCollabDomain } = await import("../../src/store/domain/collab");

    let storeState: Partial<NetStore> = {
      refViewStates: { "existing": { layout: {}, zoom: 1, pan: [0, 0] } },
    };
    const set = (updater: Partial<NetStore>) => {
      storeState = { ...storeState, ...updater };
    };
    const get = () => storeState as NetStore;

    const domain = createCollabDomain(set as unknown as StoreSet, get as StoreGet);

    const remoteSchema = makeSchema("remote-net");
    const remoteViewState: ViewState = { layout: {}, zoom: 1, pan: [0, 0] };

    domain.applyRemoteSchema(remoteSchema, remoteViewState, null);

    expect(storeState.refViewStates).toEqual({ "existing": { layout: {}, zoom: 1, pan: [0, 0] } });
  });

  it("setCollabStatus tracks connection and peer count", async () => {
    const { createCollabDomain } = await import("../../src/store/domain/collab");

    let storeState: Partial<NetStore> = {};
    const set = (updater: Partial<NetStore>) => {
      storeState = { ...storeState, ...updater };
    };
    const get = () => storeState as NetStore;

    const domain = createCollabDomain(set as unknown as StoreSet, get as StoreGet);

    domain.setCollabStatus(true, 3);
    expect(storeState.collabConnected).toBe(true);
    expect(storeState.collabPeerCount).toBe(3);

    domain.setCollabStatus(true, 0);
    expect(storeState.collabConnected).toBe(false);
    expect(storeState.collabPeerCount).toBe(0);

    domain.setCollabStatus(false, 0);
    expect(storeState.collabConnected).toBe(false);
  });
});
