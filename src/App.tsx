import { useEffect, useMemo, useCallback, useRef, useState } from "react";
import {
  ReactFlow,
  Controls,
  applyNodeChanges,
  applyEdgeChanges,
  type NodeTypes,
  type EdgeTypes,
  type NodeChange,
  type EdgeChange,
  type Connection,
  type Node,
  type Edge,
  type ReactFlowInstance,
  ConnectionMode,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import type { NodeId, NetSchema } from "./types";
import { useNetStore, THEMES } from "./store";
import { AgentProvider } from "./agent/Provider";
import { toReactFlow } from "./utils/toReactFlow";
import { computeEnabled } from "./utils/computeEnabled";
import { saveToFile, parseNetFile, resolveNetFileRefs, collectRefSubnets } from "./utils/fileIO";
import { walkSchema } from "./utils/netpath";
import { loadHandle } from "./utils/idb";
import { snapshotToFile, getSessionKey, loadSessionFromIDB } from "./store/app/session";
import { PlaceNode } from "./components/PlaceNode";
import { TransitionNode } from "./components/TransitionNode";
import { GroupNode } from "./components/GroupNode";
import { RefNetNode } from "./components/RefNetNode";
import { TextNoteNode } from "./components/TextNoteNode";
import { Breadcrumb } from "./components/Breadcrumb";
import { Toolbar } from "./components/Toolbar";
import { ArcPieMenu } from "./components/ArcPieMenu";
import { RoutedEdge } from "./components/RoutedEdge";
import { NodeRectsProvider } from "./components/NodeRectsContext";
import { DebugBounds } from "./components/DebugBounds";
import { SidePanel } from "./components/SidePanel";
import { RemoteCursors } from "./components/RemoteCursors";
import {
  connect as collabConnect,
  disconnect as collabDisconnect,
  broadcastCursor,
  broadcastSchema,
  subscribeSchema,
  subscribeSchemaRequest,
  sendSchemaResponse,
  requestSchemaFromPeers,
  waitForPeers,
  subscribeStatus,
} from "./collaboration";
import type { ArcKind } from "./types";
import { setDragging } from "./utils/dragState";
import { computeAlignSnap, type SnapLine } from "./utils/alignSnap";
import { AlignGuides } from "./components/AlignGuides";
import "./App.css";

const GROUP_PREFIX = "__group__";

/** Distance from point p to the line segment a→b. */
function segDist(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/**
 * Resolve a ReactFlow connection endpoint to an absolute place/transition ID.
 * For ref-net port handles, the node ID is the ref-net box and the handle
 * encodes the interface place name (e.g., "in-pending" → "refNode.pending").
 */
function resolveRefPort(
  nodeId: string,
  handleId: string | null,
  walked: { places: Record<string, unknown>; transitions: Record<string, unknown> },
): string {
  if (nodeId in walked.places || nodeId in walked.transitions) return nodeId;
  if (handleId) {
    const relName = handleId.startsWith("in-") ? handleId.slice(3)
      : handleId.startsWith("out-") ? handleId.slice(4)
      : null;
    if (relName) {
      const absPath = nodeId + "." + relName;
      if (absPath in walked.places) return absPath;
    }
  }
  return nodeId;
}

const NOTE_PREFIX = "__note__";
const COLLAB_ENABLED = import.meta.env.VITE_COLLAB_ENABLED === "true";

const nodeTypes: NodeTypes = {
  place: PlaceNode,
  transition: TransitionNode,
  "namespace-group": GroupNode,
  "ref-net": RefNetNode,
  "text-note": TextNoteNode,
};

const edgeTypes: EdgeTypes = {
  routed: RoutedEdge,
};

function App() {
  const netSchema = useNetStore((s) => s.netSchema);
  const viewState = useNetStore((s) => s.viewState);
  const state = useNetStore((s) => s.state);
  const loadNet = useNetStore((s) => s.loadNet);
  const loadFile = useNetStore((s) => s.loadFile);
  const addArc = useNetStore((s) => s.addArc);
  const deleteArc = useNetStore((s) => s.deleteArc);
  const reconnectArc = useNetStore((s) => s.reconnectArc);
  const updateLayouts = useNetStore((s) => s.updateLayouts);
  const commitLayout = useNetStore((s) => s.commitLayout);
  const setSelectedEdge = useNetStore((s) => s.setSelectedEdge);
  const selectedEdge = useNetStore((s) => s.selectedEdge);
  const selectedNodeIds = useNetStore((s) => s.selectedNodeIds);
  const setSelectedNodeIds = useNetStore((s) => s.setSelectedNodeIds);
  const addPlace = useNetStore((s) => s.addPlace);
  const addTransition = useNetStore((s) => s.addTransition);
  const schemaUndo = useNetStore((s) => s.schemaUndo);
  const schemaRedo = useNetStore((s) => s.schemaRedo);
  const updateArcWaypoints = useNetStore((s) => s.updateArcWaypoints);

  const loadState = useNetStore((s) => s.loadState);
  const mode = useNetStore((s) => s.mode);
  const terminalPlace = useNetStore((s) => s.terminalPlace);
  const isTerminal = useNetStore((s) => s.isTerminal);
  const focusedSubnet = useNetStore((s) => s.focusedSubnet);
  const refViewStates = useNetStore((s) => s.refViewStates);
  const expandedRefNodes = useNetStore((s) => s.expandedRefNodes);
  const fileLoadGen = useNetStore((s) => s.fileLoadGen);

  // fitView callback stored in state (not a ref) so effects can safely use it
  const [fitView, setFitView] = useState<((opts?: { duration?: number }) => void) | null>(null);

  // Modifier key tracking
  const modHeldRef = useRef(false);   // Cmd/Ctrl for alignment snap
  const shiftHeldRef = useRef(false); // Shift for cumulative selection
  const [alignGuides, setAlignGuides] = useState<SnapLine[]>([]);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) modHeldRef.current = true;
      if (e.shiftKey) shiftHeldRef.current = true;
    };
    const up = (e: KeyboardEvent) => {
      if (!e.metaKey && !e.ctrlKey) { modHeldRef.current = false; setAlignGuides([]); }
      if (!e.shiftKey) shiftHeldRef.current = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, []);

  // Edge double-click detection (manual, since ArcPieMenu blocks the 2nd click)
  const lastEdgeClickRef = useRef<{ edgeId: string; time: number; event: React.MouseEvent } | null>(null);

  // Connection drag tracking
  const connectingRef = useRef<{ nodeId: string; handleId: string | null } | null>(null);
  const connectSucceededRef = useRef(false);
  const rfInstanceRef = useRef<ReactFlowInstance<Node, Edge> | null>(null);

  // Track last mouse position in flow coordinates for placing new nodes near cursor
  const lastMouseFlowPosRef = useRef<[number, number] | null>(null);

  const getViewportCenter = useCallback((): [number, number] => {
    const rf = rfInstanceRef.current;
    if (!rf) return [200, 200];
    const container = document.querySelector(".react-flow");
    if (!container) return [200, 200];
    const { width, height } = container.getBoundingClientRect();
    const pos = rf.screenToFlowPosition({ x: width / 2, y: height / 2 });
    return [pos.x, pos.y];
  }, []);

  const getNewNodePosition = useCallback((): [number, number] => {
    return lastMouseFlowPosRef.current ?? getViewportCenter();
  }, [getViewportCenter]);

  // Focus-node request: select + pan/zoom to requested nodes
  const focusNodeRequest = useNetStore((s) => s.focusNodeRequest);
  const requestFocusNodes = useNetStore((s) => s.requestFocusNodes);
  useEffect(() => {
    if (!focusNodeRequest || focusNodeRequest.length === 0) return;
    // Small delay so scope-change renders new nodes before fitView
    const timer = setTimeout(() => {
      rfInstanceRef.current?.fitView({
        nodes: focusNodeRequest.map((id) => ({ id })),
        duration: 400,
        padding: 0.8,
        maxZoom: 1.5,
      });
      requestFocusNodes(null);
    }, 80);
    return () => clearTimeout(timer);
  }, [focusNodeRequest, requestFocusNodes]);

  // fitView on scope change or file load
  const prevFocusedRef = useRef(focusedSubnet);
  const prevLoadGenRef = useRef(fileLoadGen);
  useEffect(() => {
    if (focusedSubnet !== prevFocusedRef.current || fileLoadGen !== prevLoadGenRef.current) {
      prevFocusedRef.current = focusedSubnet;
      prevLoadGenRef.current = fileLoadGen;
      // Skip generic fitView if a specific node focus is pending
      if (!useNetStore.getState().focusNodeRequest?.length) {
        setTimeout(() => fitView?.({ duration: 300 }), 50);
      }
    }
  }, [focusedSubnet, fileLoadGen, fitView]);

  // Startup: in standalone mode load local state; in collab mode connect first,
  // request schema from peers, then fall back to local.
  const setCollabStatus = useNetStore((s) => s.setCollabStatus);
  const applyRemoteSchema = useNetStore((s) => s.applyRemoteSchema);
  const collabConnected = useNetStore((s) => s.collabConnected);
  const isRemoteUpdateRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    /** After loading a file, asynchronously restore session data from IDB. */
    async function restoreSessionAsync(handle: FileSystemFileHandle | null, schema: NetSchema) {
      try {
        const key = getSessionKey(handle, schema);
        const session = await loadSessionFromIDB(key);
        if (!cancelled && session) {
          useNetStore.getState().restoreSession(session);
        }
      } catch {
        // Session restore failed — continue with fresh history
      }
    }

    async function loadLocal() {
      // 0. Check if server has a file to open (CLI: petrus <file>)
      try {
        const openResp = await fetch("/__petrus/open-file");
        if (openResp.ok && openResp.status === 200) {
          const { path: filePath, content, sourceUrl } = await openResp.json();
          if (content) {
            const parsed = parseNetFile(content);
            // Use sourceUrl (remote origin) for ref resolution if available,
            // otherwise fall back to the local file path
            const baseUrl = sourceUrl || (filePath ? "file://" + filePath : window.location.href);
            const { file: data, refViewStates: rvs } = await resolveNetFileRefs(parsed, baseUrl);
            if (!cancelled) {
              loadFile(data, null, rvs);
              void restoreSessionAsync(null, data.netSchema);
            }
            return;
          }
        }
      } catch {
        // No open-file endpoint (production build) or error — fall through
      }

      // 1. Try persisted file handle from IndexedDB
      try {
        const handle = await loadHandle();
        if (handle) {
          const permission = await handle.requestPermission({ mode: "readwrite" });
          if (permission === "granted") {
            const file = await handle.getFile();
            const text = await file.text();
            const parsed = parseNetFile(text);
            const { file: data, refViewStates: rvs } = await resolveNetFileRefs(parsed, window.location.origin + "/" + handle.name);
            if (!cancelled) {
              loadFile(data, handle, rvs);
              void restoreSessionAsync(handle, data.netSchema);
            }
            return;
          }
        }
      } catch {
        // Handle retrieval or permission failed — fall through
      }

      // 2. Fallback: sample net
      try {
        const resp = await fetch("/sample-net.json");
        const url = resp.url;
        const text = await resp.text();
        const parsed = parseNetFile(text);
        const { file: data, refViewStates: rvs } = await resolveNetFileRefs(parsed, url);
        if (!cancelled) loadFile(data, null, rvs);
      } catch {
        // No sample net available
      }
    }

    if (!COLLAB_ENABLED) {
      setCollabStatus(false, 0);
      void loadLocal();
      return () => {
        cancelled = true;
      };
    }

    const unsubSchema = subscribeSchema((snapshot) => {
      isRemoteUpdateRef.current = true;
      applyRemoteSchema(snapshot.netSchema, snapshot.viewState, snapshot.state, snapshot.refViewStates);
    });
    const unsubStatus = subscribeStatus((connected, count) => {
      setCollabStatus(connected, count);
    });
    const unsubRequest = subscribeSchemaRequest((requesterPeerId) => {
      const s = useNetStore.getState();
      if (s.netSchema) {
        sendSchemaResponse(requesterPeerId, s.netSchema, s.viewState, s.state, s.refViewStates);
      }
    });

    // Defer connect so React 19 Strict Mode cleanup cancels before a WS is created
    const connectTimer = setTimeout(() => {
      if (cancelled) return;
      collabConnect();

      // Coordinated init: try to get schema from existing peers before loading locally
      (async () => {
        const hasPeers = await waitForPeers(3000);
        if (cancelled) return;
        if (hasPeers) {
          const received = await requestSchemaFromPeers(2000);
          if (cancelled || received) return;
        }
        await loadLocal();
      })();
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(connectTimer);
      unsubSchema();
      unsubStatus();
      unsubRequest();
      collabDisconnect();
    };
  }, [loadNet, loadFile, loadState, applyRemoteSchema, setCollabStatus]);

  // Broadcast local schema changes to peers
  const prevSchemaRef = useRef(netSchema);
  const prevViewStateRef = useRef(viewState);
  const prevStateRef = useRef(state);
  const prevRefViewStatesRef = useRef(refViewStates);
  useEffect(() => {
    if (!collabConnected || !netSchema) return;
    if (isRemoteUpdateRef.current) {
      isRemoteUpdateRef.current = false;
      prevSchemaRef.current = netSchema;
      prevViewStateRef.current = viewState;
      prevStateRef.current = state;
      prevRefViewStatesRef.current = refViewStates;
      return;
    }
    if (netSchema !== prevSchemaRef.current || viewState !== prevViewStateRef.current || state !== prevStateRef.current || refViewStates !== prevRefViewStatesRef.current) {
      prevSchemaRef.current = netSchema;
      prevViewStateRef.current = viewState;
      prevStateRef.current = state;
      prevRefViewStatesRef.current = refViewStates;
      broadcastSchema(netSchema, viewState, state, refViewStates);
    }
  }, [netSchema, viewState, state, refViewStates, collabConnected]);

  // Broadcast local cursor position in flow-space
  const onMouseMoveCanvas = useCallback(
    (event: React.MouseEvent) => {
      const pos = rfInstanceRef.current?.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      if (pos) {
        lastMouseFlowPosRef.current = [pos.x, pos.y];
        broadcastCursor(pos.x, pos.y);
      }
    },
    [],
  );

  // Keyboard shortcuts
  useEffect(() => {
    const isTyping = () => {
      const el = document.activeElement;
      if (!el) return false;
      const tag = el.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return true;
      if ((el as HTMLElement).isContentEditable) return true;
      // Monaco editor uses a textarea internally
      if (el.closest(".monaco-editor")) return true;
      return false;
    };

    const handler = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;

      // Modifier shortcuts (always active)
      if (mod) {
        if (e.key === "n") {
          e.preventDefault();
          // Trigger New via toolbar button click
          (document.querySelector("[data-shortcut='new']") as HTMLElement)?.click();
        } else if (e.key === "o") {
          e.preventDefault();
          (document.querySelector("[data-shortcut='open']") as HTMLElement)?.click();
        } else if (e.key === "s") {
          e.preventDefault();
          const store = useNetStore.getState();
          const file = snapshotToFile(store);
          if (file) {
            saveToFile(file, store.fileHandle, store.setFileHandle).catch((err) => {
              if (err instanceof DOMException && err.name === "AbortError") return;
              console.error("Failed to save:", err);
            });
          }
        } else if (e.key === "z" && !e.shiftKey) {
          e.preventDefault();
          if (useNetStore.getState().mode === "edit") schemaUndo();
        } else if ((e.key === "z" && e.shiftKey) || e.key === "y") {
          e.preventDefault();
          if (useNetStore.getState().mode === "edit") schemaRedo();
        }
        return;
      }

      // Escape closes shortcuts modal, cancels connection drag, or clears selection
      if (e.key === "Escape") {
        const { showShortcuts } = useNetStore.getState();
        if (showShortcuts) {
          e.preventDefault();
          useNetStore.getState().toggleShortcuts();
          return;
        }
        if (connectingRef.current) {
          e.preventDefault();
          connectingRef.current = null;
          connectSucceededRef.current = true;
          document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
          return;
        }
        const store = useNetStore.getState();
        if (store.selectedEdge) {
          e.preventDefault();
          store.setSelectedEdge(null);
          return;
        }
        if (store.selectedNodeIds.length > 0) {
          e.preventDefault();
          store.setSelectedNodeIds([]);
          return;
        }
      }

      // Backspace/Delete removes selected node or edge
      if (e.key === "Backspace" || e.key === "Delete") {
        if (isTyping()) return;
        const store = useNetStore.getState();
        if (store.mode !== "edit") return;
        if (store.selectedEdge) {
          e.preventDefault();
          // If a specific waypoint is selected, remove just that waypoint
          if (store.selectedEdge.selectedWaypointIndex != null) {
            const wpKey = `${store.selectedEdge.source}->${store.selectedEdge.target}`;
            const existing = store.viewState.arcWaypoints?.[wpKey];
            if (existing) {
              const wps = [...existing];
              wps.splice(store.selectedEdge.selectedWaypointIndex, 1);
              store.updateArcWaypoints(store.selectedEdge.source, store.selectedEdge.target, wps);
              store.setSelectedEdge({ ...store.selectedEdge, selectedWaypointIndex: undefined });
            }
            return;
          }
          // No waypoint selected — delete the entire arc
          store.deleteArc(store.selectedEdge.source, store.selectedEdge.target);
          return;
        }
        if (store.selectedNodeIds.length > 0) {
          e.preventDefault();
          const refSubnets = store.netSchema ? collectRefSubnets(store.netSchema) : {};
          for (const id of store.selectedNodeIds) {
            if (id.startsWith(GROUP_PREFIX)) continue;
            if (id.startsWith(NOTE_PREFIX)) store.deleteAnnotation(id);
            else if (refSubnets[id]) store.deleteRefSubnet(id);
            else store.deleteNode(id);
          }
          store.setSelectedNodeIds([]);
          return;
        }
      }

      // Single-key shortcuts (only when not typing in an input)
      if (isTyping()) return;

      const store = useNetStore.getState();
      const isReadOnly = store.mode !== "edit";
      const isScoped = store.focusedSubnet !== "";
      switch (e.key) {
        case "p":
        case "P": {
          if (isReadOnly || isScoped) break;
          e.preventDefault();
          if (store.netSchema) {
            const walked = walkSchema(store.netSchema);
            let n = Object.keys(walked.places).length + 1;
            let id = `p${n}`;
            while (id in walked.places || id in walked.transitions) id = `p${++n}`;
            store.addPlace(id as NodeId, getNewNodePosition());
          }
          break;
        }
        case "t":
        case "T": {
          if (isReadOnly || isScoped) break;
          e.preventDefault();
          if (store.netSchema) {
            const walked = walkSchema(store.netSchema);
            let n = Object.keys(walked.transitions).length + 1;
            let id = `t${n}`;
            while (id in walked.places || id in walked.transitions) id = `t${++n}`;
            store.addTransition(id as NodeId, getNewNodePosition());
          }
          break;
        }
        case "n":
        case "N": {
          if (isReadOnly || isScoped) break;
          e.preventDefault();
          const existing = Object.keys(store.viewState.annotations ?? {});
          let noteN = existing.length + 1;
          let noteId = `__note__${noteN}`;
          while (existing.includes(noteId)) noteId = `__note__${++noteN}`;
          store.addAnnotation(noteId, getNewNodePosition());
          break;
        }
        case "l":
        case "L":
          if (isReadOnly) break;
          e.preventDefault();
          store.autoLayout();
          break;
        case "[":
          e.preventDefault();
          store.stepBack();
          break;
        case "]":
          e.preventDefault();
          store.stepForward();
          break;
        case "d":
        case "D": {
          e.preventDefault();
          const idx = THEMES.indexOf(store.theme);
          store.setTheme(THEMES[(idx + 1) % THEMES.length]);
          break;
        }
        case "?": {
          e.preventDefault();
          store.toggleShortcuts();
          break;
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [getNewNodePosition, schemaUndo, schemaRedo]);

  const stateEntry = state?.states[state.current];
  const marking = stateEntry?.marking;
  const enabledTransitions = useMemo(
    () => (netSchema && marking ? computeEnabled(netSchema, marking) : undefined),
    [netSchema, marking],
  );
  // Carry forward `measured` from previous nodes so React Flow doesn't lose
  // DOM measurements when toReactFlow creates fresh node objects each render.
  const [measuredById, setMeasuredById] = useState<Map<string, { width?: number; height?: number }>>(() => new Map());

  const { nodes: derivedNodes, edges: derivedEdges } = useMemo(() => {
    if (!netSchema) return { nodes: [] as Node[], edges: [] as Edge[] };
    const result = toReactFlow(netSchema, viewState, marking, selectedEdge, selectedNodeIds, enabledTransitions, terminalPlace, isTerminal, focusedSubnet, refViewStates, expandedRefNodes);

    // Restore measured dimensions from previous render
    for (const node of result.nodes) {
      const measured = measuredById.get(node.id);
      if (measured) node.measured = measured;
    }

    return result;
  }, [netSchema, viewState, marking, selectedEdge, selectedNodeIds, enabledTransitions, terminalPlace, isTerminal, focusedSubnet, refViewStates, expandedRefNodes, measuredById]);

  // Capture measured dimensions after React Flow processes nodes
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const rfNodes = rfInstanceRef.current?.getNodes();
      if (!rfNodes) return;

      const next = new Map<string, { width?: number; height?: number }>();
      for (const n of rfNodes) {
        if (n.measured?.width != null && n.measured?.height != null) {
          next.set(n.id, n.measured);
        }
      }

      setMeasuredById((prev) => {
        if (prev.size !== next.size) return next;
        for (const [id, measured] of next) {
          const prevMeasured = prev.get(id);
          if (prevMeasured?.width !== measured.width || prevMeasured?.height !== measured.height) {
            return next;
          }
        }
        return prev;
      });
    });

    return () => cancelAnimationFrame(frame);
  }, [derivedNodes]);

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      const pendingLayouts: Record<NodeId, [number, number]> = {};
      let nextGuides: SnapLine[] | null = null;

      for (const change of changes) {
        if (change.type !== "position" || !change.position) continue;

        // Group drag: move all member nodes by the delta
        if (change.id.startsWith(GROUP_PREFIX)) {
          const group = derivedNodes.find((n) => n.id === change.id);
          if (group) {
            const dx = change.position.x - group.position.x;
            const dy = change.position.y - group.position.y;
            if (dx !== 0 || dy !== 0) {
              const members = (group.data as { members?: string[] }).members ?? [];
              const scope = focusedSubnet;
              const scopedLayout = scope && refViewStates?.[scope]
                ? refViewStates[scope].layout
                : null;
              for (const memberId of members) {
                let pos: [number, number] | undefined;
                if (scopedLayout) {
                  const prefix = scope + ".";
                  const relId = memberId.startsWith(prefix) ? memberId.slice(prefix.length) : memberId;
                  pos = scopedLayout[relId as NodeId];
                } else {
                  pos = viewState?.layout?.[memberId as NodeId];
                }
                if (pos) {
                  pendingLayouts[memberId as NodeId] = [pos[0] + dx, pos[1] + dy];
                }
              }
            }
          }
          continue;
        }

        // Child nodes report positions relative to parent group —
        // convert back to absolute for the viewState layout.
        const node = derivedNodes.find((n) => n.id === change.id);
        let absX = change.position.x;
        let absY = change.position.y;
        if (node?.parentId) {
          const group = derivedNodes.find((n) => n.id === node.parentId);
          if (group) {
            absX += group.position.x;
            absY += group.position.y;
          }
        }

        // Alignment snap: when Shift is held, snap to connected nodes' centers
        if (modHeldRef.current && node) {
          const snap = computeAlignSnap(
            node, { x: absX, y: absY }, derivedNodes,
          );
          absX = snap.position.x;
          absY = snap.position.y;
          nextGuides = snap.lines;
        }

        pendingLayouts[change.id as NodeId] = [absX, absY];
      }

      if (Object.keys(pendingLayouts).length > 0) {
        updateLayouts(pendingLayouts);
      }
      if (nextGuides) {
        setAlignGuides(nextGuides);
      }

      const selectChanges = changes.filter((c) => c.type === "select") as { type: "select"; id: string; selected: boolean }[];
      if (selectChanges.length > 0) {
        const next = new Set(selectedNodeIds);
        for (const c of selectChanges) {
          if (c.id.startsWith(GROUP_PREFIX)) continue;
          if (c.selected) next.add(c.id as NodeId);
          else if (!shiftHeldRef.current) next.delete(c.id as NodeId);
        }
        setSelectedNodeIds([...next]);
      }
      void applyNodeChanges(changes, derivedNodes);
    },
    [derivedNodes, viewState, updateLayouts, setSelectedNodeIds, selectedNodeIds, focusedSubnet, refViewStates]
  );

  const onNodeDragStart = useCallback(() => {
    setDragging(true);
  }, []);

  const onNodeDragStop = useCallback(() => {
    setDragging(false);
    setAlignGuides([]);
    commitLayout();
  }, [commitLayout]);

  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      for (const change of changes) {
        if (change.type === "remove") {
          const edge = derivedEdges.find((e) => e.id === change.id);
          if (edge) {
            deleteArc(edge.source as NodeId, edge.target as NodeId);
          }
        }
      }
      void applyEdgeChanges(changes, derivedEdges);
    },
    [derivedEdges, deleteArc]
  );

  const onConnectStart = useCallback(
    (_event: MouseEvent | TouchEvent, params: { nodeId: string | null; handleId: string | null }) => {
      if (params.nodeId) {
        connectingRef.current = { nodeId: params.nodeId, handleId: params.handleId };
      }
      connectSucceededRef.current = false;
    },
    []
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      connectSucceededRef.current = true;
      if (mode !== "edit") return;
      if (!netSchema || !connection.source || !connection.target) return;

      const walked = walkSchema(netSchema);
      const source = resolveRefPort(connection.source, connection.sourceHandle, walked);
      const target = resolveRefPort(connection.target, connection.targetHandle, walked);

      const srcIsPlace = source in walked.places;
      const srcIsTrans = source in walked.transitions;
      const tgtIsPlace = target in walked.places;
      const tgtIsTrans = target in walked.transitions;

      const valid =
        (srcIsPlace && tgtIsTrans) || (srcIsTrans && tgtIsPlace);
      if (!valid) return;

      addArc(target as NodeId, source as NodeId);
    },
    [netSchema, addArc, mode]
  );

  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent) => {
      if (mode !== "edit" || connectSucceededRef.current || !connectingRef.current || !netSchema) {
        connectingRef.current = null;
        return;
      }

      const { nodeId: sourceId, handleId } = connectingRef.current;
      connectingRef.current = null;

      const clientX = event instanceof MouseEvent ? event.clientX : event.changedTouches[0].clientX;
      const clientY = event instanceof MouseEvent ? event.clientY : event.changedTouches[0].clientY;

      // Only auto-create if dropped on the canvas pane
      const targetEl = document.elementFromPoint(clientX, clientY);
      if (!targetEl?.closest('.react-flow__pane')) return;

      const position = rfInstanceRef.current?.screenToFlowPosition({ x: clientX, y: clientY });
      if (!position) return;

      const walked = walkSchema(netSchema);
      const resolvedSource = resolveRefPort(sourceId, handleId, walked);
      const sourceIsPlace = resolvedSource in walked.places;
      const sourceIsTransition = resolvedSource in walked.transitions;

      if (sourceIsPlace) {
        let n = Object.keys(walked.transitions).length + 1;
        let newId = `t${n}`;
        while (newId in walked.transitions || newId in walked.places) newId = `t${++n}`;
        addTransition(newId as NodeId, [position.x, position.y]);
        addArc(resolvedSource as NodeId, newId as NodeId);
      } else if (sourceIsTransition) {
        let n = Object.keys(walked.places).length + 1;
        let newId = `p${n}`;
        while (newId in walked.places || newId in walked.transitions) newId = `p${++n}`;
        addPlace(newId as NodeId, [position.x, position.y]);
        addArc(resolvedSource as NodeId, newId as NodeId);
      }
    },
    [netSchema, addArc, addPlace, addTransition, mode]
  );

  const edgeClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onEdgeClick = useCallback(
    (event: React.MouseEvent, edge: Edge) => {
      const d = edge.data as { kind: ArcKind; weight: number; source: string; target: string; waypoints?: [number, number][] } | undefined;
      if (!d) return;

      const now = Date.now();
      const last = lastEdgeClickRef.current;

      // Detect double-click: same edge, within 400ms
      if (last && last.edgeId === edge.id && now - last.time < 400) {
        lastEdgeClickRef.current = null;
        if (edgeClickTimerRef.current) {
          clearTimeout(edgeClickTimerRef.current);
          edgeClickTimerRef.current = null;
        }
        // Double-click: insert waypoint
        if (mode !== "edit") return;
        const flowPos = rfInstanceRef.current?.screenToFlowPosition({
          x: last.event.clientX,
          y: last.event.clientY,
        });
        if (!flowPos) return;

        const wp: [number, number] = [
          Math.round(flowPos.x / 25) * 25,
          Math.round(flowPos.y / 25) * 25,
        ];

        const existing = d.waypoints ?? [];
        const next = [...existing];

        // Use absolute layout positions from the store for source/target
        // (ReactFlow node.position is relative to parent groups — unreliable)
        const st = useNetStore.getState();
        const srcLayout = st.viewState.layout[d.source as NodeId] ?? [0, 0];
        const tgtLayout = st.viewState.layout[d.target as NodeId] ?? [0, 0];
        const sPos: [number, number] = [srcLayout[0] + 25, srcLayout[1] + 25];
        const tPos: [number, number] = [tgtLayout[0] + 25, tgtLayout[1] + 25];

        // Build full point sequence and find which segment the click is closest to
        const pts: [number, number][] = [sPos, ...existing, tPos];
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < pts.length - 1; i++) {
          const d2 = segDist(wp, pts[i], pts[i + 1]);
          if (d2 < bestDist) {
            bestDist = d2;
            bestIdx = i;
          }
        }
        next.splice(bestIdx, 0, wp);
        updateArcWaypoints(d.source as NodeId, d.target as NodeId, next);
        // Select the new waypoint so it's highlighted and ready to drag
        setSelectedEdge({
          source: d.source as NodeId,
          target: d.target as NodeId,
          kind: d.kind,
          weight: d.weight,
          selectedWaypointIndex: bestIdx,
        });
        return;
      }

      // First click: record and defer single-click action
      lastEdgeClickRef.current = { edgeId: edge.id, time: now, event };
      if (edgeClickTimerRef.current) clearTimeout(edgeClickTimerRef.current);
      edgeClickTimerRef.current = setTimeout(() => {
        edgeClickTimerRef.current = null;
        // If a waypoint was clicked in the meantime (setting selectedWaypointIndex),
        // don't overwrite it with a plain edge selection
        const current = useNetStore.getState().selectedEdge;
        if (current?.selectedWaypointIndex != null &&
            current.source === d.source && current.target === d.target) {
          return;
        }
        setSelectedNodeIds([]);
        setSelectedEdge({
          source: d.source as NodeId,
          target: d.target as NodeId,
          kind: d.kind,
          weight: d.weight,
          clickX: event.clientX,
          clickY: event.clientY,
        });
      }, 300);
    },
    [setSelectedEdge, setSelectedNodeIds, mode, updateArcWaypoints],
  );

  const onReconnect = useCallback(
    (oldEdge: Edge, newConnection: Connection) => {
      connectSucceededRef.current = true;
      if (!netSchema || !newConnection.source || !newConnection.target) return;

      const walked = walkSchema(netSchema);
      const newSource = resolveRefPort(newConnection.source, newConnection.sourceHandle, walked);
      const newTarget = resolveRefPort(newConnection.target, newConnection.targetHandle, walked);

      const newSrcIsPlace = newSource in walked.places;
      const newSrcIsTrans = newSource in walked.transitions;
      const newTgtIsPlace = newTarget in walked.places;
      const newTgtIsTrans = newTarget in walked.transitions;

      const valid =
        (newSrcIsPlace && newTgtIsTrans) || (newSrcIsTrans && newTgtIsPlace);
      if (!valid) return;

      // Prevent duplicate arcs
      const exists = walked.arcs.some(
        (a) => a.source === newSource && a.target === newTarget
      );
      if (exists && (oldEdge.source !== newSource || oldEdge.target !== newTarget)) return;

      // Use data.source/target for old arc (edge source/target may be rewritten to ref node IDs)
      const oldData = oldEdge.data as { source?: string; target?: string } | undefined;
      const oldSource = oldData?.source ?? oldEdge.source;
      const oldTarget = oldData?.target ?? oldEdge.target;

      reconnectArc(oldSource as NodeId, oldTarget as NodeId, newSource as NodeId, newTarget as NodeId);
    },
    [netSchema, reconnectArc]
  );

  const onNodeClick = useCallback(
    (_event: React.MouseEvent, node: Node) => {
      if (edgeClickTimerRef.current) {
        clearTimeout(edgeClickTimerRef.current);
        edgeClickTimerRef.current = null;
      }
      lastEdgeClickRef.current = null;
      setSelectedEdge(null);
      if (node.id.startsWith(GROUP_PREFIX)) return;
    },
    [setSelectedEdge]
  );

  const onNodeDoubleClick = useCallback(
    (_event: React.MouseEvent, node: Node) => {
      setSelectedNodeIds([]);
      setSelectedEdge(null);
      // Deselect in ReactFlow's internal state too
      const rfNodes = rfInstanceRef.current?.getNodes();
      if (rfNodes) {
        rfInstanceRef.current?.setNodes(
          rfNodes.map((n: Node) => ({ ...n, selected: n.id === node.id ? false : n.selected }))
        );
      }
    },
    [setSelectedNodeIds, setSelectedEdge]
  );

  const onPaneClick = useCallback(() => {
    // Cancel any pending deferred edge-click timer so it doesn't re-select
    if (edgeClickTimerRef.current) {
      clearTimeout(edgeClickTimerRef.current);
      edgeClickTimerRef.current = null;
    }
    lastEdgeClickRef.current = null;
    setSelectedEdge(null);
    setSelectedNodeIds([]);
  }, [setSelectedEdge, setSelectedNodeIds]);

  return (
    <AgentProvider>
    <div className="app">
      <header className="app-header">
        <h1>Petrus</h1>
        <Toolbar getNewNodePosition={getViewportCenter} />
      </header>
      <div className="app-body">
      <SidePanel />
      <div className="canvas" onMouseMove={onMouseMoveCanvas}>
        <ReactFlow
          nodes={derivedNodes}
          edges={derivedEdges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onNodeDragStart={onNodeDragStart}
          onNodeDragStop={onNodeDragStop}
          onEdgesChange={onEdgesChange}
          onConnectStart={onConnectStart}
          onConnect={onConnect}
          onConnectEnd={onConnectEnd}
          onNodeClick={onNodeClick}
          onNodeDoubleClick={onNodeDoubleClick}
          onEdgeClick={onEdgeClick}
          onReconnect={onReconnect}
          onPaneClick={onPaneClick}
          onInit={(instance) => { rfInstanceRef.current = instance; setFitView(() => instance.fitView); }}
          fitView
          deleteKeyCode={null}
          edgeTypes={edgeTypes}
          defaultEdgeOptions={{ type: "routed" }}
          connectionRadius={40}
          connectionMode={ConnectionMode.Loose}
          minZoom={0.1}
          maxZoom={4}
          snapToGrid={false}
          multiSelectionKeyCode="Shift"
          zoomOnDoubleClick={false}
        >
          <NodeRectsProvider>

            <Controls />
            <Breadcrumb />
            <ArcPieMenu />
            <DebugBounds />
            <RemoteCursors />
            <AlignGuides lines={alignGuides} />
          </NodeRectsProvider>
        </ReactFlow>
      </div>
      </div>
    </div>
    </AgentProvider>
  );
}

export default App;
