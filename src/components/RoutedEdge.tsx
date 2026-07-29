import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BaseEdge, useReactFlow, type EdgeProps } from "@xyflow/react";
import { routeEdge, waypointsToPath } from "../utils/edgeRouting";
import { useNodeRects } from "./useNodeRects";
import { isDragging } from "../utils/dragState";
import { useNetStore, type FiringAnimation } from "../store";
import type { ArcKind, NodeId } from "../types";

const INPUT_ARC_PCT = 0.15;
const OUTPUT_ARC_PCT = 0.50;
const TRAIL_1_EXTRA_PCT = 0.06;
const TRAIL_2_EXTRA_PCT = 0.03;
const GRID = 25;
const CLICK_THRESHOLD = 4; // px — mouse movement below this is a click, not a drag
const DRAG_ROUTE_CACHE_LIMIT = 512;

interface DragRouteCacheEntry {
  endpointSig: string;
  result: { path: string; labelX: number; labelY: number };
}

const dragRouteCache = new Map<string, DragRouteCacheEntry>();

function rememberDragRoute(key: string, entry: DragRouteCacheEntry): void {
  dragRouteCache.set(key, entry);
  if (dragRouteCache.size > DRAG_ROUTE_CACHE_LIMIT) {
    const oldestKey = dragRouteCache.keys().next().value;
    if (oldestKey) dragRouteCache.delete(oldestKey);
  }
}

function arcAnimationInfo(
  source: string,
  target: string,
  anim: FiringAnimation | null,
): { basePct: number; easing: string } | null {
  if (!anim) return null;
  for (const [s, t] of anim.inputArcs) {
    if (s === source && t === target) return { basePct: INPUT_ARC_PCT, easing: "ease-in" };
  }
  for (const [s, t] of anim.outputArcs) {
    if (s === source && t === target) return { basePct: OUTPUT_ARC_PCT, easing: "ease-out" };
  }
  return null;
}

/**
 * Custom edge that routes around node bounding boxes using a visibility-graph
 * shortest path. Falls back to a standard Bezier when the direct path is clear.
 * When waypoints are present, uses those for manual routing instead.
 */
