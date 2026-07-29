import { useState, useCallback } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { useNetStore } from "../store";
import type { NodeId } from "../types";
import { HANDLE_GAP, estimateRefNetHeight } from "./refNetSizing";

import type { RefNetNodeData } from "./refNetSizing";

function Dot({ kind = "normal", filled }: { kind?: string; filled: boolean }) {
  return <span className={`rn-dot rn-dot--${kind}${filled ? " rn-dot--filled" : ""}`} />;
}

function InternalDots({ count }: { count: number }) {
  if (count <= 0) return null;
  if (count <= 8) {
    return (
      <span className="rn-dead-marking-dots">
        {Array.from({ length: count }, (_, i) => (
          <Dot key={i} kind="normal" filled />
        ))}
      </span>
    );
  }
  return (
    <span className="rn-dead-marking-dots">
      <Dot kind="normal" filled />
      <span className="rn-dead-marking-count">{count}</span>
    </span>
  );
}

function PortHandle({ id, type, position, handleClass, style, tooltip }: {
  id: string;
  type: "source" | "target";
  position: Position;
  handleClass: string;
  style: React.CSSProperties;
  tooltip?: string;
}) {
  return (
    <Handle
      type={type}
      position={position}
      id={id}
      className={handleClass}
      style={style}
      data-tooltip={tooltip}
    />
  );
}

export function RefNetNode({ id, data, selected }: NodeProps) {
  const d = data as RefNetNodeData;
  const renameRefSubnet = useNetStore((s) => s.renameRefSubnet);
  const startFire = useNetStore((s) => s.startFire);
  const setFocusedSubnet = useNetStore((s) => s.setFocusedSubnet);
  const toggleRefNodeExpanded = useNetStore((s) => s.toggleRefNodeExpanded);
  const mode = useNetStore((s) => s.mode);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(d.label);

  const isDead = d.transitions.length === 0;
  const markingCount = d.internalMarking ? Object.keys(d.internalMarking).length : 0;
  const nodeHeight = estimateRefNetHeight(
    d.inputs.length, d.outputs.length, d.transitions.length, markingCount,
  );
  const maxPorts = Math.max(d.inputs.length, d.outputs.length);
  const minPortHeight = (maxPorts + 1) * HANDLE_GAP;

  const center = nodeHeight / 2;
  const inSpan = (d.inputs.length - 1) * HANDLE_GAP;
  const outSpan = (d.outputs.length - 1) * HANDLE_GAP;

  const commit = useCallback(() => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed && trimmed !== id) {
      renameRefSubnet(id, trimmed);
    } else {
      setDraft(id);
    }
  }, [draft, id, renameRefSubnet]);

  return (
    <div
      className={`rn-node ${isDead ? "rn-node--dead" : "rn-node--enabled"}${selected ? " rn-node--selected" : ""}`}
      style={{ minHeight: minPortHeight }}
    >
      {d.inputs.map((p, i) => (
        <PortHandle
          key={`in-${p.name}`}
          id={`in-${p.name}`}
          type="target"
          position={Position.Left}
          handleClass={`rn-handle--in${p.tokens > 0 ? " rn-handle--marked" : ""}`}
          style={{ top: center - inSpan / 2 + i * HANDLE_GAP }}
          tooltip={p.name}
        />
      ))}

      {d.outputs.map((p, i) => (
        <PortHandle
          key={`out-${p.name}`}
          id={`out-${p.name}`}
          type="source"
          position={Position.Right}
          handleClass={`rn-handle--out${p.tokens > 0 ? " rn-handle--marked" : ""}`}
          style={{ top: center - outSpan / 2 + i * HANDLE_GAP }}
          tooltip={p.name}
        />
      ))}

      <div className="rn-header">
        {editing ? (
          <input
            className="node-label-input"
            value={draft}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") { setDraft(id); setEditing(false); }
            }}
          />
        ) : (
          <span
            className="rn-label"
            onDoubleClick={() => { setDraft(id); setEditing(true); }}
          >
            {d.label}
          </span>
        )}
        <span className="rn-ref">{d.ref}</span>
        <span className="rn-header-actions">
          {d.hasDeepPorts && (
            <button
              className={`rn-expand-toggle${d.expanded ? " rn-expand-toggle--active" : ""}`}
              title={d.expanded ? "Show direct ports only" : "Show all nested ports"}
              onClick={(e) => { e.stopPropagation(); toggleRefNodeExpanded(id); }}
            >
              {d.expanded ? "⊟" : "⊞"}
            </button>
          )}
          <button className="rn-step-in" title="Step into subnet"
            onClick={(e) => { e.stopPropagation(); setFocusedSubnet(id); }}>↧</button>
        </span>
      </div>

      {isDead ? (
        <div className="rn-dead-content">
          <div className="rn-dead-message">no transitions enabled</div>
          {d.internalMarking && Object.keys(d.internalMarking).length > 0 && (
            <div className="rn-dead-marking">
              {Object.entries(d.internalMarking).map(([place, count]) => (
                <div key={place} className="rn-dead-marking-row">
                  <span className="rn-place-name">{place}</span>
                  <InternalDots count={count} />
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="rn-grid">
          {d.transitions.map((t) => (
            <div
              key={t.name}
              className="rn-card"
              style={{ cursor: mode === "edit" ? "pointer" : undefined }}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => { if (mode === "edit") startFire(`${id}.${t.name}` as NodeId); }}
            >
              <div className="rn-col rn-col--inputs">
                {t.inputs.length > 0 ? t.inputs.map((p) => (
                  <div key={p.name} className="rn-place rn-place--right">
                    <span className="rn-place-name">{p.name}</span>
                    {p.tokens > 1 && <span className="rn-token-count">{p.tokens}</span>}
                    <Dot kind={p.kind} filled={p.kind === "inhibitor" ? p.tokens === 0 : p.tokens > 0} />
                  </div>
                )) : <span className="rn-empty">&#8709;</span>}
              </div>

              <span className="rn-arrow">&rarr;</span>

              <div className="rn-transition">
                <span className="rn-transition-name" style={t.inputs.length === 0 ? { color: 'var(--source)' } : undefined}>{t.name}</span>
                {(t.guard || t.handler) && (
                  <div className="rn-annotations">
                    {t.guard && <span className="rn-guard">{t.guard}</span>}
                    {t.handler && <span className="rn-handler">{t.handler}</span>}
                  </div>
                )}
              </div>

              <span className="rn-arrow">&rarr;</span>

              <div className="rn-col rn-col--outputs">
                {t.outputs.length > 0 ? t.outputs.map((p) => {
                  const kind = p.kind ?? "normal";
                  const filled = kind === "inhibitor" ? p.tokens === 0 : p.tokens > 0;
                  return (
                    <div key={p.name} className="rn-place">
                      <Dot kind={kind} filled={filled} />
                      <span className="rn-place-name">{p.name}</span>
                    </div>
                  );
                }) : <span className="rn-empty">&#8709;</span>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
