/**
 * Collaboration client: broadcasts local cursor position and schema
 * snapshots, receives remote peers' cursors and schema updates over
 * a WebSocket relay server.
 *
 * Cursor coordinates are in ReactFlow canvas-space (not screen pixels),
 * so they stay correct regardless of zoom/pan.
 *
 * Schema sync is full-snapshot: on every local mutation the entire
 * netSchema + viewState is broadcast. Remote peers replace their local
 * state wholesale. This is intentionally naive — fine for small nets
 * and a handful of collaborators.
 */

import type { NetSchema, ViewState, NetState } from "./types";

// ── Peer state ──────────────────────────────────────────────────────

export interface RemoteCursor {
  x: number;
  y: number;
  userName: string;
  color: string;
  lastSeen: number;
  /** True once the peer has sent at least one cursor position */
  hasCursor: boolean;
}

type CursorListener = (cursors: Map<string, RemoteCursor>) => void;

const cursors = new Map<string, RemoteCursor>();
const cursorListeners = new Set<CursorListener>();

function notifyCursors() {
  for (const fn of cursorListeners) fn(cursors);
}

export function subscribeCursors(fn: CursorListener): () => void {
  cursorListeners.add(fn);
  return () => cursorListeners.delete(fn);
}

// ── Schema sync ─────────────────────────────────────────────────────

export interface SchemaSnapshot {
  netSchema: NetSchema;
  viewState: ViewState;
  state: NetState | null;
  refViewStates: Record<string, ViewState>;
  peerId: string;
  userName: string;
}

type SchemaListener = (snapshot: SchemaSnapshot) => void;

const schemaListeners = new Set<SchemaListener>();

export function subscribeSchema(fn: SchemaListener): () => void {
  schemaListeners.add(fn);
  return () => schemaListeners.delete(fn);
}

type SchemaRequestListener = (requesterPeerId: string) => void;

const schemaRequestListeners = new Set<SchemaRequestListener>();

export function subscribeSchemaRequest(fn: SchemaRequestListener): () => void {
  schemaRequestListeners.add(fn);
  return () => schemaRequestListeners.delete(fn);
}

// ── Connection status ───────────────────────────────────────────────

type StatusListener = (connected: boolean, peerCount: number) => void;

const statusListeners = new Set<StatusListener>();
let peerCount = 0;

function notifyStatus(connected: boolean) {
  for (const fn of statusListeners) fn(connected, peerCount);
}

export function subscribeStatus(fn: StatusListener): () => void {
  statusListeners.add(fn);
  return () => statusListeners.delete(fn);
}

// ── Connection ──────────────────────────────────────────────────────

let ws: WebSocket | null = null;
let localPeerId: string | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

const COLORS = [
  "#e74c3c", "#3498db", "#2ecc71", "#f39c12",
  "#9b59b6", "#1abc9c", "#e67e22", "#e84393",
];

function pickColor(peerId: string): string {
  let hash = 0;
  for (let i = 0; i < peerId.length; i++) hash = (hash * 31 + peerId.charCodeAt(i)) | 0;
  return COLORS[Math.abs(hash) % COLORS.length];
}

const NAMES = [
  "Alice", "Bob", "Carol", "Dave", "Eve", "Frank",
  "Grace", "Heidi", "Ivan", "Judy", "Karl", "Lana",
];

function readStoredUserName(): string | null {
  try {
    return typeof localStorage?.getItem === "function"
      ? localStorage.getItem("petrus:userName")
      : null;
  } catch {
    return null;
  }
}

function writeStoredUserName(name: string): void {
  try {
    if (typeof localStorage?.setItem === "function") {
      localStorage.setItem("petrus:userName", name);
    }
  } catch {
    // ignore storage access errors
  }
}

let localUserName = readStoredUserName() ?? NAMES[Math.floor(Math.random() * NAMES.length)];

export function setUserName(name: string) {
  localUserName = name;
  writeStoredUserName(name);
}

export function getUserName(): string {
  return localUserName;
}