export function RoutedEdge({
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  source,
  target,
  style,
  markerStart,
  markerEnd,
  label,
  labelStyle,
  labelShowBg,
  labelBgStyle,
  labelBgPadding,
  labelBgBorderRadius,
  interactionWidth,
  data,
  selected,
}: EdgeProps) {
  const nodeRects = useNodeRects();
  const firingAnimation = useNetStore((s) => s.firingAnimation);
  const selectedEdge = useNetStore((s) => s.selectedEdge);
  const setSelectedEdge = useNetStore((s) => s.setSelectedEdge);
  const updateArcWaypoints = useNetStore((s) => s.updateArcWaypoints);
  const rfInstance = useReactFlow();

  const waypoints = (data as { waypoints?: [number, number][] } | undefined)?.waypoints;
  const arcSource = (data as { source?: string } | undefined)?.source ?? source;
  const arcTarget = (data as { target?: string } | undefined)?.target ?? target;

  // Local state for waypoint drag — update visually during drag, commit on mouseup
  const [draggingWp, setDraggingWp] = useState<number | null>(null);
  const [localWaypoints, setLocalWaypoints] = useState<[number, number][] | null>(null);

  // Use local waypoints during drag, otherwise use data waypoints
  const effectiveWaypoints = draggingWp != null && localWaypoints ? localWaypoints : waypoints;

  const { path, labelX, labelY } = useMemo(
    () => {
      // When waypoints exist, build path from source → waypoints → target
      if (effectiveWaypoints && effectiveWaypoints.length > 0) {
        const pts = [
          { x: sourceX, y: sourceY },
          ...effectiveWaypoints.map(([x, y]) => ({ x, y })),
          { x: targetX, y: targetY },
        ];
        const p = waypointsToPath(pts);
        const mid = pts[Math.floor(pts.length / 2)];
        return { path: p, labelX: mid.x, labelY: mid.y };
      }

      const cacheKey = `${source}|${target}|${sourcePosition}|${targetPosition}`;
      const endpointSig = `${sourceX},${sourceY},${targetX},${targetY}`;

      // During drag, if this edge's endpoints have not moved, reuse the last
      // routed path even though obstacle positions may have shifted slightly.
      // This preserves smooth dragging for edges unrelated to the moved node.
      if (isDragging()) {
        const cached = dragRouteCache.get(cacheKey);
        if (cached && cached.endpointSig === endpointSig) {
          return cached.result;
        }
      }

      const result = routeEdge(
        sourceX, sourceY,
        targetX, targetY,
        nodeRects,
        source, target,
        sourcePosition, targetPosition,
      );
      rememberDragRoute(cacheKey, { endpointSig, result });
      return result;
    },
    [sourceX, sourceY, targetX, targetY, nodeRects, source, target, sourcePosition, targetPosition, effectiveWaypoints],
  );

  // Waypoint drag + click detection.
  // We track the mousedown position so mouseup can distinguish a click
  // (select waypoint) from a drag (reposition waypoint).
  const draggingWpRef = useRef<number | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const didDragRef = useRef(false);
  useEffect(() => { draggingWpRef.current = draggingWp; }, [draggingWp]);

  const onWaypointMouseDown = useCallback((index: number, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    didDragRef.current = false;
    setDraggingWp(index);
    setLocalWaypoints(waypoints ? [...waypoints] : []);
  }, [waypoints]);

  useEffect(() => {
    if (draggingWp == null) return;

    const onMouseMove = (e: MouseEvent) => {
      const idx = draggingWpRef.current;
      if (idx == null) return;

      // Check if mouse moved enough to count as a drag
      const start = dragStartRef.current;
      if (start) {
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        if (Math.abs(dx) > CLICK_THRESHOLD || Math.abs(dy) > CLICK_THRESHOLD) {
          didDragRef.current = true;
        }
      }
      if (!didDragRef.current) return;

      const flowPos = rfInstance.screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const snap = !(e.metaKey || e.ctrlKey);
      const x = snap ? Math.round(flowPos.x / GRID) * GRID : flowPos.x;
      const y = snap ? Math.round(flowPos.y / GRID) * GRID : flowPos.y;
      setLocalWaypoints((prev) => {
        if (!prev) return prev;
        const next = [...prev];
        next[idx] = [x, y];
        return next;
      });
    };

    const onMouseUp = () => {
      const idx = draggingWpRef.current;
      if (idx == null) return;
      const wasDrag = didDragRef.current;
      setDraggingWp(null);
      dragStartRef.current = null;

      if (wasDrag) {
        // Commit the drag to the store
        setLocalWaypoints((final) => {
          if (final) {
            updateArcWaypoints(arcSource as NodeId, arcTarget as NodeId, final);
          }
          return null;
        });
      } else {
        // Click (no drag): select this waypoint for Delete key
        setLocalWaypoints(null);
        const current = useNetStore.getState().selectedEdge;
        if (current) {
          setSelectedEdge({ ...current, selectedWaypointIndex: idx });
        }
      }
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [draggingWp, rfInstance, updateArcWaypoints, arcSource, arcTarget, setSelectedEdge]);

  const kind = (data as { kind?: ArcKind } | undefined)?.kind ?? "normal";
  const readEnabled = (data as { readEnabled?: boolean } | undefined)?.readEnabled ?? false;
  const inhibitorActive = (data as { inhibitorActive?: boolean } | undefined)?.inhibitorActive ?? false;
  const satisfied = (data as { satisfied?: boolean } | undefined)?.satisfied ?? true;
  const arcAnim = kind === "normal" ? arcAnimationInfo(source, target, firingAnimation) : null;
  const dashAnim = readEnabled || inhibitorActive;
  const animatedStyle = {
    ...style,
    ...(dashAnim ? { animation: "read-arc-flow 0.6s linear infinite" } : {}),
    ...(!satisfied ? { opacity: 0.55 } : {}),
  };

  const isEdgeSelected = selected || (
    selectedEdge?.source === arcSource && selectedEdge?.target === arcTarget
  );
  const selectedWpIdx = selectedEdge?.selectedWaypointIndex;
  const wpToRender = effectiveWaypoints;

  return (
    <>
      <BaseEdge
        path={path}
        labelX={labelX}
        labelY={labelY}
        style={animatedStyle}
        markerStart={markerStart}
        markerEnd={markerEnd}
        label={label}
        labelStyle={labelStyle}
        labelShowBg={labelShowBg}
        labelBgStyle={labelBgStyle}
        labelBgPadding={labelBgPadding}
        labelBgBorderRadius={labelBgBorderRadius}
        interactionWidth={interactionWidth}
      />
      {isEdgeSelected && wpToRender && wpToRender.map(([wx, wy], i) => (
        <g key={i}>
          {/* Invisible larger hitbox for easier grabbing */}
          <circle
            cx={wx}
            cy={wy}
            r={12}
            className="waypoint-hitbox"
            onMouseDown={(e) => onWaypointMouseDown(i, e)}
          />
          {/* Visible waypoint handle */}
          <circle
            cx={wx}
            cy={wy}
            r={selectedWpIdx === i ? 7 : 5}
            className={selectedWpIdx === i ? "waypoint-handle waypoint-selected" : "waypoint-handle"}
            onMouseDown={(e) => onWaypointMouseDown(i, e)}
          />
        </g>
      ))}
      {arcAnim != null && (() => {
        const fd = "var(--fire-duration)";
        const op = { offsetPath: `path("${path}")`, animationTimingFunction: arcAnim.easing };
        return (
          <>
            <circle r={2} className="arc-token-trail" style={{ ...op, animationDelay: `calc(${fd} * ${arcAnim.basePct + TRAIL_1_EXTRA_PCT})`, fillOpacity: 0.15 }} />
            <circle r={3} className="arc-token-trail" style={{ ...op, animationDelay: `calc(${fd} * ${arcAnim.basePct + TRAIL_2_EXTRA_PCT})`, fillOpacity: 0.4 }} />
            <circle r={4} className="arc-token-lead" style={{ ...op, animationDelay: `calc(${fd} * ${arcAnim.basePct})` }} />
          </>
        );
      })()}
    </>
  );
}
