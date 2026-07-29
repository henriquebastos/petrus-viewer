import type { StoreApi } from "zustand";
import type { NetFile, NetSchema, SessionData } from "../../../types";
import { stripRefs, stripRefLayout, writeToHandle } from "../../../utils/fileIO";
import { saveSession, loadSession } from "../../../utils/idb";
import type { NetStore } from "../../shared";

const AUTO_SAVE_DELAY = 1000;
const SESSION_DEBOUNCE = 500;

/** Derive the session storage key from a file handle or schema name. */
export function getSessionKey(
  handle: FileSystemFileHandle | null,
  schema: NetSchema | null,
): string {
  return handle?.name ?? schema?.name ?? "untitled";
}

/** Snapshot the store into a NetFile for saving to disk (no session data). */
export function snapshotToFile(state: NetStore): NetFile | null {
  if (!state.netSchema) return null;
  const viewState = state.viewState
    ? { ...state.viewState, layout: stripRefLayout(state.viewState.layout, state.netSchema) }
    : state.viewState;
  return {
    fileVersion: "2",
    netSchema: stripRefs(state.netSchema),
    viewState,
  };
}

/** Persist session data (undo history + simulation state) to IndexedDB. */
export async function persistSessionToIDB(state: NetStore): Promise<void> {
  if (!state.netSchema) return;
  const key = getSessionKey(state.fileHandle, state.netSchema);
  const data: SessionData = {
    schemaHistory: state.schemaHistory.map(stripRefs),
    schemaHistoryCursor: state.schemaHistoryCursor,
    viewStateHistory: state.viewStateHistory,
    state: state.state,
  };
  await saveSession(key, data);
}

/** Load session data from IndexedDB by key. */
export async function loadSessionFromIDB(
  key: string,
): Promise<SessionData | null> {
  return loadSession(key);
}

export function attachAutoSave(store: Pick<StoreApi<NetStore>, "getState" | "subscribe">): void {
  let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;
  let sessionTimer: ReturnType<typeof setTimeout> | null = null;

  store.subscribe((cur, prev) => {
    if (cur.netSchema !== prev.netSchema || cur.state !== prev.state || cur.viewState !== prev.viewState) {
      if (cur.mode === "live") return;

      // Debounce IDB session persistence
      if (sessionTimer) clearTimeout(sessionTimer);
      sessionTimer = setTimeout(() => {
        persistSessionToIDB(store.getState()).catch(() => {});
      }, SESSION_DEBOUNCE);

      // Debounce file auto-save to handle
      if (autoSaveTimer) clearTimeout(autoSaveTimer);
      if (cur.fileHandle && cur.netSchema) {
        autoSaveTimer = setTimeout(() => {
          const latest = store.getState();
          if (latest.fileHandle && latest.netSchema) {
            const file = snapshotToFile(latest);
            if (file) {
              writeToHandle(latest.fileHandle, file).catch(() => {});
            }
          }
        }, AUTO_SAVE_DELAY);
      }
    }
  });
}
