/**
 * Tests for BridgeStoreAdapter — maps Zustand NetStore to AgentHostOptions.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { StoreApi } from "zustand";
import type { NetStore } from "../src/store/shared";
import { createAgentAdapter } from "../src/agent/storeAdapter";
import type { SimulationCommand, MutationOperation } from "../src/agent/protocol";

/** Minimal mock store state satisfying NetStore for getState(). */
function createMockState() {
  const calls: Record<string, unknown[][]> = {};
  function fn(name: string) {
    calls[name] = [];
    return (...args: unknown[]) => { calls[name].push(args); };
  }
  const state = {
    mode: "edit",
    netSchema: { name: "test-net", places: [], transitions: [], arcs: [], subnets: {} },
    viewState: { layout: {}, zoom: 1, pan: [0, 0], annotations: {}, arcWaypoints: {} },
    state: null,
    selectedNodeIds: ["p1"],
    selectedEdge: null,
    focusedSubnet: "",
    refViewStates: {},
    terminalPlace: null,
    isTerminal: false,
    addPlace: fn("addPlace"),
    addTransition: fn("addTransition"),
    addArc: fn("addArc"),
    updateArc: fn("updateArc"),
    deleteArc: fn("deleteArc"),
    deleteNode: fn("deleteNode"),
    renameNode: fn("renameNode"),
    updateLayouts: fn("updateLayouts"),
    commitLayout: fn("commitLayout"),
    setPlaceTokens: fn("setPlaceTokens"),
    autoLayout: fn("autoLayout"),
    requestFocusNodes: fn("requestFocusNodes"),
    setFocusedSubnet: fn("setFocusedSubnet"),
    stepForward: fn("stepForward"),
    stepBack: fn("stepBack"),
    stepFirst: fn("stepFirst"),
    stepLast: fn("stepLast"),
    fire: fn("fire"),
    setMarking: fn("setMarking"),
    loadRuntimeState: fn("loadRuntimeState"),
  } as unknown as NetStore;
  return { state, calls };
}

function createMockStoreApi(state: NetStore): StoreApi<NetStore> {
  return {
    getState: () => state,
    setState: () => {},
    subscribe: () => () => {},
    getInitialState: () => state,
  } as unknown as StoreApi<NetStore>;
}

