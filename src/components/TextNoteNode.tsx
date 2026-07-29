import { useState, useRef, useEffect } from "react";
import { NodeResizer } from "@xyflow/react";
import type { NodeProps } from "@xyflow/react";
import { useNetStore } from "../store";

export interface TextNoteNodeData {
  text?: string;
}

export function TextNoteNode({ id, data, selected }: NodeProps) {
  const { text = "" } = data as unknown as TextNoteNodeData;
  const updateAnnotation = useNetStore((s) => s.updateAnnotation);
  const resizeAnnotation = useNetStore((s) => s.resizeAnnotation);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const [prevText, setPrevText] = useState(text);
  const taRef = useRef<HTMLTextAreaElement>(null);

  if (prevText !== text) {
    setPrevText(text);
    setDraft(text);
  }

  const autoResize = () => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = ta.scrollHeight + "px";
  };

  useEffect(() => {
    if (editing) {
      taRef.current?.focus();
      taRef.current?.select();
      autoResize();
    }
  }, [editing]);

  const commit = () => {
    setEditing(false);
    if (draft !== text) updateAnnotation(id, draft);
  };

  return (
    <div
      className={`text-note-node${selected ? " text-note-node--selected" : ""}`}
      onDoubleClick={(e) => { e.stopPropagation(); setEditing(true); }}
    >
      <NodeResizer
        isVisible={selected}
        minWidth={120}
        minHeight={32}
        handleStyle={{ width: 8, height: 8 }}
        lineStyle={{ borderWidth: 1 }}
        onResize={(_e, { width }) => resizeAnnotation(id, width)}
      />
      {editing ? (
        <textarea
          ref={taRef}
          className="text-note-editor"
          value={draft}
          onChange={(e) => { setDraft(e.target.value); autoResize(); }}
          onBlur={commit}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") { setEditing(false); setDraft(text); }
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); commit(); }
          }}
        />
      ) : (
        <div className="text-note-content">
          {text || <span className="text-note-placeholder">Double-click to add note</span>}
        </div>
      )}
    </div>
  );
}
