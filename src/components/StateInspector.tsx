import { useMemo, useState } from "react";
import { useNetStore } from "../store";
import type { NodeId } from "../types";
import { computeEnabled } from "../utils/computeEnabled";
import { collectRefSubnets } from "../utils/fileIO";
import { getLocalName } from "../utils/namespace";

function CollapsibleJson({ label, data, defaultOpen = false }: { label: string; data: Record<string, unknown>; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const keys = Object.keys(data);
  if (keys.length === 0) return null;

  return (
    <div className="inspector-section">
      <button className="inspector-toggle" onClick={() => setOpen(!open)}>
        <span className="inspector-toggle-arrow">{open ? "▾" : "▸"}</span>
        {label} ({keys.length})
      </button>
      {open && (
        <pre className="inspector-json">{JSON.stringify(data, null, 2)}</pre>
      )}
    </div>
  );
}

interface Change {
  id: NodeId;
  from: number;
  to: number;
}

interface ChangeTreeNode {
  children: Map<string, ChangeTreeNode>;
  change?: Change;
}

function buildChangeTree(changes: Change[]): ChangeTreeNode {
  const root: ChangeTreeNode = { children: new Map() };
  for (const change of changes) {
    const parts = change.id.split(".");
    let node = root;
    for (const part of parts) {
      if (!node.children.has(part)) {
        node.children.set(part, { children: new Map() });
      }
      node = node.children.get(part)!;
    }
    node.change = change;
  }
  return root;
}

function ChangeTree({ tree, gained, depth, onClick }: {
  tree: ChangeTreeNode;
  gained: boolean;
  depth: number;
  onClick: (id: NodeId) => void;
}) {
  const colorClass = gained ? "inspector-change-gained" : "inspector-change-lost";
  return (
    <>
      {[...tree.children.entries()].map(([segment, child]) => {
        if (child.change) {
          return (
            <button
              key={child.change.id}
              className="inspector-change-item"
              style={{ paddingLeft: depth * 12 + 4 }}
              onClick={() => onClick(child.change!.id)}
              title={child.change.id}
            >
              <span className="inspector-change-name">{segment}</span>
              <span className={`inspector-change-diff ${colorClass}`}>
                {child.change.from}&thinsp;→&thinsp;{child.change.to}
              </span>
            </button>
          );
        }
        return (
          <div key={segment}>
            <div className="inspector-tree-branch" style={{ paddingLeft: depth * 12 + 4 }}>
              {segment}
            </div>
            <ChangeTree tree={child} gained={gained} depth={depth + 1} onClick={onClick} />
          </div>
        );
      })}
    </>
  );
}

export function StateInspector() {
  const state = useNetStore((s) => s.state);
  const isTerminal = useNetStore((s) => s.isTerminal);
  const terminalPlace = useNetStore((s) => s.terminalPlace);
  const setSelectedNodeIds = useNetStore((s) => s.setSelectedNodeIds);
  const requestFocusNodes = useNetStore((s) => s.requestFocusNodes);
  const setFocusedSubnet = useNetStore((s) => s.setFocusedSubnet);
  const netSchema = useNetStore((s) => s.netSchema);
  const focusedSubnet = useNetStore((s) => s.focusedSubnet);

  const entry = state?.states[state.current] ?? null;
  const marking = entry?.marking;

  const enabledSet = useMemo(
    () => netSchema && marking ? computeEnabled(netSchema, marking) : new Set<NodeId>(),
    [netSchema, marking],
  );
  const enabledList = useMemo(() => [...enabledSet].sort(), [enabledSet]);

  if (!state || !entry) return null;

  const hasConsumed = entry.consumed && Object.keys(entry.consumed).length > 0;
  const hasProduced = entry.produced && Object.keys(entry.produced).length > 0;
  const hasRichData = hasConsumed || hasProduced || entry.ts;
  const hasEnabled = enabledList.length > 0;

  // Compute marking diff between previous and current state
  const current = state.current;
  const prevMarking = current > 0 ? state.states[current - 1].marking : null;
  const consumed: Change[] = [];
  const produced: Change[] = [];

  if (prevMarking) {
    const allKeys = new Set([...Object.keys(entry.marking), ...Object.keys(prevMarking)]);
    for (const k of allKeys) {
      const before = prevMarking[k as NodeId] ?? 0;
      const after = entry.marking[k as NodeId] ?? 0;
      if (after < before) consumed.push({ id: k as NodeId, from: before, to: after });
      else if (after > before) produced.push({ id: k as NodeId, from: before, to: after });
    }
  }

  const hasDiff = consumed.length > 0 || produced.length > 0;
  const showInspector = hasRichData || hasDiff || (entry.fired !== null);
  if (!showInspector) return null;

  const consumedTree = buildChangeTree(consumed);
  const producedTree = buildChangeTree(produced);

  const focusNode = (id: NodeId) => {
    if (!netSchema) return;

    // Find the deepest ref subnet that contains this node
    const allRefs = collectRefSubnets(netSchema, "", true);
    const allRefPrefixes = Object.keys(allRefs);
    let targetScope = "";
    for (const prefix of allRefPrefixes) {
      if (id.startsWith(prefix + ".") && prefix.length > targetScope.length) {
        targetScope = prefix;
      }
    }

    if (targetScope !== focusedSubnet) {
      // Set focus request first so the scope-change fitView is suppressed
      requestFocusNodes([id]);
      setFocusedSubnet(targetScope);
      setSelectedNodeIds([id]);
    } else {
      setSelectedNodeIds([id]);
      requestFocusNodes([id]);
    }
  };

  const isAtEnd = state.current === state.states.length - 1;

  return (
    <div className="side-panel-section state-inspector">
      <div className="side-panel-label">
        Step {state.current + 1} / {state.states.length}
        {isTerminal && isAtEnd && (
          <span className="inspector-terminal-badge" title={`Terminal: ${terminalPlace}`}>
            Terminal
          </span>
        )}
      </div>
      <div className="inspector-body">
        {entry.ts && (
          <div className="inspector-row">
            <span className="inspector-label">Time</span>
            <span className="inspector-value">{new Date(entry.ts).toLocaleString()}</span>
          </div>
        )}

        {entry.fired && (
          <div className="inspector-row">
            <span className="inspector-label">Fired</span>
            <button
              className="inspector-change-item inspector-fired"
              onClick={() => focusNode(entry.fired!)}
              title={entry.fired}
            >
              {getLocalName(entry.fired)}
            </button>
          </div>
        )}

        {consumed.length > 0 && (
          <div className="inspector-section">
            <span className="inspector-label">Consumed</span>
            <div style={{ marginTop: 4 }}>
              <ChangeTree tree={consumedTree} gained={false} depth={0} onClick={focusNode} />
            </div>
          </div>
        )}

        {produced.length > 0 && (
          <div className="inspector-section">
            <span className="inspector-label">Produced</span>
            <div style={{ marginTop: 4 }}>
              <ChangeTree tree={producedTree} gained={true} depth={0} onClick={focusNode} />
            </div>
          </div>
        )}

        {hasEnabled && (
          <div className="inspector-section">
            <span className="inspector-label">Enabled</span>
            <div className="inspector-enabled-list">
              {enabledList.map((t) => (
                <button
                  key={t}
                  className="inspector-enabled-item"
                  onClick={() => focusNode(t)}
                  title={t}
                >
                  {getLocalName(t)}
                </button>
              ))}
            </div>
          </div>
        )}

        {hasConsumed && (
          <CollapsibleJson label="Consumed" data={entry.consumed as Record<string, unknown>} defaultOpen />
        )}

        {hasProduced && (
          <CollapsibleJson label="Produced" data={entry.produced as Record<string, unknown>} defaultOpen />
        )}
      </div>
    </div>
  );
}
