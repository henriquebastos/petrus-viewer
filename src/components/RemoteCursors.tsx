/**
 * Renders remote users' cursors as colored pointer arrows with name labels.
 * Placed inside <ReactFlow> so it participates in the canvas zoom/pan transform.
 * Uses the ReactFlow viewport to position cursors in flow-space.
 */

import { useEffect, useState, useCallback } from "react";
import { useViewport } from "@xyflow/react";
import { subscribeCursors, type RemoteCursor } from "../collaboration";

export function RemoteCursors() {
  const [cursors, setCursors] = useState<Map<string, RemoteCursor>>(new Map());
  const viewport = useViewport();

  useEffect(() => {
    return subscribeCursors((next) => {
      setCursors(new Map(next));
    });
  }, []);

  const toScreen = useCallback(
    (flowX: number, flowY: number) => ({
      x: flowX * viewport.zoom + viewport.x,
      y: flowY * viewport.zoom + viewport.y,
    }),
    [viewport.x, viewport.y, viewport.zoom],
  );

  if (cursors.size === 0) return null;

  return (
    <div className="remote-cursors-overlay">
      {Array.from(cursors.entries()).map(([peerId, cursor]) => {
        if (!cursor.hasCursor) return null;
        const screen = toScreen(cursor.x, cursor.y);
        return (
          <div
            key={peerId}
            className="remote-cursor"
            style={{
              transform: `translate(${screen.x}px, ${screen.y}px)`,
            }}
          >
            <svg
              width="20"
              height="24"
              viewBox="0 0 20 24"
              fill="none"
              style={{ filter: `drop-shadow(0 1px 2px rgba(0,0,0,0.3))` }}
            >
              <path
                d="M1 1L1 18L6.5 13L12 21L15 19.5L9.5 11.5L17 10L1 1Z"
                fill={cursor.color}
                stroke="white"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
            <span
              className="remote-cursor-label"
              style={{ backgroundColor: cursor.color }}
            >
              {cursor.userName}
            </span>
          </div>
        );
      })}
    </div>
  );
}
