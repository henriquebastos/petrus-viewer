/**
 * Edge routing that avoids node bounding boxes.
 *
 * Uses a visibility-graph approach: for each edge we collect padded obstacle
 * rectangles from all other nodes, build a graph of mutually-visible corner
 * vertices, and run Dijkstra to find the shortest obstacle-free path.
 */

import { getBezierPath, Position } from "@xyflow/react";
import { perf } from "./perf";

// ── Constants ────────────────────────────────────────────────────────

const PLACE_W = 50;
const PLACE_H = 50;
const TRANSITION_W = 20;
const TRANSITION_H = 50;
const PADDING = 18; // clearance around each node
const LABEL_H = 20; // label area below all nodes (padding-top 4 + font 12 * 1.2)
const GUARD_H = 18; // guard area above transitions (padding-bottom 3 + font 10 * 1.2)
const MIN_LABEL_W = 60; // minimum width to account for label text extending beyond shape
const CORNER_RADIUS = 8;

// ── Types ────────────────────────────────────────────────────────────

interface Pt {
  x: number;
  y: number;
}

interface Rect {
  x: number; // left
  y: number; // top
  w: number;
  h: number;
}

// ── Geometry helpers ─────────────────────────────────────────────────

/** Liang-Barsky segment-vs-rect intersection. Returns true if the segment
 *  from p1 to p2 passes through the *interior* of rect (not just touches). */
function segmentCrossesRect(p1: Pt, p2: Pt, r: Rect): boolean {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;

  // Shrink rect by epsilon so corner-to-corner segments along the boundary
  // are not falsely flagged as intersecting.
  const eps = 0.5;
  const xmin = r.x + eps;
  const xmax = r.x + r.w - eps;
  const ymin = r.y + eps;
  const ymax = r.y + r.h - eps;

  const p = [-dx, dx, -dy, dy];
  const q = [p1.x - xmin, xmax - p1.x, p1.y - ymin, ymax - p1.y];

  let tEnter = 0;
  let tExit = 1;

  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false; // parallel and outside
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > tEnter) tEnter = t;
      } else {
        if (t < tExit) tExit = t;
      }
      if (tEnter > tExit) return false;
    }
  }
  // Only count as crossing if the segment actually penetrates (not just grazes)
  return tEnter < tExit;
}

