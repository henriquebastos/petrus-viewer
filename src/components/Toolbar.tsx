import { useCallback, useEffect, useState } from "react";
import { useNetStore, THEMES, THEME_LABELS, type Theme } from "../store";
import type { NodeId, SavedState } from "../types";
import { saveToFile, parseNetFile, resolveNetFileRefs } from "../utils/fileIO";
import { walkSchema } from "../utils/netpath";
import { saveHandle } from "../utils/idb";
import { parseRuntimeState } from "../utils/temporalState";
import { subscribeCursors, type RemoteCursor } from "../collaboration";
import { TemporalConnect } from "./TemporalConnect";
import { ShortcutsModal } from "./ShortcutsModal";
import { CollabPopover } from "./CollabPopover";
import { buildSavedState } from "../utils/flatFormat";
import { snapshotToFile, getSessionKey, loadSessionFromIDB } from "../store/app/session";
import type { NetSchema } from "../types";
const JSON_TYPES = [{ description: "Petrus JSON", accept: { "application/json": [".json"] } }];

export function Toolbar({ getNewNodePosition }: { getNewNodePosition?: () => [number, number] }) {
  const addPlace = useNetStore((s) => s.addPlace);
  const addTransition = useNetStore((s) => s.addTransition);
  const addAnnotation = useNetStore((s) => s.addAnnotation);
  const autoLayout = useNetStore((s) => s.autoLayout);
  const netSchema = useNetStore((s) => s.netSchema);
  const state = useNetStore((s) => s.state);
  const stepFirst = useNetStore((s) => s.stepFirst);
  const stepBack = useNetStore((s) => s.stepBack);
  const stepForward = useNetStore((s) => s.stepForward);
  const stepLast = useNetStore((s) => s.stepLast);
  const loadFile = useNetStore((s) => s.loadFile);
  const newNet = useNetStore((s) => s.newNet);
  const fileHandle = useNetStore((s) => s.fileHandle);
  const theme = useNetStore((s) => s.theme);
  const setTheme = useNetStore((s) => s.setTheme);
  const schemaUndo = useNetStore((s) => s.schemaUndo);
  const schemaRedo = useNetStore((s) => s.schemaRedo);
  const schemaHistoryCursor = useNetStore((s) => s.schemaHistoryCursor);
  const schemaHistoryLength = useNetStore((s) => s.schemaHistory.length);
  const compressFile = useNetStore((s) => s.compressFile);
  const mode = useNetStore((s) => s.mode);
  const focusedSubnet = useNetStore((s) => s.focusedSubnet);
  const addRefSubnet = useNetStore((s) => s.addRefSubnet);
  const loadRuntimeState = useNetStore((s) => s.loadRuntimeState);
  const loadState = useNetStore((s) => s.loadState);
  const exitReplay = useNetStore((s) => s.exitReplay);
  const exitLive = useNetStore((s) => s.exitLive);
const showShortcuts = useNetStore((s) => s.showShortcuts);
  const toggleShortcuts = useNetStore((s) => s.toggleShortcuts);
  const debugOverlay = useNetStore((s) => s.debugOverlay);
  const toggleDebugOverlay = useNetStore((s) => s.toggleDebugOverlay);
  const collabConnected = useNetStore((s) => s.collabConnected);
  const collabPeerCount = useNetStore((s) => s.collabPeerCount);

  const handleAddPlace = () => {
    if (!netSchema) return;
    const walked = walkSchema(netSchema);
    let n = Object.keys(walked.places).length + 1;
    let id = `p${n}`;
    while (id in walked.places || id in walked.transitions) id = `p${++n}`;
    addPlace(id as NodeId, getNewNodePosition?.() ?? [200, 200]);
  };

  const handleAddTransition = () => {
    if (!netSchema) return;
    const walked = walkSchema(netSchema);
    let n = Object.keys(walked.transitions).length + 1;
    let id = `t${n}`;
    while (id in walked.places || id in walked.transitions) id = `t${++n}`;
    addTransition(id as NodeId, getNewNodePosition?.() ?? [200, 200]);
  };

  const handleAddNote = () => {
    const existing = Object.keys(useNetStore.getState().viewState.annotations ?? {});
    let n = existing.length + 1;
    let id = `__note__${n}`;
    while (existing.includes(id)) id = `__note__${++n}`;
    addAnnotation(id, getNewNodePosition?.() ?? [200, 200]);
  };

  const handleAddRef = useCallback(async () => {
    if (!netSchema) return;
    try {
      const [handle] = await window.showOpenFilePicker({
        types: JSON_TYPES,
        ...(fileHandle ? { startIn: fileHandle } : {}),
      });
      const file = await handle.getFile();
      const text = await file.text();
      const parsed = parseNetFile(text);
      const { file: resolved, refViewStates: rvs } = await resolveNetFileRefs(parsed, window.location.origin + "/" + handle.name);

      const subnetKey = handle.name.replace(/\.json$/i, "").replace(/^net_/, "");
      const refPath = `./${handle.name}`;
      const resolvedSchema: NetSchema = { ...resolved.netSchema, ref: refPath };
      const refViewState = resolved.viewState ?? undefined;

      addRefSubnet(subnetKey, resolvedSchema, getNewNodePosition?.() ?? [200, 200], refViewState, rvs);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      console.error("Failed to add ref:", err);
      window.alert(err instanceof Error ? err.message : "Failed to add ref");
    }
  }, [netSchema, fileHandle, addRefSubnet, getNewNodePosition]);

  const handleNew = useCallback(() => {
    const name = window.prompt("Net name:", "untitled");
    if (!name) return;
    newNet(name);
  }, [newNet]);

  const [showStatesMenu, setShowStatesMenu] = useState(false);
  const handleOpen = useCallback(async () => {
    try {
      const [handle] = await window.showOpenFilePicker({
        types: JSON_TYPES,
        ...(fileHandle ? { startIn: fileHandle } : {}),
      });
      const file = await handle.getFile();
      const text = await file.text();
      const parsed = parseNetFile(text);
      const { file: data, refViewStates: rvs } = await resolveNetFileRefs(parsed, window.location.origin + "/" + handle.name);
      loadFile(data, handle, rvs);
      await saveHandle(handle);
      // Async restore session from IDB
      try {
        const key = getSessionKey(handle, data.netSchema);
        const session = await loadSessionFromIDB(key);
        if (session) useNetStore.getState().restoreSession(session);
      } catch { /* session restore failed — continue with fresh history */ }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      console.error("Failed to open file:", err);
      window.alert(err instanceof Error ? err.message : "Failed to open file");
    }
  }, [loadFile, fileHandle]);

  const handleSave = useCallback(async () => {
    const store = useNetStore.getState();
    const file = snapshotToFile(store);
    if (!file) return;
    try {
      await saveToFile(file, store.fileHandle, store.setFileHandle);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      console.error("Failed to save:", err);
      window.alert(err instanceof Error ? err.message : "Failed to save");
    }
  }, []);

  const doLoadSavedState = useCallback((savedState: SavedState) => {
    loadState({ net: savedState.net, states: [{ fired: null, marking: savedState.marking, context: savedState.context }], current: 0 });
  }, [loadState]);

  const handleExportState = useCallback(async () => {
    setShowStatesMenu(false);
    const store = useNetStore.getState();
    const { netSchema, state } = store;
    if (!netSchema || !state) return;
    const saved = buildSavedState(netSchema.name, netSchema.name, state);
    const json = JSON.stringify(saved, null, 2) + "\n";
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: `${netSchema.name}.state.json`,
        types: JSON_TYPES,
        ...(fileHandle ? { startIn: fileHandle } : {}),
      });
      const writable = await handle.createWritable();
      await writable.write(json);
      await writable.close();
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      window.alert(err instanceof Error ? err.message : "Failed to export state");
    }
  }, [fileHandle]);

  const handleImportState = useCallback(async () => {
    try {
      const [handle] = await window.showOpenFilePicker({
        types: JSON_TYPES,
        ...(fileHandle ? { startIn: fileHandle } : {}),
      });
      const file = await handle.getFile();
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;

      // SavedState format: has "name", "net", "marking", "context" but no "history"
      if (typeof parsed.net === "string" && parsed.marking && parsed.context !== undefined && !parsed.history) {
        const savedState = parsed as unknown as SavedState;
        doLoadSavedState(savedState);
        return;
      }

      const rs = parseRuntimeState(text);
      loadRuntimeState(rs);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      window.alert(err instanceof Error ? err.message : "Failed to import state");
    }
  }, [loadRuntimeState, doLoadSavedState, fileHandle]);

  // Close states menu on outside click
  useEffect(() => {
    if (!showStatesMenu) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest(".states-menu-wrapper")) setShowStatesMenu(false);
    };
    document.addEventListener("click", handler, { capture: true });
    return () => document.removeEventListener("click", handler, { capture: true });
  }, [showStatesMenu]);

  const [showConnect, setShowConnect] = useState(false);
  const [showCollab, setShowCollab] = useState(false);
  const [remotePeers, setRemotePeers] = useState<Map<string, RemoteCursor>>(new Map());

  useEffect(() => {
    return subscribeCursors((cursors) => setRemotePeers(new Map(cursors)));
  }, []);

  const current = state?.current ?? 0;
  const total = state?.states.length ?? 0;
  const canBack = current > 0;
  const canForward = current < total - 1;

  const canUndo = schemaHistoryCursor > 0;
  const canRedo = schemaHistoryCursor < schemaHistoryLength - 1;
  const isReplay = mode === "replay";
  const isLive = mode === "live";
  const isReadOnly = isReplay || isLive;
  const isScoped = focusedSubnet !== "";


  return (
    <div className="toolbar">
      <button data-shortcut="new" onClick={handleNew} title="New empty net (Ctrl+N)">New</button>
      <button data-shortcut="open" onClick={handleOpen} title="Open file (Ctrl+O)">Open</button>
      <button onClick={handleSave} title="Save file (Ctrl+S)">Save</button>
      {!isReadOnly && (
        <button onClick={compressFile} title="Reset history and state, keep current schema">Compress</button>
      )}

      <span className="toolbar-sep" />

      {collabConnected && (
        <>
          <span className="collab-badge-wrapper">
            <button
              className="collab-badge"
              onClick={() => setShowCollab((v) => !v)}
              title={`${collabPeerCount} other user${collabPeerCount !== 1 ? "s" : ""} connected`}
            >
              Collab ({collabPeerCount})
            </button>
            {showCollab && (
              <CollabPopover
                peerCount={collabPeerCount}
                peers={[...remotePeers.values()].map((c) => ({ name: c.userName, color: c.color }))}
                onClose={() => setShowCollab(false)}
              />
            )}
          </span>
          <span className="toolbar-sep" />
        </>
      )}

      {!isReadOnly && !isScoped && (
        <>
          {!collabConnected && (
            <>
              <button disabled={!canUndo} onClick={schemaUndo} title="Undo (Ctrl+Z)">Undo</button>
              <button disabled={!canRedo} onClick={schemaRedo} title="Redo (Ctrl+Shift+Z)">Redo</button>
              <span className="toolbar-sep" />
            </>
          )}
          <button onClick={handleAddPlace} title="Add place (P)">+ Place</button>
          <button onClick={handleAddTransition} title="Add transition (T)">+ Transition</button>
          <button onClick={handleAddRef} title="Import ref subnet">+ Ref</button>
          <button onClick={handleAddNote} title="Add text note (N)">+ Note</button>
          <button onClick={autoLayout} title="Auto-arrange nodes (L)">Layout</button>
          <span className="toolbar-sep" />
        </>
      )}

      {isReplay && (
        <>
          <span className="replay-badge">Replay</span>
          <button onClick={exitReplay}>Exit Replay</button>
          <span className="toolbar-sep" />
        </>
      )}

      {isLive && (
        <>
          <span className="live-badge">Live</span>
          <button onClick={exitLive}>Exit Live</button>
          <span className="toolbar-sep" />
        </>
      )}

      <button
        className="sim-btn"
        disabled={!canBack || isLive}
        onClick={stepFirst}
        title="Jump to first state"
      >
        ◀◀
      </button>
      <button
        className="sim-btn"
        disabled={!canBack || isLive}
        onClick={stepBack}
        title="Step back ([)"
      >
        ◀
      </button>
      <span className="sim-step">
        {current + 1} / {total}
      </span>
      <button
        className="sim-btn"
        disabled={!canForward || isLive}
        onClick={stepForward}
        title="Step forward (])"
      >
        ▶
      </button>
      <button
        className="sim-btn"
        disabled={!canForward || isLive}
        onClick={stepLast}
        title="Jump to last state"
      >
        ▶▶
      </button>


      <span className="toolbar-sep" />

      <span className="states-menu-wrapper">
        <button onClick={() => setShowStatesMenu((v) => !v)} title="Import / Export state">State ▾</button>
        {showStatesMenu && (
          <div className="states-menu">
            <button className="states-menu-item" onClick={() => { setShowStatesMenu(false); handleImportState(); }}>Import…</button>
            <button className="states-menu-item" onClick={handleExportState}>Export…</button>
          </div>
        )}
      </span>
      <button onClick={() => setShowConnect(true)} title="Connect to running Temporal workflow">Connect</button>

      <span className="toolbar-sep" />

      <select
        className="theme-select"
        value={theme}
        onChange={(e) => setTheme(e.target.value as Theme)}
        title="Theme (D to cycle)"
      >
        {THEMES.map((t) => (
          <option key={t} value={t}>{THEME_LABELS[t]}</option>
        ))}
      </select>

      <button
        onClick={toggleDebugOverlay}
        title="Toggle debug overlay"
        style={debugOverlay ? { background: "var(--accent)", color: "var(--bg)" } : undefined}
      >🐛</button>
      <button onClick={toggleShortcuts} title="Keyboard shortcuts (?)">?</button>

      {showConnect && <TemporalConnect onClose={() => setShowConnect(false)} />}
      {showShortcuts && <ShortcutsModal onClose={toggleShortcuts} />}
    </div>
  );
}
