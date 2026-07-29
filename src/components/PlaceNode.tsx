import { useState, useCallback } from "react";
import { type NodeProps, useConnection, NodeToolbar, Position } from "@xyflow/react";
import { useNetStore } from "../store";
import { NodeHandles } from "./NodeHandles";
import type { NodeId, PlaceInterface } from "../types";
import { useNodeHighlight } from "../agent/Provider";

export interface PlaceNodeData {
  label: string;
  tokens: number;
  placeType?: string;
  terminalActive?: boolean;
  placeInterface?: PlaceInterface;
  [key: string]: unknown;
}

const DOT_POSITIONS: [number, number][] = [
  [0, 0],
  [-8, -8],
  [8, -8],
  [-8, 8],
  [8, 8],
];

function TokenDots({ count }: { count: number }) {
  const showCount = count > 5;
  const dotCount = showCount ? 0 : count;

  return (
    <>
      {DOT_POSITIONS.slice(0, dotCount).map(([x, y], i) => (
        <div
          key={i}
          className="token-dot"
          style={{ transform: `translate(${x}px, ${y}px)` }}
        />
      ))}
      {showCount && (
        <span className="token-count">
          {count}
        </span>
      )}
    </>
  );
}

export function PlaceNode({ id, data, selected }: NodeProps) {
  const nodeId = id as NodeId;
  const { tokens = 0, label = "", placeType, terminalActive, placeInterface } = data as PlaceNodeData;
  const visualType = placeInterface ?? placeType;
  const renameNode = useNetStore((s) => s.renameNode);
  const setPlaceTokens = useNetStore((s) => s.setPlaceTokens);
  const setPlaceInterface = useNetStore((s) => s.setPlaceInterface);
  const mode = useNetStore((s) => s.mode);
  const focusedSubnet = useNetStore((s) => s.focusedSubnet);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(label);
  const connection = useConnection();
  const isDropTarget = connection.inProgress && connection.toNode?.id === id;

  const commit = useCallback(() => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed && trimmed !== id) {
      renameNode(nodeId, trimmed as NodeId);
    } else {
      setDraft(id);
    }
  }, [draft, id, nodeId, renameNode]);

  const showToolbar = selected && mode === "edit";

  const highlightColor = useNodeHighlight(id);

  return (
    <div className="place-node" style={highlightColor ? { boxShadow: `0 0 0 3px ${highlightColor}`, borderRadius: '50%' } : undefined}>
      <NodeHandles />
      <div className={`place-circle${visualType ? ` place-circle--${visualType}` : ""}${selected ? " place-circle--selected" : ""}${isDropTarget ? " place-circle--drop-target" : ""}${terminalActive ? " place-circle--terminal-active" : ""}`}>
        <TokenDots count={tokens} />
      </div>
      {showToolbar && (
        <NodeToolbar position={Position.Top} offset={8}>
          <div className="place-toolbar">
            <button
              className="place-toolbar-btn"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                if (tokens > 0) setPlaceTokens(nodeId, tokens - 1);
              }}
            >
              −
            </button>
            <button
              className="place-toolbar-btn"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setPlaceTokens(nodeId, tokens + 1);
              }}
            >
              +
            </button>
            {!focusedSubnet && (
              <>
                <div className="place-toolbar-sep" />
                <select
                  className="place-toolbar-select"
                  value={placeInterface ?? ""}
                  onPointerDown={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPlaceInterface(nodeId, val ? val as PlaceInterface : undefined);
                  }}
                >
                  <option value="">Normal</option>
                  <option value="input">Input</option>
                  <option value="output">Output</option>
                  <option value="control">Control</option>
                  <option value="awaiting">Awaiting</option>
                </select>
              </>
            )}
          </div>
        </NodeToolbar>
      )}
      <div className="node-label-wrapper">
        {editing ? (
          <div className="auto-size-input" data-value={draft}>
            <input
              className="node-label-input"
              value={draft}
              autoFocus
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === "Enter") commit();
                if (e.key === "Escape") {
                  setDraft(id);
                  setEditing(false);
                }
              }}
            />
          </div>
        ) : (
          <div
            className="node-label"
            onDoubleClick={(e) => {
              e.stopPropagation();
              setDraft(id);
              setEditing(true);
            }}
          >
            {label}
          </div>
        )}
      </div>
    </div>
  );
}
