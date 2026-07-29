import { useState, useCallback } from "react";
import { useNetStore } from "../store";
import {
  listWorkflows,
  queryWorkflowSchema,
  queryWorkflowState,
  TemporalError,
  DEFAULT_HOST,
  type WorkflowExecution,
} from "../utils/temporalClient";

interface Props {
  onClose: () => void;
}

interface ErrorInfo {
  message: string;
  method: string | null;
  url: string | null;
  status: number | null;
  responseBody: string | null;
}

function toErrorInfo(e: unknown): ErrorInfo {
  if (e instanceof TemporalError) {
    return {
      message: e.message,
      method: e.method,
      url: e.url,
      status: e.status,
      responseBody: e.responseBody,
    };
  }
  return {
    message: e instanceof Error ? e.message : String(e),
    method: null, url: null, status: null, responseBody: null,
  };
}

export function TemporalConnect({ onClose }: Props) {
  const loadFile = useNetStore((s) => s.loadFile);
  const loadRuntimeState = useNetStore((s) => s.loadRuntimeState);
  const enterLive = useNetStore((s) => s.enterLive);
  const setTemporalConnection = useNetStore((s) => s.setTemporalConnection);
  const prevConn = useNetStore((s) => s.temporalConnection);

  const [host, setHost] = useState(prevConn?.host ?? DEFAULT_HOST);
  const [namespace, setNamespace] = useState(prevConn?.namespace ?? "optibox");
  const [queue, setQueue] = useState(prevConn?.queue ?? "");
  const [workflows, setWorkflows] = useState<WorkflowExecution[]>([]);
  const [selected, setSelected] = useState<WorkflowExecution | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ErrorInfo | null>(null);
  const [fetched, setFetched] = useState(false);
  const handleList = useCallback(async () => {
    setError(null);
    setLoading(true);
    setSelected(null);
    try {
      const wfs = await listWorkflows(host, namespace, queue || undefined);
      setWorkflows(wfs);
      setFetched(true);
    } catch (e) {
      setError(toErrorInfo(e));
    } finally {
      setLoading(false);
    }
  }, [host, namespace, queue]);

  const handleLoad = useCallback(async () => {
    if (!selected) return;
    setError(null);
    setLoading(true);
    try {
      const [schema, rs] = await Promise.all([
        queryWorkflowSchema(host, namespace, selected.workflowId),
        queryWorkflowState(host, namespace, selected.workflowId),
      ]);
      const conn = { host, namespace, queue, workflowId: selected.workflowId };
      loadFile(schema.file, null, schema.refViewStates);
      loadRuntimeState(rs);
      setTemporalConnection(conn);
      onClose();
    } catch (e) {
      setError(toErrorInfo(e));
    } finally {
      setLoading(false);
    }
  }, [host, namespace, queue, selected, loadFile, loadRuntimeState, setTemporalConnection, onClose]);

  const handleWatchLive = useCallback(async () => {
    if (!selected) return;
    setError(null);
    setLoading(true);
    try {
      const [schema, rs] = await Promise.all([
        queryWorkflowSchema(host, namespace, selected.workflowId),
        queryWorkflowState(host, namespace, selected.workflowId),
      ]);
      const conn = { host, namespace, queue, workflowId: selected.workflowId };
      loadFile(schema.file, null, schema.refViewStates);
      enterLive(rs, conn);
      onClose();
    } catch (e) {
      setError(toErrorInfo(e));
    } finally {
      setLoading(false);
    }
  }, [host, namespace, queue, selected, loadFile, enterLive, onClose]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") handleList();
  };

  return (
    <div className="temporal-overlay" onMouseDown={onClose}>
      <div className="temporal-dialog" onMouseDown={(e) => e.stopPropagation()}>
        <div className="temporal-header">
          <span>Connect to Temporal</span>
          <button className="temporal-close" onClick={onClose}>&times;</button>
        </div>

        <div className="temporal-body">
          <div className="temporal-fields">
            <div className="temporal-field">
              <label className="temporal-label">Host</label>
              <input
                className="temporal-input"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={DEFAULT_HOST}
              />
            </div>
            <div className="temporal-field">
              <label className="temporal-label">Namespace</label>
              <input
                className="temporal-input"
                value={namespace}
                onChange={(e) => setNamespace(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="default"
              />
            </div>
            <div className="temporal-field temporal-field--queue">
              <label className="temporal-label">Queue</label>
              <div className="temporal-ns-row">
                <input
                  className="temporal-input"
                  value={queue}
                  onChange={(e) => setQueue(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="all queues"
                />
                <button className="temporal-btn" onClick={handleList} disabled={loading || !host || !namespace}>
                  {fetched ? "Refresh" : "List"}
                </button>
              </div>
            </div>
          </div>

          {error && (
            <div className="temporal-error">
              <div className="temporal-error-message">{error.message}</div>
              {error.url && (
                <div className="temporal-error-detail">
                  <span className="temporal-error-label">Request</span>
                  <code>{error.method} {error.url}</code>
                </div>
              )}
              {error.responseBody && (
                <div className="temporal-error-detail">
                  <span className="temporal-error-label">Response{error.status ? ` (${error.status})` : ""}</span>
                  <pre className="temporal-error-body">{error.responseBody}</pre>
                </div>
              )}
              {error.status === null && error.url && (
                <div className="temporal-error-detail">
                  <span className="temporal-error-label">Hint</span>
                  <span>Check that Temporal is running with --http-port and the host is reachable</span>
                </div>
              )}
            </div>
          )}

          {workflows.length > 0 && (
            <div className="temporal-workflows">
              <table className="temporal-table">
                <thead>
                  <tr>
                    <th>Workflow ID</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th>Started</th>
                  </tr>
                </thead>
                <tbody>
                  {workflows.map((wf) => (
                    <tr
                      key={wf.runId}
                      className={selected?.runId === wf.runId ? "temporal-row--selected" : ""}
                      onClick={() => setSelected(wf)}
                    >
                      <td className="temporal-cell-id">{wf.workflowId}</td>
                      <td>{wf.type}</td>
                      <td>
                        <span className={`temporal-status temporal-status--${wf.status.toLowerCase()}`}>
                          {wf.status}
                        </span>
                      </td>
                      <td>{wf.startTime ? new Date(wf.startTime).toLocaleString() : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {fetched && workflows.length === 0 && !error && (
            <div className="temporal-empty">No workflows found in "{namespace}"</div>
          )}
        </div>

        <div className="temporal-footer">
          <button className="temporal-btn" onClick={onClose}>Cancel</button>
          <button className="temporal-btn temporal-btn--live" onClick={handleWatchLive} disabled={!selected || loading}>
            Watch Live
          </button>
          <button className="temporal-btn temporal-btn--primary" onClick={handleLoad} disabled={!selected || loading}>
            {loading ? "Loading…" : "Load State"}
          </button>
        </div>
      </div>
    </div>
  );
}