/** Check if a point lies inside a rect. */
function pointInRect(p: Pt, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

/** Check if the segment p1→p2 is blocked by any obstacle, optionally skipping some. */
function isBlocked(p1: Pt, p2: Pt, obstacles: Rect[], skip?: Set<number>): boolean {
  for (let i = 0; i < obstacles.length; i++) {
    if (skip && skip.has(i)) continue;
    if (segmentCrossesRect(p1, p2, obstacles[i])) return true;
  }
  return false;
}

function dist(a: Pt, b: Pt): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

// ── Visibility graph + Dijkstra ──────────────────────────────────────

function rectCorners(r: Rect): Pt[] {
  return [
    { x: r.x, y: r.y },
    { x: r.x + r.w, y: r.y },
    { x: r.x + r.w, y: r.y + r.h },
    { x: r.x, y: r.y + r.h },
  ];
}

function dijkstra(
  adj: Map<number, { to: number; cost: number }[]>,
  start: number,
  end: number,
  count: number,
): Pt[] | null {
  const INF = Infinity;
  const costArr = new Float64Array(count).fill(INF);
  const prev = new Int32Array(count).fill(-1);
  costArr[start] = 0;

  // Simple priority queue (array-based; fine for <300 vertices)
  const queue: { idx: number; cost: number }[] = [{ idx: start, cost: 0 }];

  while (queue.length > 0) {
    // Pop min
    let minI = 0;
    for (let i = 1; i < queue.length; i++) {
      if (queue[i].cost < queue[minI].cost) minI = i;
    }
    const { idx: u, cost: uCost } = queue[minI];
    queue[minI] = queue[queue.length - 1];
    queue.pop();

    if (uCost > costArr[u]) continue;
    if (u === end) break;

    const edges = adj.get(u);
    if (!edges) continue;
    for (const { to: v, cost } of edges) {
      const newCost = uCost + cost;
      if (newCost < costArr[v]) {
        costArr[v] = newCost;
        prev[v] = u;
        queue.push({ idx: v, cost: newCost });
      }
    }
  }

  if (costArr[end] === INF) return null;

  // Reconstruct
  const path: number[] = [];
  for (let n = end; n !== -1; n = prev[n]) path.push(n);
  path.reverse();
  return path as unknown as Pt[]; // indices — caller maps back to points
}

// ── Path smoothing ───────────────────────────────────────────────────

/** Build an SVG path string from waypoints with rounded corners. */
export function waypointsToPath(pts: Pt[]): string {
  if (pts.length < 2) return "";
  if (pts.length === 2) {
    return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;
  }

  const parts: string[] = [`M ${pts[0].x} ${pts[0].y}`];

  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const next = pts[i + 1];

    const dIn = dist(prev, cur);
    const dOut = dist(cur, next);
    const r = Math.min(CORNER_RADIUS, dIn / 2, dOut / 2);

    // Point r pixels before cur along incoming segment
    const ax = cur.x + ((prev.x - cur.x) / dIn) * r;
    const ay = cur.y + ((prev.y - cur.y) / dIn) * r;
    // Point r pixels after cur along outgoing segment
    const bx = cur.x + ((next.x - cur.x) / dOut) * r;
    const by = cur.y + ((next.y - cur.y) / dOut) * r;

    parts.push(`L ${ax} ${ay}`);
    parts.push(`Q ${cur.x} ${cur.y} ${bx} ${by}`);
  }

  const last = pts[pts.length - 1];
  parts.push(`L ${last.x} ${last.y}`);
  return parts.join(" ");
}

// ── Bezier curve sampling ────────────────────────────────────────────

/** Compute Bezier control point offset based on handle position. */
function controlOffset(
  sx: number, sy: number, tx: number, ty: number, pos: Position,
): Pt {
  const dx = Math.abs(tx - sx);
  const dy = Math.abs(ty - sy);
  const offset = Math.max(dx, dy) * 0.25; // ReactFlow default curvature
  switch (pos) {
    case Position.Top:    return { x: sx, y: sy - offset };
    case Position.Bottom: return { x: sx, y: sy + offset };
    case Position.Left:   return { x: sx - offset, y: sy };
    case Position.Right:  return { x: sx + offset, y: sy };
  }
}

/** Sample a cubic Bezier at parameter t ∈ [0,1]. */
function sampleBezier(p0: Pt, c1: Pt, c2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p3.y,
  };
}

/** Check if a Bezier curve crosses any obstacle by sampling at N points. */
function bezierCrossesObstacle(
  sx: number, sy: number, tx: number, ty: number,
  sourcePos: Position, targetPos: Position,
  obstacles: Rect[], n = 10,
): boolean {
  const p0: Pt = { x: sx, y: sy };
  const p3: Pt = { x: tx, y: ty };
  const c1 = controlOffset(sx, sy, tx, ty, sourcePos);
  const c2 = controlOffset(tx, ty, sx, sy, targetPos);
  let prev = p0;
  for (let i = 1; i <= n; i++) {
    const cur = sampleBezier(p0, c1, c2, p3, i / n);
    if (isBlocked(prev, cur, obstacles)) return true;
    prev = cur;
  }
  return false;
}

// ── Public API ───────────────────────────────────────────────────────

export interface NodeRect {
  id: string;
  /** Center x */
  cx: number;
  /** Center y */
  cy: number;
  /** Width */
  w: number;
  /** Height */
  h: number;
  /**
   * If true, edges connected to this node will route around it when the
   * straight line between endpoints crosses the node body. This is important
   * for large nodes (like ref-net) with fixed handle positions — without it
   * the edge would cut straight through the node to reach the handle.
   */
  routeAround?: boolean;
}

