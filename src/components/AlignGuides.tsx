/**
 * Renders alignment guide lines during Shift+drag.
 * Uses an SVG overlay in flow-coordinate space via React Flow's viewport.
 */
import { useStore } from "@xyflow/react";
import type { SnapLine } from "../utils/alignSnap";

export function AlignGuides({ lines }: { lines: SnapLine[] }) {
  const transform = useStore((s) => s.transform);

  if (lines.length === 0) return null;

  const [tx, ty, zoom] = transform;

  return (
    <svg
      className="align-guides"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 1000,
      }}
    >
      <g transform={`translate(${tx},${ty}) scale(${zoom})`}>
        {lines.map((line, i) => (
          <line
            key={i}
            x1={line.from.x}
            y1={line.from.y}
            x2={line.to.x}
            y2={line.to.y}
            stroke="var(--accent, #3b82f6)"
            strokeWidth={1 / zoom}
            strokeDasharray={`${4 / zoom} ${3 / zoom}`}
            opacity={0.8}
          />
        ))}
      </g>
    </svg>
  );
}
