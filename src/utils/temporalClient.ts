import type { RuntimeState } from "../types";
import { temporalWorkflowSchemaToNetFile, type TemporalNetFile, type TemporalWorkflowSchema } from "./temporalSchema";
import { normalizeRuntimeState } from "./temporalState";

export interface TemporalConnection {
  host: string;
  namespace: string;
  queue: string;
  workflowId: string;
}

export const DEFAULT_HOST = "localhost:7243";

export interface WorkflowExecution {
  workflowId: string;
  runId: string;
  status: string;
  type: string;
  taskQueue: string;
  startTime: string;
}

export class TemporalError extends Error {
  readonly method: string;
  readonly url: string;
  readonly status: number | null;
  readonly responseBody: string | null;

  constructor(
    message: string,
    method: string,
    url: string,
    status: number | null,
    responseBody: string | null,
  ) {
    super(message);
    this.name = "TemporalError";
    this.method = method;
    this.url = url;
    this.status = status;
    this.responseBody = responseBody;
  }
}

function baseUrl(host: string): string {
  if (host === DEFAULT_HOST) return "/temporal";
  const h = host.includes("://") ? host : `http://${host}`;
  return h.replace(/\/$/, "");
}

async function temporalFetch(url: string, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? "GET";
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    throw new TemporalError(
      e instanceof Error ? e.message : "Network error",
      method, url, null, null,
    );
  }
  if (!res.ok) {
    let body: string | null = null;
    try { body = await res.text(); } catch { /* ignore */ }
    throw new TemporalError(
      `${res.status} ${res.statusText}`,
      method, url, res.status, body,
    );
  }
  return res;
}

export async function listWorkflows(host: string, namespace: string, queue?: string): Promise<WorkflowExecution[]> {
  const base = baseUrl(host);
  const params = new URLSearchParams();
  if (queue) params.set("query", `TaskQueue="${queue}"`);
  const qs = params.toString() ? `?${params}` : "";
  const url = `${base}/api/v1/namespaces/${encodeURIComponent(namespace)}/workflows${qs}`;
  const res = await temporalFetch(url);
  const data = await res.json();
  const executions: unknown[] = data.executions ?? [];
  return executions.map((ex: unknown) => {
    const e = ex as Record<string, unknown>;
    const execution = (e.execution ?? {}) as Record<string, unknown>;
    const wfType = (e.type ?? {}) as Record<string, unknown>;
    const status = (e.status ?? "UNKNOWN") as string;
    const startTime = (e.startTime ?? "") as string;
    const taskQueue = ((e.taskQueue ?? "") as string);
    return {
      workflowId: (execution.workflowId ?? "") as string,
      runId: (execution.runId ?? "") as string,
      status: status.replace("WORKFLOW_EXECUTION_STATUS_", ""),
      type: (wfType.name ?? "") as string,
      taskQueue,
      startTime,
    };
  });
}

async function queryWorkflow<T>(host: string, namespace: string, workflowId: string, queryName: string): Promise<T> {
  const base = baseUrl(host);
  const url = `${base}/api/v1/namespaces/${encodeURIComponent(namespace)}/workflows/${encodeURIComponent(workflowId)}/query/${queryName}`;
  const res = await temporalFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  const data = await res.json();
  return decodeQueryResult<T>(data, url);
}

function decodeQueryResult<T>(data: Record<string, unknown>, url: string): T {
  const body = JSON.stringify(data, null, 2);

  // The HTTP API returns queryResult as either:
  //   - an array of already-decoded objects: { "queryResult": [ {...} ] }
  //   - an object with base64-encoded payloads: { "queryResult": { "payloads": [{ "data": "..." }] } }
  const qr = data.queryResult ?? data.query_result;
  if (!qr) {
    throw new TemporalError("Missing queryResult in response", "POST", url, 200, body);
  }

  if (Array.isArray(qr)) {
    if (qr.length === 0) {
      throw new TemporalError("Empty queryResult array", "POST", url, 200, body);
    }
    return qr[0] as T;
  }

  const payloads = (qr as Record<string, unknown>).payloads as unknown[] | undefined;
  if (!payloads || payloads.length === 0) {
    throw new TemporalError("No payloads in queryResult", "POST", url, 200, body);
  }
  const payload = payloads[0] as Record<string, unknown>;
  const b64 = payload.data as string;
  if (!b64) {
    throw new TemporalError("Empty payload data", "POST", url, 200, body);
  }
  return JSON.parse(decodePayloadData(b64)) as T;
}

function decodePayloadData(data: string): string {
  try {
    const binary = atob(data);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return data;
  }
}

export async function queryWorkflowState(host: string, namespace: string, workflowId: string): Promise<RuntimeState> {
  return normalizeRuntimeState(await queryWorkflow<RuntimeState>(host, namespace, workflowId, "get_state"));
}

export async function queryWorkflowSchema(host: string, namespace: string, workflowId: string): Promise<TemporalNetFile> {
  const schema = await queryWorkflow<TemporalWorkflowSchema>(host, namespace, workflowId, "get_schema");
  return temporalWorkflowSchemaToNetFile(schema);
}
