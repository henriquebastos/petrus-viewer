/**
 * Mutation operations model — validates and previews agent-driven edits.
 *
 * This module is the safety boundary between the agent and the Petrus editor.
 * Every MutationOperation is validated against the current store state before
 * preview or apply. Operations map 1:1 to existing store actions and preserve
 * the undo/redo history contract.
 *
 * Operation → Store action mapping:
 *   add-place      → addPlace(id, position)
 *   add-transition → addTransition(id, position)
 *   add-arc        → addArc(source, target) + updateArc(source, target, opts)
 *   move-nodes     → updateLayouts(positions) + commitLayout()
 *   rename-node    → renameNode(oldId, newId)
 *   delete-selection → deleteNode(id) / deleteArc(source, target) per item
 */

import type { MutationOperation } from "./protocol";
import type { AgentStoreSnapshot } from "./protocol";
import { walkSchema } from "../utils/netpath";

export interface MutationValidationError {
  operationIndex: number;
  kind: string;
  message: string;
}

export interface MutationPreview {
  operations: MutationOperation[];
  summary: string;
  warnings: string[];
  errors: MutationValidationError[];
  valid: boolean;
}

/**
 * Validate and preview a batch of mutation operations against the current store state.
 * Returns a preview with summary, warnings, and validation errors.
 * If `preview.valid` is false, the operations should not be applied.
 */
export function previewMutations(
  operations: MutationOperation[],
  store: AgentStoreSnapshot,
): MutationPreview {
  const errors: MutationValidationError[] = [];
  const warnings: string[] = [];
  const summaryParts: string[] = [];

  // Mode guard
  if (store.mode !== "edit") {
    errors.push({
      operationIndex: -1,
      kind: "mode-guard",
      message: `Mutations are only allowed in edit mode (current: ${store.mode})`,
    });
    return {
      operations,
      summary: "Blocked: not in edit mode",
      warnings,
      errors,
      valid: false,
    };
  }

  // Walk schema for node existence checks
  const schemaInfo = store.netSchema ? walkSchema(store.netSchema) : null;
  const existingNodes = new Set<string>();
  const existingSubnets = new Set<string>();
  if (schemaInfo) {
    for (const id of Object.keys(schemaInfo.places)) existingNodes.add(id);
    for (const id of Object.keys(schemaInfo.transitions)) existingNodes.add(id);
  }
  if (store.netSchema) {
    for (const key of Object.keys(store.netSchema.subnets ?? {})) {
      existingSubnets.add(key);
      existingNodes.add(key);
    }
  }

  // Track nodes added in this batch for forward-reference validation
  const addedInBatch = new Set<string>();

  for (let i = 0; i < operations.length; i++) {
    const op = operations[i];
    const ctx = { index: i, errors, warnings, existingNodes, addedInBatch, existingSubnets };

    switch (op.kind) {
      case "add-place":
        validateAddPlace(op, ctx);
        summaryParts.push(`add place "${op.nodeId}"`);
        break;
      case "add-transition":
        validateAddTransition(op, ctx);
        summaryParts.push(`add transition "${op.nodeId}"`);
        break;
      case "add-arc":
        validateAddArc(op, ctx);
        summaryParts.push(`add arc ${op.source} → ${op.target}`);
        break;
      case "move-nodes":
        validateMoveNodes(op, ctx);
        summaryParts.push(`move ${Object.keys(op.positions).length} node(s)`);
        break;
      case "rename-node":
        validateRenameNode(op, ctx);
        summaryParts.push(`rename "${op.nodeId}" → "${op.nextNodeId}"`);
        break;
      case "delete-selection":
        validateDeleteSelection(op, ctx);
        summaryParts.push(`delete ${op.nodeIds.length} node(s)${op.edge ? " + 1 edge" : ""}`);
        break;
      case "auto-layout":
        summaryParts.push("auto-layout");
        break;
      case "focus-nodes":
        validateFocusNodes(op, ctx);
        summaryParts.push(`focus ${op.nodeIds.length} node(s)`);
        break;
      case "set-focused-subnet":
        summaryParts.push(`set focused subnet to "${op.path}"`);
        break;
      case "set-guard":
        summaryParts.push(`set guard on "${op.nodeId}" to "${op.guard}"`);
        break;
      case "set-handler":
        summaryParts.push(`set handler on "${op.nodeId}" to ${op.handler === null ? "none" : `"${op.handler}"`}`);
        break;
      case "set-timer":
        summaryParts.push(`${op.timer ? "enable" : "disable"} timer on "${op.nodeId}"`);
        break;
      case "set-place-interface":
        summaryParts.push(`set interface on "${op.nodeId}" to ${op.iface === null ? "none" : `"${op.iface}"`}`);
        break;
    }
  }

  return {
    operations,
    summary: summaryParts.length > 0 ? summaryParts.join("; ") : "No operations",
    warnings,
    errors,
    valid: errors.length === 0,
  };
}

