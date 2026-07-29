import type { FlatArc, FlatNetFile, NetFile, NetSchema, ViewState } from "../types";
import { defaultViewState } from "../store/shared";
import { flatToNested } from "./flatRead";
import { LIVE_TEMPLATE_METADATA_KEY } from "./liveSchemaMetadata";

export interface TemporalWorkflowSchema {
  net: string;
  places: FlatNetFile["places"];
  transitions: FlatNetFile["transitions"];
  arcs: FlatArc[];
  view_states?: Record<string, ViewState>;
  ref_origins?: Record<string, string[]>;
}

export interface TemporalNetFile {
  file: NetFile;
  refViewStates: Record<string, ViewState>;
}

export function temporalWorkflowSchemaToNetFile(schema: TemporalWorkflowSchema): TemporalNetFile {
  const rootViewState = getOwnViewState(schema.view_states, schema.net);
  const flatNet: FlatNetFile = {
    fileVersion: "2",
    net: schema.net,
    places: safePathRecord(schema.places ?? {}),
    transitions: safePathRecord(schema.transitions ?? {}),
    arcs: (schema.arcs ?? []).filter((arc) => isSafePath(arc.source) && isSafePath(arc.target)),
    viewState: cloneViewState(rootViewState) ?? defaultViewState(),
  };
  const netSchema = annotateRefOrigins(flatToNested(flatNet), schema.ref_origins ?? {});

  return {
    file: {
      fileVersion: "2",
      netSchema,
      viewState: flatNet.viewState,
    },
    refViewStates: expandRefViewStates(schema.view_states ?? {}, schema.ref_origins ?? {}),
  };
}

function expandRefViewStates(
  viewStates: Record<string, ViewState>,
  refOrigins: Record<string, string[]>,
): Record<string, ViewState> {
  const refViewStates = Object.create(null) as Record<string, ViewState>;
  for (const [templateName, mountPaths] of Object.entries(refOrigins)) {
    if (!hasOwn(viewStates, templateName)) continue;
    const viewState = viewStates[templateName];
    if (!viewState) continue;
    for (const mountPath of mountPaths) {
      if (!isSafePath(mountPath)) continue;
      refViewStates[mountPath] = structuredClone(viewState);
    }
  }
  return refViewStates;
}

function annotateRefOrigins(schema: NetSchema, refOrigins: Record<string, string[]>): NetSchema {
  const root = structuredClone(schema);
  for (const [templateName, mountPaths] of Object.entries(refOrigins)) {
    for (const mountPath of mountPaths) {
      const subnet = getSubnet(root, mountPath);
      if (subnet) {
        subnet.metadata = {
          ...(subnet.metadata ?? {}),
          [LIVE_TEMPLATE_METADATA_KEY]: templateName,
        };
      }
    }
  }
  return root;
}

function getSubnet(schema: NetSchema, path: string): NetSchema | null {
  if (!isSafePath(path)) return null;

  let current = schema;
  for (const part of path.split(".")) {
    const subnets = current.subnets ?? {};
    if (!hasOwn(subnets, part)) return null;
    const next = subnets[part];
    if (!next) return null;
    current = next;
  }
  return current;
}

function getOwnViewState(
  viewStates: Record<string, ViewState> | undefined,
  netName: string,
): ViewState | undefined {
  if (!viewStates || !hasOwn(viewStates, netName)) return undefined;
  return viewStates[netName];
}

function cloneViewState(viewState: ViewState | undefined): ViewState | undefined {
  return viewState ? structuredClone(viewState) : undefined;
}

function safePathRecord<T>(record: Record<string, T>): Record<string, T> {
  const result = Object.create(null) as Record<string, T>;
  for (const [key, value] of Object.entries(record)) {
    if (isSafePath(key)) result[key] = value;
  }
  return result;
}

function isSafePath(path: string): boolean {
  const parts = path.split(".");
  return parts.length > 0 && parts.every((part) => part !== "" && !isDangerousKey(part));
}

function isDangerousKey(key: string): boolean {
  return key === "__proto__" || key === "prototype" || key === "constructor";
}

function hasOwn<T extends object>(obj: T, key: PropertyKey): key is keyof T {
  return Object.prototype.hasOwnProperty.call(obj, key);
}
