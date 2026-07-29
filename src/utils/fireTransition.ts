import type { ArcKind, NetSchema, NodeId } from "../types";
import { walkSchema } from "./netpath";

/**
 * Fires a transition and returns the new marking.
 * Returns null if the transition is not enabled.
 *
 * - normal input arcs: consume `weight` tokens from source place
 * - inhibitor input arcs: no consumption (gate only)
 * - read input arcs: no consumption (gate only)
 * - output arcs (transition→place): produce `weight` tokens on target place
 */
export function fireTransition(
  schema: NetSchema,
  marking: Record<NodeId, number>,
  transitionId: NodeId
): Record<NodeId, number> | null {
  const { places, transitions, arcs } = walkSchema(schema);
  if (!(transitionId in transitions)) return null;

  const newMarking = { ...marking };

  // First pass: check enablement and collect consumptions
  const consumptions: { place: NodeId; amount: number }[] = [];
  const productions: { place: NodeId; amount: number }[] = [];

  for (const arc of arcs) {
    const { source, target } = arc;
    const weight = arc.weight ?? 1;
    const kind: ArcKind = arc.kind ?? "normal";

    // Input arc: place → transition
    if (target === transitionId && source in places) {
      const tokens = newMarking[source] ?? 0;

      if (kind === "inhibitor") {
        if (tokens >= weight) return null; // blocked
      } else {
        // normal or read: require sufficient tokens
        if (tokens < weight) return null; // not enabled
        if (kind === "normal") {
          consumptions.push({ place: source, amount: weight });
        }
        // read arcs don't consume
      }
    }

    // Output arc: transition → place
    if (source === transitionId && target in places) {
      productions.push({ place: target, amount: weight });
    }
  }

  // Apply consumptions
  for (const { place, amount } of consumptions) {
    newMarking[place] = (newMarking[place] ?? 0) - amount;
    if (newMarking[place] <= 0) delete newMarking[place];
  }

  // Apply productions
  for (const { place, amount } of productions) {
    newMarking[place] = (newMarking[place] ?? 0) + amount;
  }

  return newMarking;
}