/** @internal — exported for testing */
export function handleMessage(raw: string) {
  let msg: Record<string, unknown>;
  try {
    msg = JSON.parse(raw);
  } catch {
    return;
  }

  if (msg.type === "welcome") {
    localPeerId = msg.peerId as string;
    notifyStatus(true);
    return;
  }

  if (msg.type === "peer_count") {
    peerCount = (msg.count as number) - 1; // exclude self
    notifyStatus(true);
    return;
  }

  if (msg.type === "leave") {
    cursors.delete(msg.peerId as string);
    notifyCursors();
    return;
  }

  if (msg.type === "cursor") {
    const peerId = msg.peerId as string;
    const existing = cursors.get(peerId);
    cursors.set(peerId, {
      x: msg.x as number,
      y: msg.y as number,
      userName: (msg.userName as string) || existing?.userName || peerId,
      color: (msg.color as string) || existing?.color || pickColor(peerId),
      lastSeen: Date.now(),
      hasCursor: true,
    });
    notifyCursors();
    return;
  }

  if (msg.type === "schema") {
    const peerId = msg.peerId as string;
    const userName = (msg.userName as string) || peerId;
    const existing = cursors.get(peerId);
    cursors.set(peerId, {
      x: existing?.x ?? 0,
      y: existing?.y ?? 0,
      userName,
      color: existing?.color ?? pickColor(peerId),
      lastSeen: Date.now(),
      hasCursor: existing?.hasCursor ?? false,
    });
    notifyCursors();

    const snapshot: SchemaSnapshot = {
      netSchema: msg.netSchema as NetSchema,
      viewState: msg.viewState as ViewState,
      state: (msg.state as NetState | null) ?? null,
      refViewStates: (msg.refViewStates as Record<string, ViewState>) ?? {},
      peerId,
      userName,
    };
    for (const fn of schemaListeners) fn(snapshot);
    return;
  }

  if (msg.type === "schema_request") {
    for (const fn of schemaRequestListeners) fn(msg.peerId as string);
    return;
  }

  if (msg.type === "schema_response") {
    const peerId = msg.peerId as string;
    const userName = (msg.userName as string) || peerId;
    const existing = cursors.get(peerId);
    cursors.set(peerId, {
      x: existing?.x ?? 0,
      y: existing?.y ?? 0,
      userName,
      color: existing?.color ?? pickColor(peerId),
      lastSeen: Date.now(),
      hasCursor: existing?.hasCursor ?? false,
    });
    notifyCursors();

    const snapshot: SchemaSnapshot = {
      netSchema: msg.netSchema as NetSchema,
      viewState: msg.viewState as ViewState,
      state: (msg.state as NetState | null) ?? null,
      refViewStates: (msg.refViewStates as Record<string, ViewState>) ?? {},
      peerId,
      userName,
    };
    for (const fn of schemaListeners) fn(snapshot);
    schemaResponseResolve?.();
    return;
  }
}

