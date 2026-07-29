import type {
  ArcDef,
  FlatArc,
  FlatNetFile,
  NetFile,
  NetSchema,
  NetState,
  RefEntry,
  SavedState,
} from "../types";
import { walkSchema } from "./netpath";

export const FLAT_NET_KEY_ORDER = ["fileVersion", "net", "arcs", "places", "transitions", "refs", "viewState"];

// ── Collect ref-subnets recursively ─────────────────────────────

function collectRefs(schema: NetSchema, prefix: string): Record<string, RefEntry> {
  const refs: Record<string, RefEntry> = {};
  for (const [key, sub] of Object.entries(schema.subnets ?? {})) {
    const absKey = prefix ? `${prefix}.${key}` : key;
    if (sub.ref) {
      refs[absKey] = { ref: sub.ref };
    } else {
      Object.assign(refs, collectRefs(sub, absKey));
    }
  }
  return refs;
}

// ── Convert arc array to sorted list ────────────────────────────

function arcsToList(arcs: ArcDef[]): FlatArc[] {
  return arcs
    .map((arc) => {
      const entry: FlatArc = { source: arc.source, target: arc.target };
      if (arc.kind && arc.kind !== "normal") entry.kind = arc.kind;
      if (arc.weight != null && arc.weight !== 1) entry.weight = arc.weight;
      if (arc.metadata) entry.metadata = arc.metadata;
      return entry;
    })
    .sort((a, b) => {
      const sc = a.source.localeCompare(b.source);
      return sc !== 0 ? sc : a.target.localeCompare(b.target);
    });
}

// ── Sort an object's entries alphabetically by key ──────────────

function sortByKey<T>(obj: Record<string, T>): Record<string, T> {
  const sorted: Record<string, T> = {};
  for (const key of Object.keys(obj).sort()) {
    sorted[key] = obj[key];
  }
  return sorted;
}

// ── Build flat net from a NetFile ───────────────────────────────

/** Remove ref-subnet stubs entirely so walkSchema doesn't recurse into them. */
function removeRefSubnets(schema: NetSchema): NetSchema {
  const entries = Object.entries(schema.subnets ?? {});
  if (entries.length === 0) return schema;

  const subnets: Record<string, NetSchema> = {};
  for (const [key, sub] of entries) {
    if (sub.ref) continue; // skip ref stubs
    subnets[key] = removeRefSubnets(sub);
  }
  return { ...schema, subnets };
}

export function buildFlatNet(file: NetFile): FlatNetFile {
  const schema = removeRefSubnets(file.netSchema);
  const netName = schema.name;
  const walked = walkSchema(schema); // no prefix — paths are relative

  const refs = collectRefs(file.netSchema, ""); // no prefix

  const viewState = file.viewState
    ? {
        layout: sortByKey(file.viewState.layout),
        arcWaypoints: file.viewState.arcWaypoints ? sortByKey(file.viewState.arcWaypoints) : undefined,
        annotations: file.viewState.annotations ? sortByKey(file.viewState.annotations) : undefined,
      }
    : null;

  return {
    fileVersion: "2",
    net: netName,
    arcs: arcsToList(walked.arcs),
    places: sortByKey(walked.places),
    transitions: sortByKey(walked.transitions),
    refs: Object.keys(refs).length > 0 ? sortByKey(refs) : undefined,
    viewState,
  };
}

// ── Build a saved state file ────────────────────────────────────

export function buildSavedState(
  name: string,
  netName: string,
  state: NetState,
): SavedState {
  const marking: Record<string, number> = {};
  if (state.states.length > 0) {
    const entry = state.states[state.current] ?? state.states[0];
    for (const [key, val] of Object.entries(entry.marking)) {
      marking[key] = val;
    }
  }
  return {
    name,
    net: netName,
    marking: sortByKey(marking),
    context: state.states.length > 0
      ? (state.states[state.current] ?? state.states[0]).context
      : {},
  };
}
