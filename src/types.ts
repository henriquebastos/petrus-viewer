// ── Branded Node ID ────────────────────────────────────────────────

export type NodeId = string & { readonly __brand: "NodeId" };

// ── Net Definition Schema ──────────────────────────────────────────

export type PlaceInterface = "input" | "output" | "control" | "awaiting";

export interface PlaceDef {
  initial?: number;
  label?: string;
  interface?: PlaceInterface;
  metadata?: Record<string, unknown>;
}

export interface TransitionDef {
  handler?: string;
  guard?: string;
  label?: string;
  metadata?: Record<string, unknown>;
}

export type ArcKind = "normal" | "inhibitor" | "read";

export interface ArcDef {
  source: NodeId;
  target: NodeId;
  weight?: number;
  kind?: ArcKind;
  metadata?: Record<string, unknown> | null;
}

export interface NetSchema {
  name: string;
  version?: string | null;
  metadata?: Record<string, unknown>;
  places: Record<NodeId, PlaceDef>;
  transitions: Record<NodeId, TransitionDef>;
  arcs: ArcDef[];
  subnets: Record<string, NetSchema>;
  ref?: string;
}

// ── View State ────────────────────────────────────────────────────

export interface AnnotationDef {
  text: string;
  width?: number;
}

export interface ViewState {
  layout: Record<NodeId, [number, number]>;
  zoom?: number;
  pan?: [number, number];
  annotations?: Record<string, AnnotationDef>;
  arcWaypoints?: Record<string, [number, number][]>;
}

// ── Runtime State Schema ───────────────────────────────────────────

export interface StateEntry {
  fired: NodeId | null;
  marking: Record<NodeId, number>;
  consumed?: Record<string, unknown>;
  produced?: Record<string, unknown>;
  context: Record<string, unknown>;
  enabled?: NodeId[];
  ts?: string;
}

export interface NetState {
  net: string;
  net_version?: string | null;
  states: StateEntry[];
  current: number;
}

// ── Temporal Runtime State ────────────────────────────────────────

export interface RuntimeState {
  terminal: boolean;
  terminal_place: NodeId | null;
  marking: Record<NodeId, number>;
  history: NetState;
}

// ── File Format ───────────────────────────────────────────────────

export interface NetFile {
  fileVersion: "2";
  netSchema: NetSchema;
  viewState: ViewState | null;
}

// ── Session Data (stored in IndexedDB, not in file) ──────────────

export interface SessionData {
  schemaHistory: NetSchema[];
  schemaHistoryCursor: number;
  viewStateHistory: ViewState[];
  state: NetState | null;
}

// ── V2 Flat File Format ──────────────────────────────────────────

/** A flat arc entry. Only non-default kind/weight fields are included. */
export interface FlatArc {
  source: string;
  target: string;
  kind?: ArcKind;
  weight?: number;
  metadata?: Record<string, unknown> | null;
}

/** A ref-subnet mount point. */
export interface RefEntry {
  ref: string;
}

/** V2 flat net file — all paths are absolute dot-separated strings. */
export interface FlatNetFile {
  fileVersion: "2";
  net: string;
  arcs: FlatArc[];
  places: Record<string, PlaceDef>;
  transitions: Record<string, TransitionDef>;
  refs?: Record<string, RefEntry>;
  viewState: ViewState | null;
}

/** A saved state file. */
export interface SavedState {
  name: string;
  net: string;
  marking: Record<string, number>;
  context: Record<string, unknown>;
}
