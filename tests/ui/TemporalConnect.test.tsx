import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocked = vi.hoisted(() => {
  const store = {
    temporalConnection: null as { host: string; namespace: string; queue: string; workflowId: string } | null,
    loadFile: vi.fn(),
    loadRuntimeState: vi.fn(),
    enterLive: vi.fn(),
    setTemporalConnection: vi.fn(),
  };

  const schemaResult = {
    file: {
      fileVersion: "2",
      netSchema: { name: "demo", places: {}, transitions: {}, arcs: [], subnets: {} },
      viewState: { layout: { p1: [1, 2] } },
    },
    refViewStates: { leg: { layout: { ready: [3, 4] } } },
  };
  const runtimeState = {
    terminal: false,
    terminal_place: null,
    marking: {},
    history: { net: "demo", states: [{ fired: null, marking: {}, context: {} }], current: 0 },
  };

  const useNetStore = ((selector: (s: typeof store) => unknown) => selector(store)) as {
    (selector: (s: typeof store) => unknown): unknown;
    getState: () => typeof store;
  };
  useNetStore.getState = () => store;

  return {
    store,
    useNetStore,
    schemaResult,
    runtimeState,
    listWorkflows: vi.fn(async () => ([{
      workflowId: "workflow-1",
      runId: "run-1",
      status: "RUNNING",
      type: "SamplePetriNetWorkflow",
      taskQueue: "sample-queue",
      startTime: "2026-06-05T12:00:00Z",
    }])),
    queryWorkflowSchema: vi.fn(async () => schemaResult),
    queryWorkflowState: vi.fn(async () => runtimeState),
  };
});

vi.mock("../../src/store", () => ({
  useNetStore: mocked.useNetStore,
}));

vi.mock("../../src/utils/temporalClient", () => ({
  DEFAULT_HOST: "localhost:7243",
  TemporalError: class TemporalError extends Error {},
  listWorkflows: mocked.listWorkflows,
  queryWorkflowSchema: mocked.queryWorkflowSchema,
  queryWorkflowState: mocked.queryWorkflowState,
}));

import { TemporalConnect } from "../../src/components/TemporalConnect";

describe("TemporalConnect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  async function listAndSelectWorkflow() {
    render(<TemporalConnect onClose={vi.fn()} />);
    fireEvent.click(screen.getByText("List"));
    const row = await screen.findByText("workflow-1");
    fireEvent.click(row);
  }

  it("loads live workflow schema before loading a runtime state", async () => {
    const onClose = vi.fn();
    render(<TemporalConnect onClose={onClose} />);
    fireEvent.click(screen.getByText("List"));
    const row = await screen.findByText("workflow-1");
    fireEvent.click(row);

    fireEvent.click(screen.getByText("Load State"));

    await waitFor(() => expect(mocked.store.loadRuntimeState).toHaveBeenCalledOnce());
    expect(mocked.store.loadFile).toHaveBeenCalledOnce();
    expect(mocked.store.loadFile.mock.invocationCallOrder[0]).toBeLessThan(
      mocked.store.loadRuntimeState.mock.invocationCallOrder[0],
    );
    expect(mocked.queryWorkflowSchema).toHaveBeenCalledWith("localhost:7243", "optibox", "workflow-1");
    expect(mocked.queryWorkflowState).toHaveBeenCalledWith("localhost:7243", "optibox", "workflow-1");
    expect(mocked.store.loadFile).toHaveBeenCalledWith(
      mocked.schemaResult.file,
      null,
      mocked.schemaResult.refViewStates,
    );
    expect(mocked.store.loadRuntimeState).toHaveBeenCalledWith(mocked.runtimeState);
    expect(mocked.store.setTemporalConnection).toHaveBeenCalledWith({
      host: "localhost:7243",
      namespace: "optibox",
      queue: "",
      workflowId: "workflow-1",
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("loads live workflow schema before entering live mode", async () => {
    await listAndSelectWorkflow();

    fireEvent.click(screen.getByText("Watch Live"));

    await waitFor(() => expect(mocked.store.enterLive).toHaveBeenCalledOnce());
    expect(mocked.store.loadFile).toHaveBeenCalledOnce();
    expect(mocked.store.loadFile.mock.invocationCallOrder[0]).toBeLessThan(
      mocked.store.enterLive.mock.invocationCallOrder[0],
    );
    expect(mocked.store.loadFile).toHaveBeenCalledWith(
      mocked.schemaResult.file,
      null,
      mocked.schemaResult.refViewStates,
    );
    expect(mocked.store.enterLive).toHaveBeenCalledWith(mocked.runtimeState, {
      host: "localhost:7243",
      namespace: "optibox",
      queue: "",
      workflowId: "workflow-1",
    });
  });
});
