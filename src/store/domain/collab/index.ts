import type { NetStore, StoreGet, StoreSet } from "../../shared";
import { initialState } from "../../shared";

type CollabDomain = Pick<
  NetStore,
  | "setCollabStatus"
  | "applyRemoteSchema"
>;

export function createCollabDomain(set: StoreSet, _get: StoreGet): CollabDomain {
  void _get;
  return {
    setCollabStatus: (connected, peerCount) =>
      set({ collabConnected: connected && peerCount > 0, collabPeerCount: peerCount }),

    applyRemoteSchema: (netSchema, viewState, state, refViewStates) =>
      set({
        netSchema,
        viewState,
        state: state ?? initialState(netSchema),
        ...(refViewStates !== undefined ? { refViewStates } : {}),
      }),
  };
}
