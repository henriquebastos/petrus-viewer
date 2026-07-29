import { useState, useRef, useEffect, useMemo } from "react";

interface Shortcut {
  key: string;
  description: string;
  category: string;
}

const SHORTCUTS: Shortcut[] = [
  { key: "Cmd+N", description: "New net", category: "File" },
  { key: "Cmd+O", description: "Open file", category: "File" },
  { key: "Cmd+S", description: "Save file", category: "File" },

  { key: "P", description: "Add place", category: "Edit" },
  { key: "T", description: "Add transition", category: "Edit" },
  { key: "N", description: "Add note", category: "Edit" },
  { key: "L", description: "Auto-layout", category: "Edit" },
  { key: "Cmd+Z", description: "Undo", category: "Edit" },
  { key: "Cmd+Shift+Z", description: "Redo", category: "Edit" },
  { key: "Backspace", description: "Delete selected", category: "Edit" },

  { key: "[", description: "Step back", category: "Simulation" },
  { key: "]", description: "Step forward", category: "Simulation" },

  { key: "D", description: "Cycle theme", category: "View" },
  { key: "Escape", description: "Clear selection", category: "View" },
  { key: "Hold Cmd", description: "Disable snap-to-grid", category: "View" },
  { key: "?", description: "Toggle this dialog", category: "View" },
];

const CATEGORIES = ["File", "Edit", "Simulation", "View"];
const CATEGORY_NOTES: Record<string, string> = {
  Edit: "(Disabled during replay/live modes)",
};

interface Props {
  onClose: () => void;
}

export function ShortcutsModal({ onClose }: Props) {
  const [filter, setFilter] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const filtered = useMemo(() => {
    if (!filter) return SHORTCUTS;
    const q = filter.toLowerCase();
    return SHORTCUTS.filter(
      (s) =>
        s.key.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
    );
  }, [filter]);

  const visibleCategories = CATEGORIES.filter((cat) =>
    filtered.some((s) => s.category === cat)
  );

  return (
    <div className="shortcuts-overlay" onMouseDown={onClose}>
      <div className="shortcuts-dialog" onMouseDown={(e) => e.stopPropagation()}>
        <div className="shortcuts-header">
          <span>Keyboard Shortcuts</span>
          <button className="shortcuts-close" onClick={onClose}>&times;</button>
        </div>
        <div className="shortcuts-body">
          <input
            ref={inputRef}
            className="shortcuts-filter"
            type="text"
            placeholder="Filter shortcuts..."
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          {visibleCategories.map((cat) => (
            <div key={cat}>
              <div className="shortcuts-category">
                {cat}
                {CATEGORY_NOTES[cat] && (
                  <span className="shortcuts-category-note">{CATEGORY_NOTES[cat]}</span>
                )}
              </div>
              {filtered
                .filter((s) => s.category === cat)
                .map((s) => (
                  <div key={s.key} className="shortcuts-row">
                    <kbd className="shortcuts-kbd">{s.key}</kbd>
                    <span className="shortcuts-desc">{s.description}</span>
                  </div>
                ))}
            </div>
          ))}
          {filtered.length === 0 && (
            <div className="shortcuts-empty">No matching shortcuts</div>
          )}
        </div>
      </div>
    </div>
  );
}
