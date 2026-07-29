/**
 * Alignment snapping: when Cmd/Ctrl is held during drag, snap the dragged
 * node's center to align horizontally or vertically with any other node's
 * center. Works with connected nodes (straight arcs) and unconnected
 * neighbors (visual alignment).
 *
 * Each axis snaps independently, so you can simultaneously align X with one
 * node and Y with another.
 */

import type { Node } from "@xyflow/react";

const PLACE_SIZE = 50;
const TRANSITION_W = 20;
const TRANSITION_H = 50;

/** Snap threshold in pixels — how close to a snap line before it engages. */
const SNAP_THRESHOLD = 15;

/** Node types that participate in alignment (skip groups, notes, etc.) */
const SNAP_NODE_TYPES = new Set(["place", "transition", "ref-net"]);

export interface SnapLine {
  /** Orientation: "h" for horizontal (shared Y), "v" for vertical (shared X) */
  orientation: "h" | "v";
  /** The coordinate value of the line (Y for horizontal, X for vertical) */
  value: number;
  /** Center of the dragged node on the snap axis */
  from: { x: number; y: number };
  /** Center of the neighbor node that created this snap line */
  to: { x: number; y: number };
}

export interface SnapResult {
  /** Adjusted position (top-left) for the dragged node */
  position: { x: number; y: number };
  /** Active snap lines to render as guides */
  lines: SnapLine[];
}

/** Get the center of a node given its top-left position. */
function nodeCenter(
  node: Node,
  pos: { x: number; y: number },
): { x: number; y: number } {
  const w = node.measured?.width
    ?? (node.type === "transition" ? TRANSITION_W
      : node.type === "place" ? PLACE_SIZE
      : (node.style as { width?: number })?.width ?? PLACE_SIZE);
  const h = node.measured?.height
    ?? (node.type === "transition" ? TRANSITION_H
      : node.type === "place" ? PLACE_SIZE
      : (node.style as { height?: number })?.height ?? PLACE_SIZE);
  return { x: pos.x + w / 2, y: pos.y + h / 2 };
}

/** Get the half-size of a node for converting center back to top-left. */
function nodeHalfSize(node: Node): { hw: number; hh: number } {
  const w = node.measured?.width
    ?? (node.type === "transition" ? TRANSITION_W
      : node.type === "place" ? PLACE_SIZE
      : (node.style as { width?: number })?.width ?? PLACE_SIZE);
  const h = node.measured?.height
    ?? (node.type === "transition" ? TRANSITION_H
      : node.type === "place" ? PLACE_SIZE
      : (node.style as { height?: number })?.height ?? PLACE_SIZE);
  return { hw: w / 2, hh: h / 2 };
}

/**
 * Get the absolute position of a node (accounts for parent group offset).
 */
function absolutePosition(node: Node, nodes: Node[]): { x: number; y: number } {
  let { x, y } = node.position;
  if (node.parentId) {
    const parent = nodes.find((n) => n.id === node.parentId);
    if (parent) {
      const pp = absolutePosition(parent, nodes);
      x += pp.x;
      y += pp.y;
    }
  }
  return { x, y };
}

/**
 * Compute alignment snap for a node being dragged.
 *
 * Considers ALL place, transition, and ref-net nodes — not just
 * arc-connected ones — so you can align visually related nodes
 * that aren't directly connected.
 *
 * @param draggedNode   The node being dragged
 * @param rawPosition   The raw (unsnapped) position from the drag event (absolute)
 * @param nodes         All current nodes
 * @returns SnapResult with adjusted position and active guide lines
 */
export function computeAlignSnap(
  draggedNode: Node,
  rawPosition: { x: number; y: number },
  nodes: Node[],
): SnapResult {
  const dragCenter = nodeCenter(draggedNode, rawPosition);
  const { hw, hh } = nodeHalfSize(draggedNode);

  let bestDx: number | null = null;
  let bestDistX = SNAP_THRESHOLD;
  let bestSnapLineV: SnapLine | null = null;

  let bestDy: number | null = null;
  let bestDistY = SNAP_THRESHOLD;
  let bestSnapLineH: SnapLine | null = null;

  for (const candidate of nodes) {
    if (candidate.id === draggedNode.id) continue;
    if (!SNAP_NODE_TYPES.has(candidate.type ?? "")) continue;

    const cPos = absolutePosition(candidate, nodes);
    const cCenter = nodeCenter(candidate, cPos);

    // Vertical alignment: match X centers
    const distX = Math.abs(dragCenter.x - cCenter.x);
    if (distX < bestDistX) {
      bestDistX = distX;
      bestDx = cCenter.x - dragCenter.x;
      bestSnapLineV = {
        orientation: "v",
        value: cCenter.x,
        from: { x: cCenter.x, y: dragCenter.y },
        to: cCenter,
      };
    }

    // Horizontal alignment: match Y centers
    const distY = Math.abs(dragCenter.y - cCenter.y);
    if (distY < bestDistY) {
      bestDistY = distY;
      bestDy = cCenter.y - dragCenter.y;
      bestSnapLineH = {
        orientation: "h",
        value: cCenter.y,
        from: { x: dragCenter.x, y: cCenter.y },
        to: cCenter,
      };
    }
  }

  const snappedX = bestDx !== null ? rawPosition.x + bestDx : rawPosition.x;
  const snappedY = bestDy !== null ? rawPosition.y + bestDy : rawPosition.y;

  const lines: SnapLine[] = [];
  if (bestSnapLineV) {
    bestSnapLineV.from.y = snappedY + hh;
    lines.push(bestSnapLineV);
  }
  if (bestSnapLineH) {
    bestSnapLineH.from.x = snappedX + hw;
    lines.push(bestSnapLineH);
  }

  return { position: { x: snappedX, y: snappedY }, lines };
}
