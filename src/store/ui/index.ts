import { applyTheme, THEME_KEY } from "../shared";
import type { NetStore, StoreGet, StoreSet } from "../shared";

type UiDomain = Pick<
  NetStore,
  "setFocusedSubnet" | "setSelectedNodeIds" | "setSelectedEdge" | "setFileHandle" | "setTemporalConnection" | "setTheme" | "toggleShortcuts" | "requestFocusNodes" | "toggleRefNodeExpanded" | "toggleDebugOverlay"
>;

export function createUiDomain(set: StoreSet, _get: StoreGet): UiDomain {
  void _get;
  return {
    setFocusedSubnet: (path) => set({ focusedSubnet: path }),

    setSelectedNodeIds: (ids) => set({ selectedNodeIds: ids }),

    setSelectedEdge: (edge) => set({ selectedEdge: edge }),

    setFileHandle: (handle) => set({ fileHandle: handle }),

    setTemporalConnection: (conn) => set({ temporalConnection: conn }),

    setTheme: (theme) => {
      applyTheme(theme);
      try {
        localStorage.setItem(THEME_KEY, theme);
      } catch {
        // ignore localStorage access errors
      }
      set({ theme });
    },

    toggleShortcuts: () => set((s) => ({ showShortcuts: !s.showShortcuts })),

    requestFocusNodes: (ids) => set({ focusNodeRequest: ids }),

    toggleRefNodeExpanded: (id) => set((s) => {
      const next = new Set(s.expandedRefNodes);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { expandedRefNodes: next };
    }),

    toggleDebugOverlay: () => set((s) => ({ debugOverlay: !s.debugOverlay })),

  };
}