function defaultUrl(): string {
  if (typeof window === "undefined") return "ws://localhost:4567";
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/collab-ws`;
}

function scheduleReconnect(url: string) {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect(url);
  }, 2000);
}

export function connect(url?: string) {
  const resolvedUrl = url ?? defaultUrl();
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  try {
    ws = new WebSocket(resolvedUrl);
  } catch {
    scheduleReconnect(resolvedUrl);
    return;
  }

  ws.onmessage = (ev) => handleMessage(String(ev.data));
  ws.onopen = () => notifyStatus(true);
  ws.onclose = () => {
    ws = null;
    peerCount = 0;
    notifyStatus(false);
    scheduleReconnect(resolvedUrl);
  };
  ws.onerror = () => {
    ws?.close();
  };
}

export function disconnect() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (ws) {
    ws.onclose = null;
    ws.close();
    ws = null;
  }
  peerCount = 0;
  cursors.clear();
  notifyCursors();
  notifyStatus(false);
}

// ── Cursor broadcasting ─────────────────────────────────────────────

let lastSentX = 0;
let lastSentY = 0;
let cursorThrottleTimer: ReturnType<typeof setTimeout> | null = null;

const CURSOR_THROTTLE_MS = 50; // max 20 updates/sec
const MIN_MOVE = 2;            // ignore sub-2px jitter

export function broadcastCursor(x: number, y: number) {
  if (Math.abs(x - lastSentX) < MIN_MOVE && Math.abs(y - lastSentY) < MIN_MOVE) return;
  lastSentX = x;
  lastSentY = y;

  if (cursorThrottleTimer) return;
  cursorThrottleTimer = setTimeout(() => {
    cursorThrottleTimer = null;
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: "cursor",
        x: lastSentX,
        y: lastSentY,
        userName: localUserName,
        color: localPeerId ? pickColor(localPeerId) : COLORS[0],
      }));
    }
  }, CURSOR_THROTTLE_MS);
}

// ── Schema broadcasting ─────────────────────────────────────────────

let schemaThrottleTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSchema: { netSchema: NetSchema; viewState: ViewState; state: NetState | null; refViewStates: Record<string, ViewState> } | null = null;

const SCHEMA_THROTTLE_MS = 100; // max 10 schema updates/sec

export function broadcastSchema(netSchema: NetSchema, viewState: ViewState, state: NetState | null, refViewStates: Record<string, ViewState> = {}) {
  pendingSchema = { netSchema, viewState, state, refViewStates };

  if (schemaThrottleTimer) return;
  schemaThrottleTimer = setTimeout(() => {
    schemaThrottleTimer = null;
    if (pendingSchema && ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: "schema",
        netSchema: pendingSchema.netSchema,
        viewState: pendingSchema.viewState,
        state: pendingSchema.state,
        refViewStates: pendingSchema.refViewStates,
        userName: localUserName,
      }));
      pendingSchema = null;
    }
  }, SCHEMA_THROTTLE_MS);
}

// ── Schema request/response ──────────────────────────────────────────

let schemaResponseResolve: (() => void) | null = null;

export function sendSchemaResponse(
  targetPeerId: string,
  netSchema: NetSchema,
  viewState: ViewState,
  state: NetState | null,
  refViewStates: Record<string, ViewState> = {},
) {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: "schema_response",
      targetPeerId,
      netSchema,
      viewState,
      state,
      refViewStates,
      userName: localUserName,
    }));
  }
}

export function requestSchemaFromPeers(timeoutMs = 2000): Promise<boolean> {
  return new Promise((resolve) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      schemaResponseResolve = null;
      resolve(false);
    }, timeoutMs);
    schemaResponseResolve = () => {
      clearTimeout(timer);
      schemaResponseResolve = null;
      resolve(true);
    };
    ws.send(JSON.stringify({ type: "schema_request" }));
  });
}

export function waitForPeers(timeoutMs = 3000): Promise<boolean> {
  return new Promise((resolve) => {
    if (peerCount > 0) {
      resolve(true);
      return;
    }
    const timer = setTimeout(() => {
      unsubStatus();
      unsubClose();
      resolve(false);
    }, timeoutMs);
    const unsubStatus = subscribeStatus((_connected, count) => {
      if (count > 0) {
        clearTimeout(timer);
        unsubStatus();
        unsubClose();
        resolve(true);
      }
    });
    // Resolve false immediately if WS closes (no server running)
    const origOnClose = ws?.onclose;
    const unsubClose = () => { if (ws) ws.onclose = origOnClose as typeof ws.onclose; };
    if (ws) {
      const prevOnClose = ws.onclose;
      ws.onclose = (ev) => {
        clearTimeout(timer);
        unsubStatus();
        resolve(false);
        if (typeof prevOnClose === "function") prevOnClose.call(ws!, ev);
      };
    } else {
      clearTimeout(timer);
      resolve(false);
    }
  });
}

// ── Test helpers ────────────────────────────────────────────────────

/** @internal — exported for testing */
export function _resetForTest() {
  cursors.clear();
  cursorListeners.clear();
  schemaListeners.clear();
  schemaRequestListeners.clear();
  statusListeners.clear();
  peerCount = 0;
  localPeerId = null;
  pendingSchema = null;
  schemaResponseResolve = null;
}

/** @internal — exported for testing */
export { cursors as _cursorsForTest };

