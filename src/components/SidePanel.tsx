import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import Editor from "@monaco-editor/react";
import { useNetStore, initialState } from "../store";
import { useEffectiveDark } from "../utils/useEffectiveDark";
import { compactJson } from "../utils/compactJson";
import { StateInspector } from "./StateInspector";
import { StateTimeline } from "./StateTimeline";
import type { NetSchema, NetState } from "../types";

export function SidePanel() {
  const netSchema = useNetStore((s) => s.netSchema);
  const state = useNetStore((s) => s.state);
  const loadNet = useNetStore((s) => s.loadNet);
  const loadState = useNetStore((s) => s.loadState);
  const mode = useNetStore((s) => s.mode);
  const fileHandle = useNetStore((s) => s.fileHandle);
  const isDark = useEffectiveDark();

  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem("petrinet-sidebar-collapsed") === "true"; } catch { return false; }
  });
  const [width, setWidth] = useState(() => {
    try { const v = localStorage.getItem("petrinet-sidebar-width"); return v ? Math.max(200, Math.min(600, Number(v))) : 350; } catch { return 350; }
  });
  const [error, setError] = useState<string | null>(null);

  const storeUpdateRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Combined JSON: { "netSchema": ..., "state": ... }
  const combinedJson = useMemo(() => {
    if (!netSchema) return "";
    return compactJson({ netSchema, state: state ?? null });
  }, [netSchema, state]);

  const onChange = useCallback(
    (value: string | undefined) => {
      if (!value || storeUpdateRef.current) {
        storeUpdateRef.current = false;
        return;
      }
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        try {
          const parsed = JSON.parse(value) as { netSchema?: NetSchema; state?: NetState };

          if (parsed.netSchema) {
            if (!parsed.netSchema.name || !parsed.netSchema.places || !parsed.netSchema.transitions || !Array.isArray(parsed.netSchema.arcs)) {
              setError("netSchema: missing name, places, transitions, or arcs");
              return;
            }
            const schema: NetSchema = {
              ...parsed.netSchema,
              subnets: parsed.netSchema.subnets ?? {},
            };
            storeUpdateRef.current = true;
            loadNet(schema);
          }

          const effectiveSchema = parsed.netSchema ?? useNetStore.getState().netSchema;
          if (parsed.state && Array.isArray(parsed.state.states) && typeof parsed.state.current === "number") {
            storeUpdateRef.current = true;
            loadState(parsed.state);
          } else if (effectiveSchema && (!parsed.state || parsed.state === null)) {
            storeUpdateRef.current = true;
            loadState(initialState(effectiveSchema));
          }

          setError(null);
        } catch (e) {
          setError((e as Error).message);
        }
      }, 500);
    },
    [loadNet, loadState]
  );

  useEffect(() => {
    return () => clearTimeout(timerRef.current);
  }, []);

  useEffect(() => {
    try { localStorage.setItem("petrinet-sidebar-collapsed", String(collapsed)); } catch { /* */ }
  }, [collapsed]);

  useEffect(() => {
    try { localStorage.setItem("petrinet-sidebar-width", String(width)); } catch { /* */ }
  }, [width]);

  // Resize logic
  const resizing = useRef(false);
  const onResizeStart = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    resizing.current = true;
    const startX = e.clientX;
    const startWidth = width;

    const onMove = (ev: PointerEvent) => {
      if (!resizing.current) return;
      const newWidth = Math.min(600, Math.max(200, startWidth + (ev.clientX - startX)));
      setWidth(newWidth);
    };

    const onUp = () => {
      resizing.current = false;
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
    };

    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
  }, [width]);

  return (
    <>
      <div
        className={`side-panel${collapsed ? " side-panel--collapsed" : ""}`}
        style={collapsed ? undefined : { width }}
      >
        <div className="side-panel-label">
          {netSchema?.name ?? ""}
          {fileHandle && <span className="side-panel-filename">{fileHandle.name}</span>}
          {error && <span className="side-panel-error" title={error}>!</span>}
        </div>
        <div className="side-panel-editors">
          <StateInspector />
          <StateTimeline />
          {mode === "edit" && (
            <div className="side-panel-section">
              <Editor
                language="json"
                value={combinedJson}
                onChange={onChange}
                theme={isDark ? "vs-dark" : "vs-light"}
                options={{
                  minimap: { enabled: false },
                  fontSize: 12,
                  lineNumbers: "off",
                  scrollBeyondLastLine: false,
                  wordWrap: "on",
                  tabSize: 2,
                  automaticLayout: true,
                  folding: true,
                }}
              />
            </div>
          )}
        </div>
        <div className="side-panel-resize" onPointerDown={onResizeStart} />
      </div>
      <button
        className="side-panel-toggle"
        onClick={() => setCollapsed((c) => !c)}
        title={collapsed ? "Show panel" : "Hide panel"}
        style={collapsed ? { left: 0 } : { left: width }}
      >
        {collapsed ? "▶" : "◀"}
      </button>
    </>
  );
}
