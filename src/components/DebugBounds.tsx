import { useViewport } from "@xyflow/react";
import { useNodeRects } from "./useNodeRects";
import { toObstacle } from "../utils/edgeRouting";
import { useNetStore } from "../store";

export function DebugBounds() {
  const debugOverlay = useNetStore((s) => s.debugOverlay);
  const { x, y, zoom } = useViewport();
  const nodeRects = useNodeRects();

  if (!debugOverlay) return null;

  const rects = nodeRects.map((nr) => ({ id: nr.id, ...toObstacle(nr) }));

  return (
    <svg
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 0,
      }}
    >
      <g transform={`translate(${x}, ${y}) scale(${zoom})`}>
        {rects.map((r) => (
          <g key={r.id}>
            <rect
              x={r.x}
              y={r.y}
              width={r.w}
              height={r.h}
              fill="rgba(255, 0, 0, 0.03)"
              stroke="red"
              strokeWidth={1 / zoom}
              strokeDasharray={`${3 / zoom} ${3 / zoom}`}
              opacity={0.5}
            />
            <text
              x={r.x + r.w / 2}
              y={r.y - 4 / zoom}
              textAnchor="middle"
              fill="red"
              fontSize={9 / zoom}
              opacity={0.6}
            >
              {r.id}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}
