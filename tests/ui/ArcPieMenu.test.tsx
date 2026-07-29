import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ArcPieMenu } from "../../src/components/ArcPieMenu";
import type { ArcKind, NetSchema } from "../../src/types";

const updateArc = vi.fn();
const deleteArc = vi.fn();
const reconnectArc = vi.fn();

const schema: NetSchema = {
  name: "root",
  places: { p1: {}, p2: {} },
  transitions: { t1: {} },
  arcs: [
    { source: "p1", target: "t1", kind: "read", weight: 2 },
    { source: "t1", target: "p2", kind: "normal", weight: 1 },
  ],
  subnets: {},
};

type SelectedEdge = {
  source: string;
  target: string;
  kind: ArcKind;
  weight: number;
  clickX: number;
  clickY: number;
} | null;

let selectedEdge: SelectedEdge = {
  source: "p1",
  target: "t1",
  kind: "read",
  weight: 2,
  clickX: 100,
  clickY: 120,
};

vi.mock("../../src/store", () => ({
  useNetStore: (selector: (s: {
    selectedEdge: SelectedEdge;
    netSchema: NetSchema;
    updateArc: typeof updateArc;
    deleteArc: typeof deleteArc;
    reconnectArc: typeof reconnectArc;
  }) => unknown) => selector({
    selectedEdge,
    netSchema: schema,
    updateArc,
    deleteArc,
    reconnectArc,
  }),
}));

describe("ArcPieMenu", () => {
  beforeEach(() => {
    updateArc.mockReset();
    deleteArc.mockReset();
    reconnectArc.mockReset();
    selectedEdge = {
      source: "p1",
      target: "t1",
      kind: "read",
      weight: 2,
      clickX: 100,
      clickY: 120,
    };

    document.body.innerHTML = '<div class="canvas"></div>';
  });

  it("returns null when no edge is selected", () => {
    selectedEdge = null;
    const { container } = render(<ArcPieMenu />);
    expect(container.firstChild).toBeNull();
  });

  it("updates weight and kind, and deletes edge", async () => {
    const user = userEvent.setup();
    render(<ArcPieMenu />);

    await user.click(screen.getByRole("button", { name: "−" }));
    expect(updateArc).toHaveBeenCalledWith("p1", "t1", { weight: 1 });

    await user.click(screen.getByRole("button", { name: "+" }));
    expect(updateArc).toHaveBeenCalledWith("p1", "t1", { weight: 3 });

    await user.selectOptions(screen.getByRole("combobox"), "normal");
    expect(updateArc).toHaveBeenCalledWith("p1", "t1", { kind: "normal" });

    await user.click(screen.getByRole("button", { name: "Delete arc" }));
    expect(deleteArc).toHaveBeenCalledWith("p1", "t1");
  });

  it("disables swap for read/inhibitor input arcs and enables for normal output arcs", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<ArcPieMenu />);

    const swapBtn = screen.getByRole("button", { name: "Swap arc direction" });
    expect(swapBtn).toBeDisabled();
    await user.click(swapBtn);
    expect(reconnectArc).not.toHaveBeenCalled();

    selectedEdge = {
      source: "t1",
      target: "p2",
      kind: "normal",
      weight: 1,
      clickX: 120,
      clickY: 140,
    };
    rerender(<ArcPieMenu />);

    const enabledSwapBtn = screen.getByRole("button", { name: "Swap arc direction" });
    expect(enabledSwapBtn).not.toBeDisabled();
    await user.click(enabledSwapBtn);
    expect(reconnectArc).toHaveBeenCalledWith("t1", "p2", "p2", "t1");
  });
});
