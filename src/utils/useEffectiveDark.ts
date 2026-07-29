import { useSyncExternalStore } from "react";
import { useNetStore } from "../store";

function subscribe(cb: () => void): () => void {
  return useNetStore.subscribe(cb);
}

function getSnapshot(): boolean {
  return useNetStore.getState().theme !== "catppuccin-latte";
}

export function useEffectiveDark(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot);
}
