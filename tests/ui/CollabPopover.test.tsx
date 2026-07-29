import { render, screen, fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/collaboration", () => ({
  getUserName: vi.fn(() => "Alice"),
  setUserName: vi.fn(),
}));

import { CollabPopover } from "../../src/components/CollabPopover";
import { setUserName } from "../../src/collaboration";

describe("CollabPopover", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders peer count and peer list", () => {
    render(
      <CollabPopover
        peerCount={2}
        peers={[
          { name: "Bob", color: "#e74c3c" },
          { name: "Carol", color: "#3498db" },
        ]}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText("2 peers connected")).toBeInTheDocument();
    expect(screen.getByText("Bob")).toBeInTheDocument();
    expect(screen.getByText("Carol")).toBeInTheDocument();
  });

  it("renders singular 'peer' for count of 1", () => {
    render(
      <CollabPopover
        peerCount={1}
        peers={[{ name: "Bob", color: "#e74c3c" }]}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText("1 peer connected")).toBeInTheDocument();
  });

  it("shows current user name in input", () => {
    render(
      <CollabPopover peerCount={0} peers={[]} onClose={vi.fn()} />,
    );

    const input = screen.getByDisplayValue("Alice");
    expect(input).toBeInTheDocument();
  });

  it("commits name on blur", () => {
    render(
      <CollabPopover peerCount={0} peers={[]} onClose={vi.fn()} />,
    );

    const input = screen.getByDisplayValue("Alice");
    fireEvent.change(input, { target: { value: "Zara" } });
    fireEvent.blur(input);

    expect(setUserName).toHaveBeenCalledWith("Zara");
  });

  it("commits name on Enter", () => {
    render(
      <CollabPopover peerCount={0} peers={[]} onClose={vi.fn()} />,
    );

    const input = screen.getByDisplayValue("Alice");
    fireEvent.change(input, { target: { value: "Zara" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(setUserName).toHaveBeenCalledWith("Zara");
  });

  it("calls onClose on Escape", () => {
    const onClose = vi.fn();
    render(
      <CollabPopover peerCount={0} peers={[]} onClose={onClose} />,
    );

    const input = screen.getByDisplayValue("Alice");
    fireEvent.keyDown(input, { key: "Escape" });

    expect(onClose).toHaveBeenCalledOnce();
  });

  it("calls onClose on outside pointerdown", () => {
    const onClose = vi.fn();
    render(
      <CollabPopover peerCount={0} peers={[]} onClose={onClose} />,
    );

    fireEvent.pointerDown(document.body);

    expect(onClose).toHaveBeenCalledOnce();
  });
});
