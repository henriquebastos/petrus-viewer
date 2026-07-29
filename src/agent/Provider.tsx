/**
 * AgentProvider — React component that manages the AgentHost lifecycle,
 * WebSocket connection to the agent server, and Zustand store subscriptions.
 *
 * Mount once in App.tsx:
 *   <AgentProvider />
 *
 * Does not render any visible UI. Exposes connection status and
 * agent highlight state via context.
 */

import { useEffect, useRef, createContext, useContext, useState, type ReactNode } from "react";
import { useNetStore } from "../store";
import { AgentHost } from "./host";
import { createAgentAdapter } from "./storeAdapter";
import {
  type PetrusAgentEvent,
  type PetrusAgentResponse,
  type SubscriptionChannel,
  createErrorResponse,
  parseAgentMessage,
  serializeAgentMessage,
} from "./protocol";
import { captureCanvasScreenshot } from "./canvasCapture";
import type { AgentHighlightState } from "./agentHighlights";
import { createEmptyHighlightState, getHighlightColor, buildPreviewHighlights } from "./agentHighlights";
import { getAffectedNodeIds } from "./mutationAffected";
import type { MutationOperation } from "./protocol";

 
const perfLog = (label: string, data: Record<string, unknown>) => console.log(`[petrus-browser-perf] ${label}`, data);

function handleScreenshot(msg: Record<string, unknown>, ws: WebSocket) {
  captureCanvasScreenshot()
    .then((base64) => {
      ws.send(JSON.stringify({
        protocol: "petrus-agent",
        version: 1,
        kind: "response",
        requestId: msg.requestId,
        action: "canvas.screenshot",
        ok: true,
        result: { format: "png", base64, width: 0, height: 0 },
        targetClientId: msg.clientId,
      }));
    })
    .catch((err) => {
      ws.send(JSON.stringify({
        protocol: "petrus-agent",
        version: 1,
        kind: "response",
        requestId: msg.requestId,
        action: "canvas.screenshot",
        ok: false,
        error: { code: "capture-failed", message: err instanceof Error ? err.message : String(err) },
        targetClientId: msg.clientId,
      }));
    });
}

const CHANNELS: SubscriptionChannel[] = ["document", "canvas", "selection", "simulation"];

function notifyAllChannels(host: AgentHost): PetrusAgentEvent[] {
  const events: PetrusAgentEvent[] = [];
  for (const ch of CHANNELS) {
    events.push(...host.notifyChange(ch));
  }
  return events;
}

export interface AgentConnectionState {
  connected: boolean;
  clientId: string | null;
  clientCount: number;
}

const HighlightContext = createContext<AgentHighlightState>(createEmptyHighlightState());

// eslint-disable-next-line react-refresh/only-export-components
export function useNodeHighlight(nodeId: string): string | null {
  const state = useContext(HighlightContext);
  const highlight = state.nodeHighlights.find((h) => h.nodeId === nodeId);
  return highlight ? getHighlightColor(highlight.kind) : null;
}

const AgentContext = createContext<AgentConnectionState>({
  connected: false,
  clientId: null,
  clientCount: 0,
});

const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 16000;
const NOTIFY_THROTTLE_MS = 100;

