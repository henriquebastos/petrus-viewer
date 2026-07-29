import type { ArcKind, NetSchema, NodeId } from "../types";
import { walkSchema } from "./netpath";

/**
 * Computes which transitions are enabled given the current marking.
 * A transition is enabled when all input arc conditions are satisfied:
 *   - normal: place tokens >= arc weight
 *   - inhibitor: place tokens < arc weight
 *   - read: place tokens >= arc weight
 */
export function computeEnabled(
  schema: NetSchema,
  marking: Record<NodeId, number>
): Set<NodeId> {
  const { places, transitions, arcs } = walkSchema(schema);
  const enabled = new Set<NodeId>(Object.keys(transitions) as NodeId[]);

  for (const arc of arcs) {
    const { source, target } = arc;

    // Only input arcs (place → transition) affect enablement
    if (!(source in places) || !(target in transitions)) continue;

    const weight = arc.weight ?? 1;
    const kind: ArcKind = arc.kind ?? "normal";
    const tokens = marking[source] ?? 0;

    if (kind === "inhibitor") {
      if (tokens >= weight) enabled.delete(target);
    } else {
      // normal and read both require sufficient tokens
      if (tokens < weight) enabled.delete(target);
    }
  }

  return enabled;
}
