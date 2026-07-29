import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocked = vi.hoisted(() => {
  const store = {
    netSchema: null,
    viewState: { layout: {}, zoom: 1, pan: [0, 0] as [number, number], selected: [] as string[] },
    state: null,
    mode: "edit",
    terminalPlace: null,
    isTerminal: false,
    selectedEdge: null,
    selectedNodeIds: [],
    schemaHistory: [],
    schemaHistoryCursor: -1,
    theme: "dark",
    fileHandle: null,
    collabConnected: false,
    collabPeerCount: 0,
    focusedSubnet: "",
    refViewStates: {},
    fileLoadGen: 0,
    focusNodeRequest: null,
    showShortcuts: false,

    loadNet: vi.fn(),
    loadFile: vi.fn(),
    setCollabStatus: vi.fn(),
    applyRemoteSchema: vi.fn(),
    addArc: vi.fn(),
    deleteArc: vi.fn(),
    deleteRefSubnet: vi.fn(),
    deleteNode: vi.fn(),
    reconnectArc: vi.fn(),
    updateLayout: vi.fn(),
    commitLayout: vi.fn(),
    setSelectedEdge: vi.fn(),
    setSelectedNodeIds: vi.fn(),
    addPlace: vi.fn(),
    addTransition: vi.fn(),
    schemaUndo: vi.fn(),
    schemaRedo: vi.fn(),
    loadState: vi.fn(),
    autoLayout: vi.fn(),
    stepBack: vi.fn(),
    stepForward: vi.fn(),
    setTheme: vi.fn(),
    setFileHandle: vi.fn(),
    toggleShortcuts: vi.fn(),
    requestFocusNodes: vi.fn(),
  };

  const useNetStore = ((selector: (s: typeof store) => unknown) => selector(store)) as {
    (selector: (s: typeof store) => unknown): unknown;
    getState: () => typeof store;
    subscribe: (listener: () => void) => () => void;
  };
  useNetStore.getState = () => store;
  useNetStore.subscribe = () => () => {};

  return {
    store,
    useNetStore,
    parseNetFile: vi.fn(() => ({
      fileVersion: "2",
      netSchema: null,
      viewState: null,
    })),
  };
});

vi.mock("../../src/store", () => ({
  useNetStore: mocked.useNetStore,
  loadFromStorage: vi.fn(() => null),
  THEMES: ["dark", "light"],
}));

vi.mock("../../src/utils/toReactFlow", () => ({
  toReactFlow: vi.fn(() => ({ nodes: [], edges: [] })),
}));

vi.mock("../../src/utils/computeEnabled", () => ({
  computeEnabled: vi.fn(() => new Set<string>()),
}));

vi.mock("../../src/utils/fileIO", () => ({
  parseNetFile: mocked.parseNetFile,
  saveToFile: vi.fn(async () => {}),
  resolveNetFileRefs: vi.fn(async (f: unknown) => ({ file: f, refViewStates: {} })),
  stripRefs: vi.fn((s: unknown) => s),
  stripRefLayout: vi.fn((l: unknown) => l),
  collectRefSubnets: vi.fn(() => []),
}));

vi.mock("../../src/utils/netpath", () => ({
  walkSchema: vi.fn(() => ({ places: {}, transitions: {}, arcs: [] })),
}));

vi.mock("../../src/utils/idb", () => ({
  loadHandle: vi.fn(async () => null),
}));

vi.mock("../../src/collaboration", () => ({
  connect: vi.fn(),
  disconnect: vi.fn(),
  broadcastCursor: vi.fn(),
  broadcastSchema: vi.fn(),
  subscribeCursors: vi.fn(() => vi.fn()),
  subscribeSchema: vi.fn(() => vi.fn()),
  subscribeSchemaRequest: vi.fn(() => vi.fn()),
  subscribeStatus: vi.fn(() => vi.fn()),
  sendSchemaResponse: vi.fn(),
  waitForPeers: vi.fn(async () => false),
  requestSchemaFromPeers: vi.fn(async () => false),
  setUserName: vi.fn(),
  getUserName: vi.fn(() => ""),
}));

vi.mock("../../src/components/RemoteCursors", () => ({
  RemoteCursors: () => null,
}));

vi.mock("@xyflow/react", () => ({
  ReactFlow: ({ children }: { children: unknown }) => <div data-testid="react-flow">{children as never}</div>,
  Background: () => <div data-testid="rf-background" />,
  Controls: () => <div data-testid="rf-controls" />,
  applyNodeChanges: vi.fn((_: unknown, nodes: unknown) => nodes),
  applyEdgeChanges: vi.fn((_: unknown, edges: unknown) => edges),
  ConnectionMode: { Loose: "Loose" },
  useViewport: () => ({ x: 0, y: 0, zoom: 1 }),
  useNodes: () => [],
  useStore: (selector: (s: { transform: [number, number, number] }) => unknown) => selector({ transform: [0, 0, 1] }),
}));

vi.mock("../../src/components/Toolbar", () => ({ Toolbar: () => <div>toolbar</div> }));
vi.mock("../../src/components/SidePanel", () => ({ SidePanel: () => <div>side-panel</div> }));
vi.mock("../../src/components/ArcPieMenu", () => ({ ArcPieMenu: () => <div>arc-menu</div> }));
vi.mock("../../src/components/PlaceNode", () => ({ PlaceNode: () => null }));
vi.mock("../../src/components/TransitionNode", () => ({ TransitionNode: () => null }));
vi.mock("../../src/components/GroupNode", () => ({ GroupNode: () => null }));
vi.mock("../../src/components/RoutedEdge", () => ({ RoutedEdge: () => null }));
vi.mock("../../src/components/RefNetNode", () => ({ RefNetNode: () => null }));
vi.mock("../../src/components/Breadcrumb", () => ({ Breadcrumb: () => null }));

import App from "../../src/App";

describe("App", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as { fetch?: unknown }).fetch = vi.fn(async () => ({ text: async () => "{}" })) as unknown;
  });

  it("renders shell and boots initial loading flow", async () => {
    render(<App />);

    expect(screen.getByText("Petrus")).toBeInTheDocument();
    expect(screen.getByText("toolbar")).toBeInTheDocument();
    expect(screen.getByTestId("react-flow")).toBeInTheDocument();

    await waitFor(() => {
      expect(mocked.parseNetFile).toHaveBeenCalled();
      expect(mocked.store.loadFile).toHaveBeenCalled();
    });
  });
});
