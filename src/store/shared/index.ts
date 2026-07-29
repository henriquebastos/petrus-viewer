import type { StoreApi } from "zustand";
import type { ArcKind, NetFile, NetSchema, NetState, NodeId, PlaceInterface, RuntimeState, SessionData, StateEntry, ViewState } from "../../types";
import { walkSchema } from "../../utils/netpath";

export interface FiringAnimation {
  transitionId: NodeId;
  inputArcs: [NodeId, NodeId][];
  outputArcs: [NodeId, NodeId][];
}

export interface SelectedEdge {
  source: NodeId;
  target: NodeId;
  kind: ArcKind;
  weight: number;
  clickX?: number;
  clickY?: number;
  selectedWaypointIndex?: number;
}

export type Theme = "dark" | "catppuccin-mocha" | "catppuccin-macchiato" | "catppuccin-frappe" | "catppuccin-latte";

export interface NetStore {
  netSchema: NetSchema | null;
  viewState: ViewState;
  state: NetState | null;
  mode: "edit" | "replay" | "live";
  terminalPlace: NodeId | null;
  isTerminal: boolean;
  selectedEdge: SelectedEdge | null;
  selectedNodeIds: NodeId[];
  focusedSubnet: string;
  refViewStates: Record<string, ViewState>;
  fileHandle: FileSystemFileHandle | null;
  fileLoadGen: number;
  theme: Theme;
  temporalConnection: { host: string; namespace: string; queue: string; workflowId: string } | null;

  firingAnimation: FiringAnimation | null;

  /** True when connected to collab relay with at least one other peer */
  collabConnected: boolean;
  collabPeerCount: number;

  schemaHistory: NetSchema[];
  viewStateHistory: ViewState[];
  schemaHistoryCursor: number;

  setCollabStatus: (connected: boolean, peerCount: number) => void;
  applyRemoteSchema: (netSchema: NetSchema, viewState: ViewState, state: NetState | null, refViewStates?: Record<string, ViewState>) => void;
  setFocusedSubnet: (path: string) => void;
  loadNet: (schema: NetSchema) => void;
  loadFile: (file: NetFile, handle: FileSystemFileHandle | null, refViewStates?: Record<string, ViewState>) => void;
  restoreSession: (session: SessionData | null) => void;
  newNet: (name: string) => void;
  setMarking: (marking: Record<NodeId, number>) => void;
  addPlace: (id: NodeId, position: [number, number]) => void;
  addTransition: (id: NodeId, position: [number, number]) => void;
  addAnnotation: (id: string, position: [number, number]) => void;
  updateAnnotation: (id: string, text: string) => void;
  resizeAnnotation: (id: string, width: number) => void;
  deleteAnnotation: (id: string) => void;
  addRefSubnet: (subnetKey: string, resolvedSchema: NetSchema, position: [number, number], refViewState?: ViewState, nestedRefViewStates?: Record<string, ViewState>) => void;
  deleteRefSubnet: (subnetKey: string) => void;
  renameRefSubnet: (oldKey: string, newKey: string) => void;
  renameNode: (oldId: NodeId, newId: NodeId) => void;
  addArc: (source: NodeId, target: NodeId) => void;
  deleteArc: (source: NodeId, target: NodeId) => void;
  updateArc: (source: NodeId, target: NodeId, opts: { kind?: ArcKind; weight?: number }) => void;
  updateArcWaypoints: (source: NodeId, target: NodeId, waypoints: [number, number][]) => void;
  deleteNode: (id: NodeId) => void;
  updateLayout: (id: NodeId, position: [number, number]) => void;
  updateLayouts: (positions: Record<NodeId, [number, number]>) => void;
  commitLayout: () => void;
  reconnectArc: (oldSource: NodeId, oldTarget: NodeId, newSource: NodeId, newTarget: NodeId) => void;
  setSelectedNodeIds: (ids: NodeId[]) => void;
  setSelectedEdge: (edge: SelectedEdge | null) => void;
  setTransitionGuard: (id: NodeId, guard: string) => void;
  setTransitionHandler: (id: NodeId, handler: string | null) => void;
  setTransitionTimer: (id: NodeId, timer: boolean) => void;
  setPlaceInterface: (placeId: NodeId, iface: PlaceInterface | undefined) => void;
  setPlaceTokens: (placeId: NodeId, tokens: number) => void;
  fire: (transitionId: NodeId) => void;
  startFire: (transitionId: NodeId) => void;
  clearFiringAnimation: () => void;
  stepFirst: () => void;
  stepBack: () => void;
  stepForward: () => void;
  stepLast: () => void;
  loadState: (state: NetState) => void;
  loadRuntimeState: (rs: RuntimeState) => void;
  jumpToState: (index: number) => void;
  enterLive: (rs: RuntimeState, conn: { host: string; namespace: string; queue: string; workflowId: string }) => void;
  exitLive: () => void;
  appendLiveStates: (newEntries: StateEntry[], terminal: boolean, terminalPlace: NodeId | null) => void;
  exitReplay: () => void;
  setFileHandle: (handle: FileSystemFileHandle | null) => void;
  setTemporalConnection: (conn: { host: string; namespace: string; queue: string; workflowId: string } | null) => void;
  setTheme: (theme: Theme) => void;
  autoLayout: () => void;
  schemaUndo: () => void;
  schemaRedo: () => void;
  compressFile: () => void;
  focusNodeRequest: NodeId[] | null;
  requestFocusNodes: (ids: NodeId[] | null) => void;
  showShortcuts: boolean;
  toggleShortcuts: () => void;
  debugOverlay: boolean;
  toggleDebugOverlay: () => void;
  /** Set of ref subnet paths whose ports are expanded to show all recursive interface places */
  expandedRefNodes: Set<string>;
  toggleRefNodeExpanded: (id: string) => void;
}