describe("createAgentAdapter", () => {
  let mockState: NetStore;
  let calls: Record<string, unknown[][]>;
  let storeApi: StoreApi<NetStore>;
  let adapter: ReturnType<typeof createAgentAdapter>;

  beforeEach(() => {
    const mock = createMockState();
    mockState = mock.state;
    calls = mock.calls;
    storeApi = createMockStoreApi(mockState);
    adapter = createAgentAdapter(storeApi);
  });

  describe("getStore", () => {
    it("returns a AgentStoreSnapshot from Zustand state", () => {
      const snap = adapter.getStore();
      assert.equal(snap.mode, "edit");
      assert.deepEqual(snap.netSchema, (mockState as unknown as Record<string, unknown>).netSchema);
      assert.equal(snap.state, null);
      assert.deepEqual(snap.selectedNodeIds, ["p1"]);
      assert.equal(snap.selectedEdge, null);
      assert.equal(snap.focusedSubnet, "");
      assert.equal(snap.terminalPlace, null);
      assert.equal(snap.isTerminal, false);
    });

    it("reflects mode changes", () => {
      (mockState as unknown as Record<string, unknown>).mode = "replay";
      const snap = adapter.getStore();
      assert.equal(snap.mode, "replay");
    });
  });

  describe("executeMutations", () => {
    it("delegates add-place to store actions", () => {
      const ops: MutationOperation[] = [
        { kind: "add-place", nodeId: "p2", position: { x: 100, y: 200 } },
      ];
      const result = adapter.executeMutations!(ops);
      assert.equal(result, true);
      assert.equal(calls.addPlace.length, 1);
      assert.deepEqual(calls.addPlace[0], ["p2", [100, 200]]);
    });

    it("delegates add-transition to store actions", () => {
      const ops: MutationOperation[] = [
        { kind: "add-transition", nodeId: "t1", position: { x: 50, y: 75 } },
      ];
      adapter.executeMutations!(ops);
      assert.equal(calls.addTransition.length, 1);
      assert.deepEqual(calls.addTransition[0], ["t1", [50, 75]]);
    });

    it("delegates add-arc with kind and weight", () => {
      const ops: MutationOperation[] = [
        { kind: "add-arc", source: "p1", target: "t1", arcKind: "inhibitor", weight: 2 },
      ];
      adapter.executeMutations!(ops);
      assert.equal(calls.addArc.length, 1);
      assert.deepEqual(calls.addArc[0], ["p1", "t1"]);
      assert.equal(calls.updateArc.length, 1);
      assert.deepEqual(calls.updateArc[0], ["p1", "t1", { kind: "inhibitor", weight: 2 }]);
    });

    it("delegates move-nodes to updateLayouts + commitLayout", () => {
      const ops: MutationOperation[] = [
        { kind: "move-nodes", positions: { p1: { x: 10, y: 20 }, t1: { x: 30, y: 40 } } },
      ];
      adapter.executeMutations!(ops);
      assert.equal(calls.updateLayouts.length, 1);
      assert.deepEqual(calls.updateLayouts[0], [{ p1: [10, 20], t1: [30, 40] }]);
      assert.equal(calls.commitLayout.length, 1);
    });
  });

  describe("executeSimulation", () => {
    it("handles step-forward", () => {
      const cmd: SimulationCommand = { kind: "step-forward" };
      const result = adapter.executeSimulation!(cmd);
      assert.equal(calls.stepForward.length, 1);
      assert.ok("currentStateIndex" in result);
    });

    it("handles step-back", () => {
      adapter.executeSimulation!({ kind: "step-back" });
      assert.equal(calls.stepBack.length, 1);
    });

    it("handles fire-transition", () => {
      adapter.executeSimulation!({ kind: "fire-transition", transitionId: "t1" });
      assert.equal(calls.fire.length, 1);
      assert.deepEqual(calls.fire[0], ["t1"]);
    });

    it("handles load-scenario", () => {
      adapter.executeSimulation!({ kind: "load-scenario", marking: { p1: 3, p2: 1 } });
      assert.equal(calls.setMarking.length, 1);
      assert.deepEqual(calls.setMarking[0], [{ p1: 3, p2: 1 }]);
    });

    it("throws on unknown command kind", () => {
      assert.throws(
        () => adapter.executeSimulation!({ kind: "unknown" } as unknown as SimulationCommand),
        /Unknown simulation command/,
      );
    });
  });

  describe("importTrace", () => {
    it("delegates to loadRuntimeState", () => {
      const fakeTrace = {
        terminal: false,
        terminal_place: null,
        marking: {},
        history: { net: "test", states: [{ marking: {} }], current: 0 },
      };
      adapter.importTrace!(fakeTrace, { workflowId: "wf1" });
      assert.equal(calls.loadRuntimeState.length, 1);
    });
  });

  describe("exportFile", () => {
    it("serializes the current net in the UI file format", async () => {
      const result = await adapter.exportFile!();

      assert.equal(result.suggestedName, "test-net.json");
      assert.deepEqual(JSON.parse(result.content), {
        fileVersion: "2",
        net: "test-net",
        arcs: [],
        places: {},
        transitions: {},
        viewState: { layout: {}, arcWaypoints: {}, annotations: {} },
      });
    });
  });
});

describe("createAgentAdapter openFile", () => {
  it("adapter provides an openFile callback", () => {
    const mock = createMockState();
    // Add loadFile to mock
    (mock.state as unknown as Record<string, unknown>).loadFile = (...args: unknown[]) => {
      mock.calls.loadFile = mock.calls.loadFile || [];
      mock.calls.loadFile.push(args);
    };
    const storeApi = createMockStoreApi(mock.state);
    const adapter = createAgentAdapter(storeApi);
    assert.ok(adapter.openFile, "adapter should have openFile");
    assert.equal(typeof adapter.openFile, "function");
  });

  it("openFile parses content and calls loadFile on the store", async () => {
    const mock = createMockState();
    const loadFileCalls: unknown[][] = [];
    (mock.state as unknown as Record<string, unknown>).loadFile = (...args: unknown[]) => {
      loadFileCalls.push(args);
    };
    const storeApi = createMockStoreApi(mock.state);
    const adapter = createAgentAdapter(storeApi);

    const content = JSON.stringify({
      fileVersion: "2",
      net: "adapter-net",
      arcs: [{ source: "p1", target: "t1" }],
      places: { p1: { initial: 1 } },
      transitions: { t1: {} },
      viewState: { layout: { p1: [0, 0], t1: [100, 0] } },
    });

    await adapter.openFile!(content);
    assert.equal(loadFileCalls.length, 1, "loadFile should be called once");
    const loadedFile = loadFileCalls[0][0] as { netSchema: { name: string } };
    assert.equal(loadedFile.netSchema.name, "adapter-net");
  });
});
