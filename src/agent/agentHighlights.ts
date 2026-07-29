/**
 * Agent highlight state — tracks which nodes/edges the agent is
 * focusing on, previewing, or has recently modified.
 *
 * This state is consumed by the canvas rendering layer to show
 * visual affordances (colored outlines, pulse animations, etc).
 */

export type HighlightKind = "focus" | "preview-add" | "preview-modify" | "preview-delete" | "affected";

export interface NodeHighlight {
  nodeId: string;
  kind: HighlightKind;
  label?: string;
}

export interface AgentHighlightState {
  nodeHighlights: NodeHighlight[];
  /** Agent-provided description of what it's doing */
  activityLabel: string | null;
  /** Whether the agent has an active preview pending */
  previewPending: boolean;
}

export function createEmptyHighlightState(): AgentHighlightState {
  return {
    nodeHighlights: [],
    activityLabel: null,
    previewPending: false,
  };
}

/**
 * Build highlight state from a set of affected node IDs and a preview description.
 */
export function buildPreviewHighlights(
  affectedNodeIds: string[],
  opts?: { addedIds?: string[]; deletedIds?: string[]; label?: string },
): AgentHighlightState {
  const addedSet = new Set(opts?.addedIds ?? []);
  const deletedSet = new Set(opts?.deletedIds ?? []);

  const nodeHighlights: NodeHighlight[] = affectedNodeIds.map((nodeId) => {
    let kind: HighlightKind = "preview-modify";
    if (addedSet.has(nodeId)) kind = "preview-add";
    if (deletedSet.has(nodeId)) kind = "preview-delete";
    return { nodeId, kind };
  });

  return {
    nodeHighlights,
    activityLabel: opts?.label ?? null,
    previewPending: true,
  };
}

/**
 * Build highlight state for agent focus (inspection, not mutation).
 */
export function buildFocusHighlights(nodeIds: string[], label?: string): AgentHighlightState {
  return {
    nodeHighlights: nodeIds.map((nodeId) => ({ nodeId, kind: "focus" as const })),
    activityLabel: label ?? null,
    previewPending: false,
  };
}

/**
 * Get CSS highlight color for a highlight kind.
 */
export function getHighlightColor(kind: HighlightKind): string {
  switch (kind) {
    case "focus":
      return "rgba(137, 180, 250, 0.6)"; // blue
    case "preview-add":
      return "rgba(166, 227, 161, 0.6)"; // green
    case "preview-modify":
      return "rgba(249, 226, 175, 0.6)"; // yellow
    case "preview-delete":
      return "rgba(243, 139, 168, 0.6)"; // red
    case "affected":
      return "rgba(203, 166, 247, 0.4)"; // purple
  }
}