function getAgentUrl(): string {
  // Connect to the Vite dev server's agent WebSocket relay (same origin)
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws/agent`;
}

export function AgentProvider({ children }: { children?: ReactNode }) {
  const [connState, setConnState] = useState<AgentConnectionState>({
    connected: false,
    clientId: null,
    clientCount: 0,
  });

  const [highlights, setHighlights] = useState<AgentHighlightState>(createEmptyHighlightState);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hostRef = useRef<AgentHost | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectDelay = useRef(RECONNECT_BASE_MS);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;

    const storeApi = useNetStore;
    const adapter = createAgentAdapter(storeApi);
    const host = new AgentHost(adapter);
    hostRef.current = host;

    let lastNotify = 0;
    let pendingNotify: ReturnType<typeof setTimeout> | null = null;

    const unsubscribe = storeApi.subscribe(() => {
      const now = Date.now();
      const elapsed = now - lastNotify;
      if (elapsed >= NOTIFY_THROTTLE_MS) {
        lastNotify = now;
        const events = notifyAllChannels(host);
        sendEvents(events);
      } else if (!pendingNotify) {
        pendingNotify = setTimeout(() => {
          pendingNotify = null;
          lastNotify = Date.now();
          const events = notifyAllChannels(host);
          sendEvents(events);
        }, NOTIFY_THROTTLE_MS - elapsed);
      }
    });

    function sendEvents(events: ReturnType<typeof host.notifyChange>) {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      for (const evt of events) {
        ws.send(serializeAgentMessage(evt));
      }
    }

    function updateHighlightsFromResponse(request: { action: string; params?: unknown }, response: unknown) {
      const respObj = response as Record<string, unknown>;
      if (respObj.ok !== true) return;

      if (request.action === "mutation.preview") {
        const params = request.params as { operations?: MutationOperation[] } | undefined;
        if (params?.operations) {
          const affectedIds = getAffectedNodeIds(params.operations);
          const addedIds = params.operations
            .filter((op) => op.kind === "add-place" || op.kind === "add-transition")
            .map((op) => (op as { nodeId: string }).nodeId);
          const deletedIds = params.operations
            .filter((op) => op.kind === "delete-selection")
            .flatMap((op) => (op as { nodeIds: string[] }).nodeIds);

          setHighlights(buildPreviewHighlights(affectedIds, { addedIds, deletedIds }));

          if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
          highlightTimerRef.current = setTimeout(() => {
            setHighlights(createEmptyHighlightState());
          }, 30000);
        }
      } else if (request.action === "mutation.apply") {
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = setTimeout(() => {
          highlightTimerRef.current = null;
          setHighlights(createEmptyHighlightState());
        }, 500);
      }
    }

    function connect() {
      if (!mountedRef.current) return;
      if (typeof WebSocket === "undefined") return;

      const url = getAgentUrl();
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        reconnectDelay.current = RECONNECT_BASE_MS;
      };

      ws.onmessage = (event) => {
        const raw = typeof event.data === "string" ? event.data : String(event.data);
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          return;
        }

        const msg = parsed as Record<string, unknown>;
        if (msg.type === "welcome") {
          const connectEvents = host.connect();
          sendEvents(connectEvents);
          setConnState((s) => ({ ...s, connected: true, clientId: msg.clientId as string }));
          return;
        }
        if (msg.type === "client_count") {
          setConnState((s) => ({ ...s, clientCount: msg.count as number }));
          return;
        }
        if (msg.type === "leave") return;

        // Handle browser-only actions that bypass AgentHost
        if (msg.protocol === "petrus-agent" && msg.requestId) {
          if (msg.action === "canvas.screenshot") {
            const ssStart = performance.now();
            perfLog("screenshot-start", { requestId: msg.requestId as string });
            const origHandler = handleScreenshot;
            origHandler(msg as Record<string, unknown>, ws);
            // Note: screenshot is async, timing is logged inside handleScreenshot would need wrapping
            // For now we log the dispatch time
            perfLog("screenshot-dispatched", { requestId: msg.requestId as string, dispatchMs: +(performance.now() - ssStart).toFixed(2) });
            return;
          }
        }

        // Handle agent protocol requests
        try {
          const parseStart = performance.now();
          const agentMsg = parseAgentMessage(parsed);
          const parseMs = +(performance.now() - parseStart).toFixed(2);

          if (agentMsg.kind === "request") {
            const handleStart = performance.now();
            perfLog("request-received", { requestId: agentMsg.requestId, action: agentMsg.action, parseMs });

            const maybePromise = host.handleMessage(agentMsg);
            const sendResponse = (response: PetrusAgentResponse) => {
              if (response && ws.readyState === WebSocket.OPEN) {
                const handleMs = +(performance.now() - handleStart).toFixed(2);
                const serializeStart = performance.now();
                const envelope = {
                  ...JSON.parse(serializeAgentMessage(response)),
                  targetClientId: msg.clientId,
                };
                const serialized = JSON.stringify(envelope);
                const serializeMs = +(performance.now() - serializeStart).toFixed(2);
                ws.send(serialized);
                perfLog("response-sent", {
                  requestId: agentMsg.requestId,
                  action: agentMsg.action,
                  ok: (response as unknown as Record<string, unknown>).ok,
                  handleMs,
                  serializeMs,
                  responseBytes: serialized.length,
                });
                updateHighlightsFromResponse(agentMsg, response);
              }
            };
            if (maybePromise instanceof Promise) {
              maybePromise.then(sendResponse).catch((err: unknown) => {
                perfLog("request-error", { requestId: agentMsg.requestId, action: agentMsg.action, error: err instanceof Error ? err.message : String(err) });
                sendResponse(createErrorResponse(agentMsg.requestId, agentMsg.action, {
                  code: "invalid-payload",
                  message: err instanceof Error ? err.message : String(err),
                }));
              });
            } else {
              sendResponse(maybePromise);
            }
          }
        } catch (parseErr) {
          if (msg.requestId && msg.protocol === "petrus-agent" && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
              protocol: "petrus-agent",
              version: 1,
              kind: "response",
              requestId: msg.requestId,
              action: msg.action || "unknown",
              ok: false,
              error: {
                code: "invalid-message",
                message: parseErr instanceof Error ? parseErr.message : "Invalid agent request",
              },
              targetClientId: msg.clientId,
            }));
          }
        }
      };

      ws.onclose = () => {
        wsRef.current = null;
        host.disconnect();
        if (mountedRef.current) {
          setConnState({ connected: false, clientId: null, clientCount: 0 });
          scheduleReconnect();
        }
      };

      ws.onerror = () => {};
    }

    function scheduleReconnect() {
      if (!mountedRef.current) return;
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      reconnectTimer.current = setTimeout(() => {
        reconnectTimer.current = null;
        connect();
        reconnectDelay.current = Math.min(reconnectDelay.current * 2, RECONNECT_MAX_MS);
      }, reconnectDelay.current);
    }

    connect();

    return () => {
      mountedRef.current = false;
      unsubscribe();
      if (pendingNotify) clearTimeout(pendingNotify);
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      const ws = wsRef.current;
      if (ws) {
        ws.onclose = null;
        ws.close();
        wsRef.current = null;
      }
      hostRef.current = null;
      if (highlightTimerRef.current) { clearTimeout(highlightTimerRef.current); highlightTimerRef.current = null; }
    };
  }, []);

  return (
    <AgentContext.Provider value={connState}>
      <HighlightContext.Provider value={highlights}>
        {children}
      </HighlightContext.Provider>
    </AgentContext.Provider>
  );
}
