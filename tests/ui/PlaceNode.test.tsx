import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlaceNode } from "../../src/components/PlaceNode";

const renameNode = vi.fn();
const setPlaceTokens = vi.fn();

let mockState = {
  renameNode,
  setPlaceTokens,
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
  NodeToolbar: ({ children }: { children: unknown }) => <div data-testid="node-toolbar">{children as never}</div>,
  Position: { Top: "top", Bottom: "bottom", Left: "left", Right: "right" },
}));

describe("PlaceNode", () => {
  beforeEach(() => {
    renameNode.mockReset();
    setPlaceTokens.mockReset();
    mockState = {
      renameNode,
      setPlaceTokens,
      mode: "edit",
    };
  });

  it("shows token controls when selected and updates token count", async () => {
    const user = userEvent.setup();
    render(<PlaceNode id="p1" selected data={{ label: "P1", tokens: 2 }} xPos={0} yPos={0} dragging={false} zIndex={0} />);

    await user.click(screen.getByRole("button", { name: "−" }));
    expect(setPlaceTokens).toHaveBeenCalledWith("p1", 1);

    await user.click(screen.getByRole("button", { name: "+" }));
    expect(setPlaceTokens).toHaveBeenCalledWith("p1", 3);
  });

  it("renders numeric token count for values above five", () => {
    render(<PlaceNode id="p1" selected={false} data={{ label: "P1", tokens: 7 }} xPos={0} yPos={0} dragging={false} zIndex={0} />);

    expect(screen.getByText("7")).toBeInTheDocument();
    expect(document.querySelectorAll(".token-dot")).toHaveLength(0);
  });

  it("renames node from inline label editor", async () => {
    const user = userEvent.setup();
    render(<PlaceNode id="p1" selected data={{ label: "P1", tokens: 1 }} xPos={0} yPos={0} dragging={false} zIndex={0} />);

    await user.dblClick(screen.getByText("P1"));
    const input = screen.getByDisplayValue("p1");
    await user.clear(input);
    await user.type(input, "p2{enter}");

    expect(renameNode).toHaveBeenCalledWith("p1", "p2");
  });

  it("hides token controls in replay mode", () => {
    mockState = {
      renameNode,
      setPlaceTokens,
      mode: "replay",
    };

    render(<PlaceNode id="p1" selected data={{ label: "P1", tokens: 2 }} xPos={0} yPos={0} dragging={false} zIndex={0} />);

    expect(screen.queryByRole("button", { name: "−" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "+" })).not.toBeInTheDocument();
  });
});