export type StoreSet = StoreApi<NetStore>["setState"];
export type StoreGet = StoreApi<NetStore>["getState"];

export const THEME_KEY = "petrinet-viewer-theme";

export function applyTheme(theme: Theme): void {
  const el = document.documentElement;
  if (theme === "dark") {
    el.removeAttribute("data-theme");
  } else {
    el.setAttribute("data-theme", theme);
  }
}

export function loadTheme(themes: readonly Theme[]): Theme {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored && (themes as readonly string[]).includes(stored)) return stored as Theme;
  } catch {
    // ignore localStorage access errors
  }
  return "dark";
}

export function defaultViewState(): ViewState {
  return { layout: {}, zoom: 1, pan: [0, 0] };
}

function initialMarking(schema: NetSchema): Record<NodeId, number> {
  const { places } = walkSchema(schema);
  const marking: Record<NodeId, number> = {};
  for (const [id, def] of Object.entries(places)) {
    if (def.initial) marking[id as NodeId] = def.initial;
  }
  return marking;
}

export function initialState(schema: NetSchema): NetState {
  return {
    net: schema.name,
    states: [{ fired: null, marking: initialMarking(schema), context: {} }],
    current: 0,
  };
}

export function omitKey<T extends Record<string, unknown>, K extends keyof T>(
  obj: T,
  key: K,
): Omit<T, K> {
  const { [key]: omitted, ...rest } = obj;
  void omitted;
  return rest;
}

export function withHistory(
  prev: NetStore,
  result: Partial<NetStore>,
): Partial<NetStore> {
  // Skip history accumulation in collab mode — undo/redo is disabled
  if (prev.collabConnected) return result;

  const newSchema = (result.netSchema ?? prev.netSchema) as NetSchema | null;
  const newViewState = (result.viewState ?? prev.viewState) as ViewState;
  if (
    (newSchema && newSchema !== prev.netSchema) ||
    (newViewState && newViewState !== prev.viewState)
  ) {
    const schemaSnapshots = prev.schemaHistory.slice(0, prev.schemaHistoryCursor + 1);
    const schemaForHistory = newSchema ?? prev.netSchema;
    if (!schemaForHistory) return result;
    schemaSnapshots.push(structuredClone(schemaForHistory));
    const viewSnapshots = prev.viewStateHistory.slice(0, prev.schemaHistoryCursor + 1);
    viewSnapshots.push(structuredClone(newViewState));
    return {
      ...result,
      schemaHistory: schemaSnapshots,
      viewStateHistory: viewSnapshots,
      schemaHistoryCursor: schemaSnapshots.length - 1,
    };
  }
  return result;
}