/** Build a padded obstacle Rect from a NodeRect. */
export function toObstacle(n: NodeRect): Rect {
  return {
    x: n.cx - n.w / 2 - PADDING,
    y: n.cy - n.h / 2 - PADDING,
    w: n.w + PADDING * 2,
    h: n.h + PADDING * 2,
  };
}

/**
 * Project a handle point to just outside the padded obstacle rect, on the
 * handle's side. Used for routeAround nodes so the visibility-graph routing
 * endpoint is outside the obstacle and the routing can go around it.
 */
function projectOutside(handle: Pt, node: NodeRect, position: Position): Pt {
  const obs = toObstacle(node);
  switch (position) {
    case Position.Left:   return { x: obs.x - 1, y: handle.y };
    case Position.Right:  return { x: obs.x + obs.w + 1, y: handle.y };
    case Position.Top:    return { x: handle.x, y: obs.y - 1 };
    case Position.Bottom: return { x: handle.x, y: obs.y + obs.h + 1 };
  }
}

export function routeEdge(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  allNodes: NodeRect[],
  sourceId: string,
  targetId: string,
  sourcePosition: Position,
  targetPosition: Position,
): { path: string; labelX: number; labelY: number } {
  const endRoute = perf.start("routeEdge");
  const source: Pt = { x: sx, y: sy };
  const target: Pt = { x: tx, y: ty };

  // For routeAround nodes (e.g. ref-net), check if the edge would cross
  // through the node body. If so, keep the node as an obstacle and project
  // the routing endpoint to just outside the padded boundary. This prevents
  // edges from cutting straight through large nodes to reach fixed handles.
  let routeSource = source;
  let routeTarget = target;
  const routeAroundIds = new Set<string>();

  for (const n of allNodes) {
    if (!n.routeAround) continue;
    const isSource = n.id === sourceId;
    const isTarget = n.id === targetId;
    if (!isSource && !isTarget) continue;

    // Check if the straight line between handles crosses the node body
    const innerRect: Rect = {
      x: n.cx - n.w / 2, y: n.cy - n.h / 2, w: n.w, h: n.h,
    };
    if (!segmentCrossesRect(source, target, innerRect)) continue;

    // Edge crosses the node body — route around it
    routeAroundIds.add(n.id);
    if (isSource) {
      routeSource = projectOutside(source, n, sourcePosition);
    }
    if (isTarget) {
      routeTarget = projectOutside(target, n, targetPosition);
    }
  }

  // Build obstacles: exclude source/target nodes (unless routeAround) and
  // any node whose padded bounding box contains a routing endpoint.
  const obstacles: Rect[] = [];
  for (const n of allNodes) {
    if ((n.id === sourceId || n.id === targetId) && !routeAroundIds.has(n.id)) continue;
    const obs = toObstacle(n);
    if (pointInRect(routeSource, obs) || pointInRect(routeTarget, obs)) continue;
    obstacles.push(obs);
  }

  // Fast path: if direct line AND the Bezier curve are clear, use default Bezier
  // (only when no routeAround projections are active)
  if (routeAroundIds.size === 0 &&
      !isBlocked(routeSource, routeTarget, obstacles) &&
      !bezierCrossesObstacle(sx, sy, tx, ty, sourcePosition, targetPosition, obstacles)) {
    const [path, labelX, labelY] = getBezierPath({
      sourceX: sx, sourceY: sy,
      targetX: tx, targetY: ty,
      sourcePosition,
      targetPosition,
    });
    endRoute();
    return { path, labelX, labelY };
  }

  // If routeAround is active but the projected path is clear, use straight segments
  if (routeAroundIds.size > 0 &&
      !isBlocked(routeSource, routeTarget, obstacles)) {
    const waypoints: Pt[] = [];
    if (routeSource !== source) waypoints.push(source);
    waypoints.push(routeSource);
    waypoints.push(routeTarget);
    if (routeTarget !== target) waypoints.push(target);
    const path = waypointsToPath(waypoints);
    const mid = waypoints[Math.floor(waypoints.length / 2)];
    endRoute();
    return { path, labelX: mid.x, labelY: mid.y };
  }

  // Collect vertices: routing endpoints + all obstacle corners
  const vertices: Pt[] = [routeSource, routeTarget];
  for (const r of obstacles) {
    for (const c of rectCorners(r)) {
      vertices.push(c);
    }
  }

  const n = vertices.length;
  const adj = new Map<number, { to: number; cost: number }[]>();

  // Build visibility graph
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (!isBlocked(vertices[i], vertices[j], obstacles)) {
        const d = dist(vertices[i], vertices[j]);
        if (!adj.has(i)) adj.set(i, []);
        if (!adj.has(j)) adj.set(j, []);
        adj.get(i)!.push({ to: j, cost: d });
        adj.get(j)!.push({ to: i, cost: d });
      }
    }
  }

  // Run Dijkstra from vertex 0 (routeSource) to vertex 1 (routeTarget)
  const pathIndices = dijkstra(adj, 0, 1, n);

  if (!pathIndices) {
    // Shouldn't happen, but fall back to straight line
    const path = `M ${sx} ${sy} L ${tx} ${ty}`;
    endRoute();
    return { path, labelX: (sx + tx) / 2, labelY: (sy + ty) / 2 };
  }

  const waypoints = (pathIndices as unknown as number[]).map((i) => vertices[i]);

  // Prepend/append segments from actual handles to projected routing endpoints
  if (routeSource !== source) waypoints.unshift(source);
  if (routeTarget !== target) waypoints.push(target);

  const path = waypointsToPath(waypoints);

  // Label at the midpoint of the path (approximate: middle waypoint)
  const mid = waypoints[Math.floor(waypoints.length / 2)];
  endRoute();
  return { path, labelX: mid.x, labelY: mid.y };
}

