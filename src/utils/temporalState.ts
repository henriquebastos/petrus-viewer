import type { NodeId, RuntimeState, StateEntry } from "../types";

/** Strip a `<netName>.` prefix from a dotted ID if present. */
function stripPrefix(id: string, prefix: string): NodeId {
  return (id.startsWith(prefix) ? id.slice(prefix.length) : id) as NodeId;
}

/** Strip the net-name prefix from all keys in a marking record. */
function stripMarking(marking: Record<string, number>, prefix: string): Record<NodeId, number> {
  const out: Record<NodeId, number> = {};
  for (const [k, v] of Object.entries(marking)) {
    out[stripPrefix(k, prefix)] = v;
  }
  return out;
}

/**
 * Normalize a RuntimeState by stripping the net-name prefix from all
 * place/transition IDs. Shared by the file importer and Temporal client.
 */
export function normalizeRuntimeState(rs: RuntimeState): RuntimeState {
  const netName = rs.history.net;
  const prefix = netName + ".";

  const states: StateEntry[] = (rs.history.states as StateEntry[]).map((entry) => ({
    ...entry,
    fired: entry.fired ? stripPrefix(entry.fired, prefix) : null,
    marking: stripMarking(entry.marking, prefix),
    enabled: entry.enabled?.map((id: string) => stripPrefix(id, prefix)) ?? [],
  }));

  return {
    terminal: rs.terminal,
    terminal_place: typeof rs.terminal_place === "string" ? stripPrefix(rs.terminal_place, prefix) : null,
    marking: stripMarking(rs.marking, prefix),
    history: {
      net: netName,
      net_version: rs.history.net_version,
      states,
      current: typeof rs.history.current === "number" ? rs.history.current : states.length - 1,
    },
  };
}

export function parseRuntimeState(raw: string): RuntimeState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Invalid JSON");
  }

  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("Expected a JSON object");
  }

  const obj = parsed as Record<string, unknown>;

  if (!obj.history || typeof obj.history !== "object") {
    throw new Error("Missing 'history' object");
  }

  const history = obj.history as Record<string, unknown>;

  if (!Array.isArray(history.states)) {
    throw new Error("Missing 'history.states' array");
  }

  if (typeof history.net !== "string") {
    throw new Error("Missing 'history.net' string");
  }

  if (!obj.marking || typeof obj.marking !== "object") {
    throw new Error("Missing 'marking' object");
  }

  return normalizeRuntimeState(obj as unknown as RuntimeState);
}
