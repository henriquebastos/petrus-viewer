/**
 * Compute the set of node IDs affected by a batch of mutation operations.
 * Used for preview highlighting and undo scope reasoning.
 */

import type { MutationOperation } from "./protocol";

/**
 * Returns a list of unique node IDs that would be created, modified, or deleted
 * by the given operations. Useful for UI highlighting of affected elements.
 */
export function getAffectedNodeIds(operations: MutationOperation[]): string[] {
  const ids = new Set<string>();

  for (const op of operations) {
    switch (op.kind) {
      case "add-place":
        ids.add(op.nodeId);
        break;
      case "add-transition":
        ids.add(op.nodeId);
        break;
      case "add-arc":
        ids.add(op.source);
        ids.add(op.target);
        break;
      case "move-nodes":
        for (const nodeId of Object.keys(op.positions)) {
          ids.add(nodeId);
        }
        break;
      case "rename-node":
        ids.add(op.nodeId);
        ids.add(op.nextNodeId);
        break;
      case "delete-selection":
        for (const nodeId of op.nodeIds) {
          ids.add(nodeId);
        }
        if (op.edge) {
          ids.add(op.edge.source);
          ids.add(op.edge.target);
        }
        break;
      case "focus-nodes":
        for (const nodeId of op.nodeIds) {
          ids.add(nodeId);
        }
        break;
      case "set-guard":
      case "set-handler":
      case "set-timer":
      case "set-place-interface":
        ids.add(op.nodeId);
        break;
      case "auto-layout":
      case "set-focused-subnet":
        // These affect the whole canvas, not specific nodes
        break;
    }
  }

  return [...ids];
}
