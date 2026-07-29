/**
 * Mutation executor — applies validated operations to the Petrus store.
 *
 * This module maps MutationOperation types to real store actions.
 * It should only be called after previewMutations() validates the operations.
 *
 * Each operation maps to one or more store actions:
 *   add-place      → addPlace(id, position) + setPlaceTokens if initialTokens
 *   add-transition → addTransition(id, position)
 *   add-arc        → addArc(source, target) + updateArc(source, target, opts)
 *   move-nodes     → updateLayouts(positions) + commitLayout()
 *   rename-node    → renameNode(oldId, newId)
 *   delete-selection → deleteNode(id) per node + deleteArc(source, target) per edge
 */

import type { ArcKind, NodeId, PlaceInterface } from "../types";
import type { MutationOperation, SelectedEdgeRef } from "./protocol";

/**
 * Minimal store interface for mutation execution.
 * Only the actions needed by the executor — keeps it decoupled from the full NetStore.
 */
export interface MutationStoreActions {
  addPlace: (id: NodeId, position: [number, number]) => void;
  addTransition: (id: NodeId, position: [number, number]) => void;
  addArc: (source: NodeId, target: NodeId) => void;
  updateArc: (source: NodeId, target: NodeId, opts: { kind?: ArcKind; weight?: number }) => void;
  deleteArc: (source: NodeId, target: NodeId) => void;
  deleteNode: (id: NodeId) => void;
  renameNode: (oldId: NodeId, newId: NodeId) => void;
  updateLayouts: (positions: Record<NodeId, [number, number]>) => void;
  commitLayout: () => void;
  setPlaceTokens: (placeId: NodeId, tokens: number) => void;
  autoLayout: () => void;
  requestFocusNodes: (ids: NodeId[] | null) => void;
  setFocusedSubnet: (path: string) => void;
  setTransitionGuard: (id: NodeId, guard: string) => void;
  setTransitionHandler: (id: NodeId, handler: string | null) => void;
  setTransitionTimer: (id: NodeId, timer: boolean) => void;
  setPlaceInterface: (placeId: NodeId, iface: PlaceInterface | undefined) => void;
}

/**
 * Execute a validated batch of mutation operations against the store.
 * Operations are applied in order. If any operation throws, the batch
 * is considered failed (the caller should handle undo).
 */
export function executeMutationBatch(
  operations: MutationOperation[],
  store: MutationStoreActions,
): void {
  for (const op of operations) {
    executeOne(op, store);
  }
}

function executeOne(op: MutationOperation, store: MutationStoreActions): void {
  switch (op.kind) {
    case "add-place": {
      store.addPlace(op.nodeId as NodeId, [op.position.x, op.position.y]);
      if (op.initialTokens !== undefined && op.initialTokens > 0) {
        store.setPlaceTokens(op.nodeId as NodeId, op.initialTokens);
      }
      return;
    }
    case "add-transition": {
      store.addTransition(op.nodeId as NodeId, [op.position.x, op.position.y]);
      return;
    }
    case "add-arc": {
      store.addArc(op.source as NodeId, op.target as NodeId);
      const arcOpts: { kind?: ArcKind; weight?: number } = {};
      if (op.arcKind) arcOpts.kind = op.arcKind;
      if (op.weight !== undefined) arcOpts.weight = op.weight;
      if (Object.keys(arcOpts).length > 0) {
        store.updateArc(op.source as NodeId, op.target as NodeId, arcOpts);
      }
      return;
    }
    case "move-nodes": {
      const positions: Record<NodeId, [number, number]> = {};
      for (const [id, pos] of Object.entries(op.positions)) {
        positions[id as NodeId] = [pos.x, pos.y];
      }
      store.updateLayouts(positions);
      store.commitLayout();
      return;
    }
    case "rename-node": {
      store.renameNode(op.nodeId as NodeId, op.nextNodeId as NodeId);
      return;
    }
    case "delete-selection": {
      // Delete edge first (before nodes that might own it)
      if (op.edge) {
        deleteEdge(op.edge, store);
      }
      // Delete nodes
      for (const nodeId of op.nodeIds) {
        store.deleteNode(nodeId as NodeId);
      }
      return;
    }
    case "auto-layout": {
      store.autoLayout();
      return;
    }
    case "focus-nodes": {
      store.requestFocusNodes(op.nodeIds.map((id) => id as NodeId));
      return;
    }
    case "set-focused-subnet": {
      store.setFocusedSubnet(op.path);
      return;
    }
    case "set-guard": {
      store.setTransitionGuard(op.nodeId as NodeId, op.guard);
      return;
    }
    case "set-handler": {
      store.setTransitionHandler(op.nodeId as NodeId, op.handler);
      return;
    }
    case "set-timer": {
      store.setTransitionTimer(op.nodeId as NodeId, op.timer);
      return;
    }
    case "set-place-interface": {
      store.setPlaceInterface(op.nodeId as NodeId, op.iface === null ? undefined : op.iface as PlaceInterface);
      return;
    }
  }
}

function deleteEdge(edge: SelectedEdgeRef, store: MutationStoreActions): void {
  store.deleteArc(edge.source as NodeId, edge.target as NodeId);
}
