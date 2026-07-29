import { create } from "zustand";
import { attachAutoSave } from "./app/session";
import { createRuntimeDomain } from "./domain/runtime";
import { createSchemaDomain } from "./domain/schema";
import { applyTheme, defaultViewState, loadTheme } from "./shared";
import type { NetStore, Theme } from "./shared";
import { createUiDomain } from "./ui";
import { createCollabDomain } from "./domain/collab";

export type { FiringAnimation, SelectedEdge, NetStore, Theme } from "./shared";

export const THEMES = ["dark", "catppuccin-mocha", "catppuccin-macchiato", "catppuccin-frappe", "catppuccin-latte"] as const;

export const THEME_LABELS: Record<Theme, string> = {
  dark: "Dark",
  "catppuccin-mocha": "Mocha",
  "catppuccin-macchiato": "Macchiato",
  "catppuccin-frappe": "Frappé",
  "catppuccin-latte": "Latte",
};

export const useNetStore = create<NetStore>((set, get) => ({
  netSchema: null,
  viewState: defaultViewState(),
  state: null,
  mode: "edit",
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
  theme: loadTheme(THEMES),
  schemaHistory: [],
  viewStateHistory: [],
  schemaHistoryCursor: -1,
  focusNodeRequest: null,
  showShortcuts: false,
  debugOverlay: false,
  expandedRefNodes: new Set<string>(),

  ...createSchemaDomain(set, get),
  ...createRuntimeDomain(set, get),
  ...createUiDomain(set, get),
  ...createCollabDomain(set, get),
}));

applyTheme(useNetStore.getState().theme);
attachAutoSave(useNetStore);
