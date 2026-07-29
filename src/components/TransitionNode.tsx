import { useState, useCallback } from "react";
import { type NodeProps, useConnection } from "@xyflow/react";
import { useNetStore } from "../store";
import { NodeHandles } from "./NodeHandles";
import type { NodeId } from "../types";
import { useNodeHighlight } from "../agent/Provider";

export interface TransitionNodeData {
  label: string;
  enabled: boolean;
  guard?: string;
  handler?: string;
  timer?: boolean;
  isSource?: boolean;
  [key: string]: unknown;
}

export function TransitionNode({ id, data, selected }: NodeProps) {
  const nodeId = id as NodeId;
  const { label = "", enabled = true, guard, handler, timer, isSource } = data as TransitionNodeData;
  const renameNode = useNetStore((s) => s.renameNode);
  const setTransitionGuard = useNetStore((s) => s.setTransitionGuard);
  const setTransitionHandler = useNetStore((s) => s.setTransitionHandler);
  const setTransitionTimer = useNetStore((s) => s.setTransitionTimer);
  const startFire = useNetStore((s) => s.startFire);
  const firing = useNetStore((s) => s.firingAnimation?.transitionId === id);
  const mode = useNetStore((s) => s.mode);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(label);
  const [editingGuard, setEditingGuard] = useState(false);
  const [guardDraft, setGuardDraft] = useState(guard ?? "");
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

  const commitGuard = useCallback(() => {
    setEditingGuard(false);
    setTransitionGuard(nodeId, guardDraft.trim());
  }, [guardDraft, nodeId, setTransitionGuard]);

  const highlightColor = useNodeHighlight(id);

  return (
    <div className="transition-node" style={highlightColor ? { boxShadow: `0 0 0 3px ${highlightColor}`, borderRadius: 4 } : undefined}>
      <NodeHandles />
      {/* Guard display/edit above the bar */}
      {editingGuard ? (
        <div className="transition-guard-wrapper">
          <div className="auto-size-guard" data-value={guardDraft}>
            <input
              className="transition-guard-input"
              value={guardDraft}
              autoFocus
              placeholder="guard"
              onChange={(e) => setGuardDraft(e.target.value)}
              onBlur={commitGuard}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitGuard();
                if (e.key === "Escape") {
                  setGuardDraft(guard ?? "");
                  setEditingGuard(false);
                }
              }}
            />
          </div>
        </div>
      ) : guard ? (
        <div
          className="transition-guard-wrapper"
          onDoubleClick={(e) => {
            e.stopPropagation();
            setGuardDraft(guard);
            setEditingGuard(true);
          }}
        >
          <span className="transition-guard">[{guard}]</span>
        </div>
      ) : selected ? (
        <div
          className="transition-guard-wrapper transition-guard-wrapper--placeholder"
          onClick={() => {
            setGuardDraft("");
            setEditingGuard(true);
          }}
        >
          <span className="transition-guard transition-guard--placeholder">[+]</span>
        </div>
      ) : null}
      {selected && (
          <div
            className="toggle-handler-wrapper toggle-handler-wrapper--placeholder toggle-handler-wrapper--paired"
            onClick={() => {
              setTransitionHandler(nodeId, handler ? null : id);
            }}
          >
            <span className="toggle-handler toggle-handler--placeholder">[{handler ? "-" : "+"}]</span>
          </div>
      )}
      {selected && (
          <div
            className="toggle-timer-wrapper toggle-timer-wrapper--placeholder toggle-timer-wrapper--paired"
            onClick={() => {
              setTransitionTimer(nodeId, !timer);
            }}
          >
            <span className="toggle-timer toggle-timer--placeholder">
              [{timer ? "-" : "+"}
              <svg className="toggle-timer-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <polyline points="12 7 12 12 15 15" />
              </svg>]
            </span>
          </div>
      )}
      <div
        className={`transition-bar${enabled ? " transition-bar--enabled" : " transition-bar--disabled"}${isSource ? " transition-bar--source" : ""}${selected ? " transition-bar--selected" : ""}${isDropTarget ? " transition-bar--drop-target" : ""}${firing ? " transition-bar--firing" : ""}`}
        onClick={() => { if (enabled && mode === "edit") startFire(nodeId); }}
        style={enabled && mode === "edit" ? { cursor: "pointer" } : undefined}
      >
        {handler && (
          <svg className={`transition-handler-icon${timer ? " transition-handler-icon--dual" : ""}`} viewBox="0 0 24 24" fill="currentColor">
            <path d="M13 2L4 14h7v8l9-12h-7z" />
          </svg>
        )}
        {timer && (
          <svg className={`transition-timer-icon${handler ? " transition-timer-icon--dual" : ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9" />
            <polyline points="12 7 12 12 15 15" />
          </svg>
        )}
      </div>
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
