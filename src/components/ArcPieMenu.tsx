import { useMemo } from "react";
import { useNetStore } from "../store";
import { walkSchema } from "../utils/netpath";
import type { ArcKind } from "../types";

export function ArcPieMenu() {
  const selectedEdge = useNetStore((s) => s.selectedEdge);
  const netSchema = useNetStore((s) => s.netSchema);
  const updateArc = useNetStore((s) => s.updateArc);
  const deleteArc = useNetStore((s) => s.deleteArc);
  const reconnectArc = useNetStore((s) => s.reconnectArc);

  const walked = useMemo(() => netSchema ? walkSchema(netSchema) : null, [netSchema]);

  if (!selectedEdge || !netSchema || !walked) return null;

  const { source, target, kind, weight, clickX, clickY } = selectedEdge;
  const isInputArc = source in walked.places;

  // Swap is only allowed if the resulting arc direction is valid for the kind.
  // "inhibitor" and "read" are only valid on input arcs (place → transition),
  // so swapping an output arc (transition → place) to input is always fine,
  // but swapping an input arc with inhibitor/read kind would make it output — not allowed.
  const canSwap = kind === "normal" || !isInputArc;

  const canvasEl = document.querySelector(".canvas");
  const canvasRect = canvasEl?.getBoundingClientRect();
  const left = (clickX ?? 0) - (canvasRect?.left ?? 0);
  const top = (clickY ?? 0) - (canvasRect?.top ?? 0);

  const handleSwap = () => {
    if (!canSwap) return;
    reconnectArc(source, target, target, source);
  };

  return (
    <div
      className="arc-toolbar"
      style={{ left, top }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Weight controls */}
      <div className="arc-toolbar-group arc-toolbar-weight">
        <button
          className="arc-toolbar-btn"
          onClick={() => {
            const w = Math.max(1, weight - 1);
            updateArc(source, target, { weight: w });
          }}
        >
          −
        </button>
        <span className="arc-toolbar-weight-value">{weight}</span>
        <button
          className="arc-toolbar-btn"
          onClick={() => updateArc(source, target, { weight: weight + 1 })}
        >
          +
        </button>
      </div>

      {/* Type selector */}
      <select
        className="arc-toolbar-select"
        value={kind}
        onChange={(e) => updateArc(source, target, { kind: e.target.value as ArcKind })}
      >
        <option value="normal">normal</option>
        <option value="inhibitor" disabled={!isInputArc}>inhibitor</option>
        <option value="read" disabled={!isInputArc}>read</option>
      </select>

      {/* Swap direction */}
      <button
        className="arc-toolbar-btn arc-toolbar-swap"
        title="Swap arc direction"
        disabled={!canSwap}
        onClick={handleSwap}
      >
        <svg width="14" height="14" viewBox="0 0 14 14">
          <path d="M3 4h8M8 1l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M11 10H3M6 7l-3 3 3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {/* Delete */}
      <button
        className="arc-toolbar-btn arc-toolbar-delete"
        title="Delete arc"
        onClick={() => deleteArc(source, target)}
      >
        <svg width="14" height="14" viewBox="0 0 14 14">
          <line x1="2" y1="2" x2="12" y2="12" stroke="currentColor" strokeWidth="2" />
          <line x1="12" y1="2" x2="2" y2="12" stroke="currentColor" strokeWidth="2" />
        </svg>
      </button>
    </div>
  );
}
