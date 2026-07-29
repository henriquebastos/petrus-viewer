import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TransitionNode } from "../../src/components/TransitionNode";

const renameNode = vi.fn();
const setTransitionGuard = vi.fn();
const startFire = vi.fn();

let mockState = {
  renameNode,
  setTransitionGuard,
  startFire,
  firingAnimation: null as { transitionId: string } | null,
  mode: "edit",
};

vi.mock("../../src/store", () => ({
  useNetStore: (selector: (s: typeof mockState) => unknown) => selector(mockState),
}));

vi.mock("../../src/components/NodeHandles", () => ({
  NodeHandles: () => <div data-testid="node-handles" />,
}));

vi.mock("@xyflow/react", () => ({
  useConnection: () => ({ inProgress: false, toNode: null }),
}));

describe("TransitionNode", () => {
  beforeEach(() => {
    renameNode.mockReset();
    setTransitionGuard.mockReset();
    startFire.mockReset();
    mockState = {
      renameNode,
      setTransitionGuard,
      startFire,
      firingAnimation: null,
      mode: "edit",
    };
  });

  it("fires on single click when enabled and not in replay mode", async () => {
    const user = userEvent.setup();
    render(<TransitionNode id="t1" selected={false} data={{ label: "T1", enabled: true }} xPos={0} yPos={0} dragging={false} zIndex={0} />);

    await user.click(document.querySelector(".transition-bar")!);
    expect(startFire).toHaveBeenCalledWith("t1");
  });

  it("does not fire in replay mode", async () => {
    mockState = {
      ...mockState,
      mode: "replay",
    };

    const user = userEvent.setup();
    render(<TransitionNode id="t1" selected={false} data={{ label: "T1", enabled: true }} xPos={0} yPos={0} dragging={false} zIndex={0} />);

    await user.click(document.querySelector(".transition-bar")!);
    expect(startFire).not.toHaveBeenCalled();
  });

  it("edits guard from placeholder", async () => {
    const user = userEvent.setup();
    render(<TransitionNode id="t1" selected data={{ label: "T1", enabled: true }} xPos={0} yPos={0} dragging={false} zIndex={0} />);

    await user.click(screen.getByText("[+]", { selector: ".transition-guard--placeholder" }));
    const input = screen.getByPlaceholderText("guard");
    await user.type(input, "x > 0{enter}");

    expect(setTransitionGuard).toHaveBeenCalledWith("t1", "x > 0");
  });

  it("renames node from inline label editor", async () => {
    const user = userEvent.setup();
    render(<TransitionNode id="t1" selected={false} data={{ label: "T1", enabled: true }} xPos={0} yPos={0} dragging={false} zIndex={0} />);

    await user.dblClick(screen.getByText("T1"));
    const input = screen.getByDisplayValue("t1");
    await user.clear(input);
    await user.type(input, "t2{enter}");

    expect(renameNode).toHaveBeenCalledWith("t1", "t2");
  });
});
