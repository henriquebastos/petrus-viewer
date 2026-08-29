/**
 * Agent store adapter — maps the real Zustand NetStore to AgentHostOptions.
 *
 * createAgentAdapter(storeApi) returns AgentHostOptions with:
 *   - getStore() → AgentStoreSnapshot from live Zustand state
 *   - executeMutations → executeMutationBatch() with real store actions
 *   - executeSimulation → simulation commands against real store
 *   - importTrace → Temporal trace import via real store
 */

import type { StoreApi } from "zustand";
import type { NodeId } from "../types";
import type { NetStore } from "../store/shared";
import type {
  AgentHostOptions,
  AgentStoreSnapshot,
  FileExporter,
  FileOpener,
  MutationExecutor,
  SimulationExecutor,
  TraceImporter,
} from "./host";
import type { AgentMode } from "./protocol";
import { executeMutationBatch, type MutationStoreActions } from "./mutationExecutor";
import type { RuntimeState } from "../types";
import { normalizeRuntimeState } from "../utils/temporalState";
import { parseNetFile, resolveNetFileRefs, serializeNetFile } from "../utils/fileIO";
import { snapshotToFile } from "../store/app/session";

/**
 * Create AgentHostOptions from a Zustand store API.
 */
export function createAgentAdapter(storeApi: StoreApi<NetStore>): AgentHostOptions {
  const getStore = (): AgentStoreSnapshot => {
    const s = storeApi.getState();
    return {
      mode: s.mode as AgentMode,
      netSchema: s.netSchema,
      viewState: s.viewState,
      state: s.state,
      selectedNodeIds: s.selectedNodeIds,
      selectedEdge: s.selectedEdge,
      focusedSubnet: s.focusedSubnet,
      refViewStates: s.refViewStates as Record<string, unknown>,
      terminalPlace: s.terminalPlace,
      isTerminal: s.isTerminal,
    };
  };

  const executeMutations: MutationExecutor = (operations) => {
    const s = storeApi.getState();
    const storeActions: MutationStoreActions = {
      addPlace: s.addPlace,
      addTransition: s.addTransition,
      addArc: s.addArc,
      updateArc: s.updateArc,
      deleteArc: s.deleteArc,
      deleteNode: s.deleteNode,
      renameNode: s.renameNode,
      updateLayouts: s.updateLayouts,
      commitLayout: s.commitLayout,
      setPlaceTokens: s.setPlaceTokens,
      autoLayout: s.autoLayout,
      requestFocusNodes: s.requestFocusNodes,
      setFocusedSubnet: s.setFocusedSubnet,
      setTransitionGuard: s.setTransitionGuard,
      setTransitionHandler: s.setTransitionHandler,
      setTransitionTimer: s.setTransitionTimer,
      setPlaceInterface: s.setPlaceInterface,
    };
    executeMutationBatch(operations, storeActions);
    return true;
  };

  const executeSimulation: SimulationExecutor = (command) => {
    const s = storeApi.getState();
    switch (command.kind) {
      case "step-forward": {
        s.stepForward();
        return { currentStateIndex: storeApi.getState().state?.current ?? null };
      }
      case "step-back": {
        s.stepBack();
        return { currentStateIndex: storeApi.getState().state?.current ?? null };
      }
      case "fire-transition": {
        s.fire(command.transitionId as NodeId);
        return { currentStateIndex: storeApi.getState().state?.current ?? null };
      }
      case "load-scenario": {
        const marking: Record<NodeId, number> = {};
        for (const [k, v] of Object.entries(command.marking)) {
          marking[k as NodeId] = v;
        }
        s.setMarking(marking);
        return { currentStateIndex: storeApi.getState().state?.current ?? null };
      }
      default: {
        throw new Error(`Unknown simulation command kind: ${(command as { kind: string }).kind}`);
      }
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const importTrace: TraceImporter = (runtimeState, _opts) => {
    const normalized = normalizeRuntimeState(runtimeState as RuntimeState);
    const s = storeApi.getState();
    s.loadRuntimeState(normalized);
    return { importedStates: normalized.history?.states?.length ?? 0 };
  };

  const executeUndo = () => {
    storeApi.getState().schemaUndo();
  };

  const executeRedo = () => {
    storeApi.getState().schemaRedo();
  };

  const openFile: FileOpener = async (content, filePath) => {
    const file = parseNetFile(content);

    if (!filePath) {
      storeApi.getState().loadFile(file, null);
      return;
    }

    const { file: resolved, refViewStates } = await resolveNetFileRefs(
      file,
      `file://${filePath}`,
    );

    storeApi.getState().loadFile(resolved, null, refViewStates);
  };

  const exportFile: FileExporter = () => {
    const file = snapshotToFile(storeApi.getState());
    if (!file) throw new Error("No net is loaded");
    return {
      content: serializeNetFile(file),
      suggestedName: `${file.netSchema.name}.json`,
    };
  };

  return {
    getStore,
    executeMutations,
    executeSimulation,
    importTrace,
    executeUndo,
    executeRedo,
    openFile,
    exportFile,
  };
}