/**
 * Build NodeRect entries from React Flow nodes.
 * Only includes place and transition nodes (skips groups).
 */
export function nodesToRects(
  nodes: { id: string; type?: string; position: { x: number; y: number }; measured?: { width?: number; height?: number }; style?: { width?: unknown; height?: unknown }; parentId?: string }[],
): NodeRect[] {
  const rects: NodeRect[] = [];
  // Pre-collect group positions for offset calculation
  const groupPos = new Map<string, { x: number; y: number }>();
  for (const node of nodes) {
    if (node.type === "namespace-group") {
      groupPos.set(node.id, node.position);
    }
  }

  for (const node of nodes) {
    if (node.type === "namespace-group") continue;
    if (node.type === "text-note") continue;

    // If the node has a parent group, its position is relative to the group
    let absX = node.position.x;
    let absY = node.position.y;
    if (node.parentId) {
      const gp = groupPos.get(node.parentId);
      if (gp) {
        absX += gp.x;
        absY += gp.y;
      }
    }

    if (node.type === "ref-net") {
      const w = node.measured?.width || (typeof node.style?.width === "number" ? node.style.width : undefined);
      const h = node.measured?.height || (typeof node.style?.height === "number" ? node.style.height : undefined);
      if (w && h) {
        rects.push({ id: node.id, cx: absX + w / 2, cy: absY + h / 2, w, h, routeAround: true });
      }
      continue;
    }

    const isTransition = node.type === "transition";
    const shapeW = node.measured?.width ?? (isTransition ? TRANSITION_W : PLACE_W);
    const shapeH = node.measured?.height ?? (isTransition ? TRANSITION_H : PLACE_H);

    // Expand bounding box to include labels (below) and guards (above transitions)
    const extraTop = isTransition ? GUARD_H : 0;
    const w = Math.max(shapeW, MIN_LABEL_W);
    const h = shapeH + extraTop + LABEL_H;

    rects.push({
      id: node.id,
      cx: absX + shapeW / 2,
      cy: absY + shapeH / 2 + (LABEL_H - extraTop) / 2,
      w,
      h,
    });
  }
  return rects;
}
