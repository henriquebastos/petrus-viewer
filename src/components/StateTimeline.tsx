import { useEffect, useRef } from "react";
import { useNetStore } from "../store";

function MarkingDisplay({
  marking,
  prevMarking,
}: {
  marking: Record<string, number>;
  prevMarking: Record<string, number> | null;
}) {
  const entries = Object.keys(marking)
    .filter((k) => (marking[k] ?? 0) > 0)
    .sort();

  if (entries.length === 0) return <span className="state-timeline-marking-empty">empty</span>;

  return (
    <span className="state-timeline-marking">
      {entries.map((k, i) => {
        const cur = marking[k] ?? 0;
        const prev = prevMarking ? (prevMarking[k] ?? 0) : null;
        const changed = prev !== null && cur !== prev;
        return (
          <span
            key={k}
            className={changed ? "state-timeline-marking-changed" : "state-timeline-marking-unchanged"}
          >
            {i > 0 && ", "}
            {k}: {cur}
          </span>
        );
      })}
    </span>
  );
}

export function StateTimeline() {
  const state = useNetStore((s) => s.state);
  const mode = useNetStore((s) => s.mode);
  const isTerminal = useNetStore((s) => s.isTerminal);
  const terminalPlace = useNetStore((s) => s.terminalPlace);
  const jumpToState = useNetStore((s) => s.jumpToState);

  const currentRef = useRef<HTMLDivElement>(null);
  const currentIndex = state?.current;

  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [currentIndex]);

  if (mode === "edit" || !state) return null;

  const isAtEnd = state.current === state.states.length - 1;

  return (
    <div className="side-panel-section state-timeline-container">
      <div className="side-panel-label">
        States — {state.current + 1} / {state.states.length}
        {isTerminal && isAtEnd && (
          <span className="inspector-terminal-badge" title={`Terminal: ${terminalPlace}`}>
            Terminal
          </span>
        )}
      </div>
      <div className="state-timeline">
        {state.states.map((entry, i) => {
          const isCurrent = i === state.current;
          const prevEntry = i > 0 ? state.states[i - 1] : null;
          return (
            <div
              key={i}
              ref={isCurrent ? currentRef : undefined}
              className={`state-timeline-row${isCurrent ? " state-timeline-row--current" : ""}`}
              onClick={() => jumpToState(i)}
            >
              <div className="state-timeline-row-header">
                <span className="state-timeline-step">{i + 1}</span>
                <span className="state-timeline-fired">
                  {entry.fired ?? "Initial"}
                </span>
              </div>
              <MarkingDisplay
                marking={entry.marking}
                prevMarking={prevEntry?.marking ?? null}
              />
              {entry.enabled && entry.enabled.length > 0 && (
                <div className="state-timeline-enabled">
                  {entry.enabled.map((t) => (
                    <span key={t} className="state-timeline-enabled-pill">{t}</span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
