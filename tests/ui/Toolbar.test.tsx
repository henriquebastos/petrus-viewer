import { render, screen, fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocked = vi.hoisted(() => {
  const store = {
    netSchema: { places: {}, transitions: {}, arcs: [], subnets: {} },
    viewState: { layout: {}, zoom: 1, pan: [0, 0] as [number, number], selected: [] as string[] },
    state: null,
    mode: "edit",
    theme: "dark" as string,
    fileHandle: null,
    schemaHistory: [{}],
    schemaHistoryCursor: 0,
    collabConnected: false,
    collabPeerCount: 0,
    focusedSubnet: "",
    showShortcuts: false,

    addPlace: vi.fn(),
    addTransition: vi.fn(),
    autoLayout: vi.fn(),
    stepFirst: vi.fn(),
    stepBack: vi.fn(),
    stepForward: vi.fn(),
    stepLast: vi.fn(),
    loadFile: vi.fn(),
    newNet: vi.fn(),
    setFileHandle: vi.fn(),
    setTheme: vi.fn(),
    schemaUndo: vi.fn(),
    schemaRedo: vi.fn(),
    compressFile: vi.fn(),
    addRefSubnet: vi.fn(),
    loadRuntimeState: vi.fn(),
    exitReplay: vi.fn(),
    exitLive: vi.fn(),
    toggleShortcuts: vi.fn(),
  };

  const useNetStore = ((selector: (s: typeof store) => unknown) => selector(store)) as {
    (selector: (s: typeof store) => unknown): unknown;
    getState: () => typeof store;
  };
  useNetStore.getState = () => store;

  return { store, useNetStore };
});

vi.mock("../../src/store", () => ({
  useNetStore: mocked.useNetStore,
  THEMES: ["dark", "light", "system"],
  THEME_LABELS: { dark: "Dark", light: "Light", system: "System" },
}));

vi.mock("../../src/utils/fileIO", () => ({
  saveToFile: vi.fn(async () => {}),
  parseNetFile: vi.fn(() => ({
    fileVersion: "2",
    netSchema: null,
    viewState: null,
  })),
  resolveNetFileRefs: vi.fn(async (f: unknown) => ({ file: f, refViewStates: {} })),
  stripRefs: vi.fn((s: unknown) => s),
  stripRefLayout: vi.fn((l: unknown) => l),
}));


vi.mock("../../src/utils/netpath", () => ({
  walkSchema: vi.fn(() => ({ places: {}, transitions: {}, arcs: [] })),
}));

vi.mock("../../src/utils/idb", () => ({
  saveHandle: vi.fn(async () => {}),
}));

vi.mock("../../src/utils/temporalState", () => ({
  parseRuntimeState: vi.fn(),
}));

vi.mock("../../src/collaboration", () => ({
  subscribeCursors: vi.fn(() => () => {}),
  getUserName: vi.fn(() => "Alice"),
  setUserName: vi.fn(),
}));

vi.mock("../../src/components/TemporalConnect", () => ({
  TemporalConnect: () => null,
}));

vi.mock("../../src/components/ShortcutsModal", () => ({
  ShortcutsModal: () => null,
}));

import { Toolbar } from "../../src/components/Toolbar";

describe("Toolbar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls getNewNodePosition when adding a place", () => {
    const getPos = vi.fn(() => [300, 400] as [number, number]);
    render(<Toolbar getNewNodePosition={getPos} />);

    fireEvent.click(screen.getByTitle("Add place (P)"));

    expect(getPos).toHaveBeenCalledOnce();
    expect(mocked.store.addPlace).toHaveBeenCalledWith("p1", [300, 400]);
  });

  it("calls getNewNodePosition when adding a transition", () => {
    const getPos = vi.fn(() => [500, 600] as [number, number]);
    render(<Toolbar getNewNodePosition={getPos} />);

    fireEvent.click(screen.getByTitle("Add transition (T)"));

    expect(getPos).toHaveBeenCalledOnce();
    expect(mocked.store.addTransition).toHaveBeenCalledWith("t1", [500, 600]);
  });

  it("falls back to [200, 200] when getNewNodePosition is not provided", () => {
    render(<Toolbar />);

    fireEvent.click(screen.getByTitle("Add place (P)"));

    expect(mocked.store.addPlace).toHaveBeenCalledWith("p1", [200, 200]);
  });

  it("shows collab badge when connected", () => {
    mocked.store.collabConnected = true;
    mocked.store.collabPeerCount = 2;

    render(<Toolbar />);

    const badge = screen.getByText("Collab (2)");
    expect(badge).toBeInTheDocument();

    mocked.store.collabConnected = false;
    mocked.store.collabPeerCount = 0;
  });

  it("hides collab badge when not connected", () => {
    mocked.store.collabConnected = false;
    mocked.store.collabPeerCount = 0;

    render(<Toolbar />);

    expect(screen.queryByText(/^Collab/)).not.toBeInTheDocument();
  });

  it("opens CollabPopover on badge click", () => {
    mocked.store.collabConnected = true;
    mocked.store.collabPeerCount = 1;

    render(<Toolbar />);

    fireEvent.click(screen.getByText("Collab (1)"));

    expect(screen.getByText("1 peer connected")).toBeInTheDocument();

    mocked.store.collabConnected = false;
    mocked.store.collabPeerCount = 0;
  });

  it("hides undo/redo when in collab mode", () => {
    mocked.store.collabConnected = true;
    mocked.store.collabPeerCount = 1;

    render(<Toolbar />);

    expect(screen.queryByTitle("Undo (Ctrl+Z)")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Redo (Ctrl+Shift+Z)")).not.toBeInTheDocument();

    mocked.store.collabConnected = false;
    mocked.store.collabPeerCount = 0;
  });
});
