import type { NodeId } from "../../../types";
import { computeEnabled } from "../../../utils/computeEnabled";
import { fireTransition as fireTransitionUtil } from "../../../utils/fireTransition";
import { walkSchema } from "../../../utils/netpath";
import { queryWorkflowState } from "../../../utils/temporalClient";
import { initialState } from "../../shared";
import type { NetStore, StoreGet, StoreSet } from "../../shared";

let liveAutoPlayTimer: ReturnType<typeof setInterval> | null = null;
let livePollTimer: ReturnType<typeof setInterval> | null = null;

export function clearLiveTimers(): void {
  if (liveAutoPlayTimer) { clearInterval(liveAutoPlayTimer); liveAutoPlayTimer = null; }
  if (livePollTimer) { clearInterval(livePollTimer); livePollTimer = null; }
}

type RuntimeDomain = Pick<
  NetStore,
  | "setMarking"
  | "setPlaceTokens"
  | "fire"
  | "startFire"
  | "clearFiringAnimation"
  | "stepFirst"
  | "stepBack"
  | "stepForward"
  | "stepLast"
  | "loadState"
  | "jumpToState"
  | "loadRuntimeState"
  | "enterLive"
  | "exitLive"
  | "appendLiveStates"
  | "exitReplay"
>;

export function createRuntimeDomain(set: StoreSet, get: StoreGet): RuntimeDomain {
  return {
    setMarking: (marking) =>
      set((prev) => {
        if (!prev.state) return prev;
        const states = [...prev.state.states];
        states[prev.state.current] = { ...states[prev.state.current], enabled: [], marking };
        return { state: { ...prev.state, states } };
      }),

    setPlaceTokens: (placeId, tokens) =>
      set((prev) => {
        if (!prev.state) return prev;
        const entry = prev.state.states[prev.state.current];
        if (!entry) return prev;
        const newMarking = { ...entry.marking };
        if (tokens <= 0) {
          delete newMarking[placeId];
        } else {
          newMarking[placeId] = tokens;
        }
        const states = prev.state.states.slice(0, prev.state.current + 1);
        states[prev.state.current] = { ...entry, enabled: [], marking: newMarking };
        return { state: { ...prev.state, states, current: states.length - 1 } };
      }),

    fire: (transitionId) =>
      set((prev) => {
        if (!prev.netSchema || !prev.state) return prev;
        const entry = prev.state.states[prev.state.current];
        if (!entry) return prev;
        const newMarking = fireTransitionUtil(prev.netSchema, entry.marking, transitionId);
        if (!newMarking) return prev;
        const enabled = [...computeEnabled(prev.netSchema, newMarking)];
        const states = prev.state.states.slice(0, prev.state.current + 1);
        states.push({
          fired: transitionId,
          marking: newMarking,
          context: {},
          enabled,
          ts: new Date().toISOString(),
        });
        return { state: { ...prev.state, states, current: states.length - 1 } };
      }),

    startFire: (transitionId) => {
      const s = get();
      if (s.firingAnimation || !s.netSchema) return;
      const { places, arcs } = walkSchema(s.netSchema);
      const inputArcs: [NodeId, NodeId][] = [];
      const outputArcs: [NodeId, NodeId][] = [];
      for (const arc of arcs) {
        const kind = arc.kind ?? "normal";
        if (arc.target === transitionId && arc.source in places && kind === "normal") {
          inputArcs.push([arc.source, arc.target]);
        }
        if (arc.source === transitionId && arc.target in places) {
          outputArcs.push([arc.source, arc.target]);
        }
      }
      set({ firingAnimation: { transitionId, inputArcs, outputArcs } });
      setTimeout(() => {
        get().fire(transitionId);
        get().clearFiringAnimation();
      }, 300);
    },

    clearFiringAnimation: () => set({ firingAnimation: null }),

    stepFirst: () =>
      set((prev) => {
        if (!prev.state || prev.state.current <= 0) return prev;
        return { state: { ...prev.state, current: 0 } };
      }),

    stepBack: () =>
      set((prev) => {
        if (!prev.state || prev.state.current <= 0) return prev;
        return { state: { ...prev.state, current: prev.state.current - 1 } };
      }),

    stepForward: () => {
      const s = get();
      if (!s.state || !s.netSchema || s.state.current >= s.state.states.length - 1) return;
      const nextEntry = s.state.states[s.state.current + 1];
      const transitionId = nextEntry?.fired;
      if (!transitionId || s.firingAnimation) {
        set((prev) => {
          if (!prev.state || prev.state.current >= prev.state.states.length - 1) return prev;
          return { state: { ...prev.state, current: prev.state.current + 1 } };
        });
        return;
      }
      const { places, arcs } = walkSchema(s.netSchema);
      const inputArcs: [NodeId, NodeId][] = [];
      const outputArcs: [NodeId, NodeId][] = [];
      for (const arc of arcs) {
        const kind = arc.kind ?? "normal";
        if (arc.target === transitionId && arc.source in places && kind === "normal") {
          inputArcs.push([arc.source, arc.target]);
        }
        if (arc.source === transitionId && arc.target in places) {
          outputArcs.push([arc.source, arc.target]);
        }
      }
      set({ firingAnimation: { transitionId, inputArcs, outputArcs } });
      setTimeout(() => {
        set((prev) => {
          if (!prev.state || prev.state.current >= prev.state.states.length - 1) return prev;
          return { state: { ...prev.state, current: prev.state.current + 1 } };
        });
        get().clearFiringAnimation();
      }, 300);
    },

    stepLast: () =>
      set((prev) => {
        if (!prev.state || prev.state.current >= prev.state.states.length - 1) return prev;
        return { state: { ...prev.state, current: prev.state.states.length - 1 } };
      }),

    jumpToState: (index) =>
      set((prev) => {
        if (!prev.state) return prev;
        const clamped = Math.max(0, Math.min(index, prev.state.states.length - 1));
        return { state: { ...prev.state, current: clamped } };
      }),

    loadState: (state) => set({ state }),

    loadRuntimeState: (rs) =>
      set((prev) => {
        if (!prev.netSchema) return prev;
        return {
          state: rs.history,
          mode: "replay",
          isTerminal: rs.terminal,
          terminalPlace: rs.terminal_place,
        };
      }),

    enterLive: (rs, conn) => {
      clearLiveTimers();
      set((prev) => {
        if (!prev.netSchema) return prev;
        return {
          state: rs.history ? { ...rs.history, current: 0 } : null,
          mode: "live",
          temporalConnection: conn,
          isTerminal: rs.terminal,
          terminalPlace: rs.terminal_place,
        };
      });

      liveAutoPlayTimer = setInterval(() => {
        const s = get();
        if (!s.state || s.firingAnimation) return;
        if (s.state.current < s.state.states.length - 1) {
          s.stepForward();
        } else if (s.isTerminal) {
          get().exitLive();
        }
      }, 350);

      livePollTimer = setInterval(async () => {
        const s = get();
        if (!s.temporalConnection) return;
        try {
          const rs = await queryWorkflowState(
            s.temporalConnection.host,
            s.temporalConnection.namespace,
            s.temporalConnection.workflowId,
          );
          const currentLen = s.state?.states.length ?? 0;
          const newEntries = rs.history.states.slice(currentLen);
          if (newEntries.length > 0) {
            get().appendLiveStates(newEntries, rs.terminal, rs.terminal_place);
          } else if (rs.terminal) {
            get().appendLiveStates([], rs.terminal, rs.terminal_place);
          }
        } catch {
          // silently ignore poll errors
        }
      }, 2000);
    },

    exitLive: () => {
      clearLiveTimers();
      set((prev) => {
        if (!prev.state) return { mode: "replay" };
        return {
          mode: "replay",
          state: { ...prev.state, current: prev.state.states.length - 1 },
        };
      });
    },

    appendLiveStates: (newEntries, terminal, terminalPlace) =>
      set((prev) => {
        if (!prev.state) return prev;
        const states = newEntries.length > 0
          ? [...prev.state.states, ...newEntries]
          : prev.state.states;
        const result: Partial<NetStore> = {
          state: { ...prev.state, states },
          isTerminal: terminal,
          terminalPlace,
        };
        if (terminal && livePollTimer) {
          clearInterval(livePollTimer);
          livePollTimer = null;
        }
        return result;
      }),

    exitReplay: () =>
      set((prev) => {
        if (!prev.netSchema) return prev;
        return {
          state: initialState(prev.netSchema),
          mode: "edit",
          isTerminal: false,
          terminalPlace: null,
        };
      }),
  };
}