// ── Validation helpers ────────────────────────────────────────────

interface ValidationContext {
  index: number;
  errors: MutationValidationError[];
  warnings: string[];
  existingNodes: Set<string>;
  addedInBatch: Set<string>;
  existingSubnets: Set<string>;
}

function addError(ctx: ValidationContext, kind: string, message: string): void {
  ctx.errors.push({ operationIndex: ctx.index, kind, message });
}

function nodeExists(id: string, ctx: ValidationContext): boolean {
  return ctx.existingNodes.has(id) || ctx.addedInBatch.has(id);
}

function validateAddPlace(
  op: Extract<MutationOperation, { kind: "add-place" }>,
  ctx: ValidationContext,
): void {
  if (nodeExists(op.nodeId, ctx)) {
    addError(ctx, "duplicate-id", `Node "${op.nodeId}" already exists`);
  } else {
    ctx.addedInBatch.add(op.nodeId);
  }
  if (op.initialTokens !== undefined && op.initialTokens < 0) {
    addError(ctx, "invalid-tokens", `Initial tokens cannot be negative (got ${op.initialTokens})`);
  }
}

function validateAddTransition(
  op: Extract<MutationOperation, { kind: "add-transition" }>,
  ctx: ValidationContext,
): void {
  if (nodeExists(op.nodeId, ctx)) {
    addError(ctx, "duplicate-id", `Node "${op.nodeId}" already exists`);
  } else {
    ctx.addedInBatch.add(op.nodeId);
  }
}

function validateAddArc(
  op: Extract<MutationOperation, { kind: "add-arc" }>,
  ctx: ValidationContext,
): void {
  if (!nodeExists(op.source, ctx)) {
    addError(ctx, "unknown-node", `Source node "${op.source}" does not exist`);
  }
  if (!nodeExists(op.target, ctx)) {
    addError(ctx, "unknown-node", `Target node "${op.target}" does not exist`);
  }
  if (op.weight !== undefined && op.weight < 1) {
    addError(ctx, "invalid-weight", `Arc weight must be >= 1 (got ${op.weight})`);
  }
}

function validateMoveNodes(
  op: Extract<MutationOperation, { kind: "move-nodes" }>,
  ctx: ValidationContext,
): void {
  for (const nodeId of Object.keys(op.positions)) {
    if (!nodeExists(nodeId, ctx)) {
      ctx.warnings.push(`move-nodes: node "${nodeId}" does not exist in schema — will be ignored`);
    }
  }
  if (Object.keys(op.positions).length === 0) {
    addError(ctx, "empty-positions", "move-nodes requires at least one position");
  }
}

function validateRenameNode(
  op: Extract<MutationOperation, { kind: "rename-node" }>,
  ctx: ValidationContext,
): void {
  if (!nodeExists(op.nodeId, ctx)) {
    addError(ctx, "unknown-node", `Node "${op.nodeId}" does not exist`);
  }
  if (nodeExists(op.nextNodeId, ctx)) {
    addError(ctx, "duplicate-id", `Target name "${op.nextNodeId}" already exists`);
  }
  if (op.nodeId === op.nextNodeId) {
    ctx.warnings.push(`rename-node: "${op.nodeId}" renamed to itself — no-op`);
  }
}

function validateFocusNodes(
  op: Extract<MutationOperation, { kind: "focus-nodes" }>,
  ctx: ValidationContext,
): void {
  if (op.nodeIds.length === 0) {
    addError(ctx, "empty-focus", "focus-nodes requires at least one node ID");
  }
  for (const nodeId of op.nodeIds) {
    if (!nodeExists(nodeId, ctx)) {
      ctx.warnings.push(`focus-nodes: node "${nodeId}" does not exist — will be ignored`);
    }
  }
}

function validateDeleteSelection(
  op: Extract<MutationOperation, { kind: "delete-selection" }>,
  ctx: ValidationContext,
): void {
  for (const nodeId of op.nodeIds) {
    if (!nodeExists(nodeId, ctx)) {
      ctx.warnings.push(`delete-selection: node "${nodeId}" does not exist — will be ignored`);
    }
  }
  if (op.nodeIds.length === 0 && !op.edge) {
    addError(ctx, "empty-selection", "delete-selection requires at least one node or edge");
  }
}
