import { render, screen, act } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";

// Mock useViewport from ReactFlow so we don't need a full ReactFlow provider
vi.mock("@xyflow/react", () => ({
  useViewport: () => ({ x: 0, y: 0, zoom: 1 }),
}));

// Mock the collaboration module so we can control cursor state
let subscribedCallback: ((cursors: Map<string, { x: number; y: number; userName: string; color: string; lastSeen: number; hasCursor: boolean }>) => void) | null = null;
const mockSubscribe = vi.fn();

vi.mock("../../src/collaboration", () => ({
  subscribeCursors: (fn: typeof subscribedCallback) => {
    subscribedCallback = fn;
    mockSubscribe(fn);
    return () => { subscribedCallback = null; };
  },
}));

import { RemoteCursors } from "../../src/components/RemoteCursors";

describe("RemoteCursors", () => {
  beforeEach(() => {
    subscribedCallback = null;
    mockSubscribe.mockClear();
  });

  it("renders nothing when no remote cursors exist", () => {
    const { container } = render(<RemoteCursors />);
    expect(container.querySelector(".remote-cursors-overlay")).toBeNull();
  });

  it("subscribes to cursor updates on mount", () => {
    render(<RemoteCursors />);
    expect(mockSubscribe).toHaveBeenCalledOnce();
  });

  it("renders cursor labels when peers are present", () => {
    render(<RemoteCursors />);

    act(() => {
      subscribedCallback!(new Map([
        ["peer1", { x: 100, y: 200, userName: "Alice", color: "#e74c3c", lastSeen: Date.now(), hasCursor: true }],
      ]));
    });

    expect(screen.getByText("Alice")).toBeDefined();
  });

  it("renders multiple cursors", () => {
    render(<RemoteCursors />);

    act(() => {
      subscribedCallback!(new Map([
        ["peer1", { x: 100, y: 200, userName: "Alice", color: "#e74c3c", lastSeen: Date.now(), hasCursor: true }],
        ["peer2", { x: 300, y: 400, userName: "Bob", color: "#3498db", lastSeen: Date.now(), hasCursor: true }],
      ]));
    });

    expect(screen.getByText("Alice")).toBeDefined();
    expect(screen.getByText("Bob")).toBeDefined();
  });

  it("removes cursor when peer leaves", () => {
    render(<RemoteCursors />);

    act(() => {
      subscribedCallback!(new Map([
        ["peer1", { x: 100, y: 200, userName: "Alice", color: "#e74c3c", lastSeen: Date.now(), hasCursor: true }],
        ["peer2", { x: 300, y: 400, userName: "Bob", color: "#3498db", lastSeen: Date.now(), hasCursor: true }],
      ]));
    });

    expect(screen.getByText("Alice")).toBeDefined();
    expect(screen.getByText("Bob")).toBeDefined();

    act(() => {
      subscribedCallback!(new Map([
        ["peer1", { x: 100, y: 200, userName: "Alice", color: "#e74c3c", lastSeen: Date.now(), hasCursor: true }],
      ]));
    });

    expect(screen.getByText("Alice")).toBeDefined();
    expect(screen.queryByText("Bob")).toBeNull();
  });

  it("applies cursor color to the label", () => {
    render(<RemoteCursors />);

    act(() => {
      subscribedCallback!(new Map([
        ["peer1", { x: 0, y: 0, userName: "Eve", color: "#9b59b6", lastSeen: Date.now(), hasCursor: true }],
      ]));
    });

    const label = screen.getByText("Eve");
    expect(label.style.backgroundColor).toBe("rgb(155, 89, 182)");
  });
});
