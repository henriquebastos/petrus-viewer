import { compactJson } from "./compactJson";
import { saveHandle } from "./idb";
import type { FlatNetFile, NetFile, NetSchema, ViewState } from "../types";
import { walkSchema } from "./netpath";
import { buildFlatNet, FLAT_NET_KEY_ORDER } from "./flatFormat";
import { flatToNested, unprefixViewState } from "./flatRead";
import { createUnifiedRefLoader } from "./refResolver";
import { isRefBoundary, stripLiveTemplateMetadata } from "./liveSchemaMetadata";

const JSON_TYPES = [{ description: "Petrus JSON", accept: { "application/json": [".json"] } }];

/** Parse raw JSON content as a NetFile (v2 flat format only). */
export function parseNetFile(raw: string): NetFile {
  const parsed = JSON.parse(raw);

  if (parsed.fileVersion !== "2" || !parsed.net) {
    throw new Error('Invalid file: expected fileVersion "2" flat format with a "net" key');
  }

  const flatNet = parsed as FlatNetFile;
  const netSchema = flatToNested(flatNet);
  const viewState = flatNet.viewState
    ? unprefixViewState(flatNet.viewState)
    : null;
  return {
    fileVersion: "2",
    netSchema,
    viewState,
  };
}

/** Serialize a NetFile in the v2 flat format used for saving and exporting. */
export function serializeNetFile(data: NetFile): string {
  const flatNet = buildFlatNet(data);
  return compactJson(flatNet, 0, FLAT_NET_KEY_ORDER) + "\n";
}

/** Write a NetFile to a file handle in v2 flat format. */
export async function writeToHandle(
  handle: FileSystemFileHandle,
  data: NetFile,
): Promise<void> {
  const content = serializeNetFile(data);
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}

/** Save to file. If no handle exists, prompts for a save location. */
export async function saveToFile(
  data: NetFile,
  fileHandle: FileSystemFileHandle | null,
  setFileHandle: (handle: FileSystemFileHandle | null) => void,
): Promise<void> {
  let handle = fileHandle;
  if (!handle) {
    handle = await window.showSaveFilePicker({
      suggestedName: `${data.netSchema.name}.json`,
      types: JSON_TYPES,
    });
    setFileHandle(handle);
    await saveHandle(handle);
  }
  const targetHandle = handle;
  if (!targetHandle) throw new Error("Expected file handle");
  await writeToHandle(targetHandle, data);
}

/** Callback that loads a ref file and returns its text + resolved base path. */
export type RefLoader = (ref: string, basePath: string) => Promise<{ text: string; resolvedPath: string }>;

const defaultRefLoader = createUnifiedRefLoader();


export interface ResolvedNetFile {
  file: NetFile;
  refViewStates: Record<string, ViewState>;
}

/** Resolve all ref subnets in a NetFile by fetching referenced files. */
export async function resolveNetFileRefs(
  file: NetFile,
  baseUrl: string,
  loader: RefLoader = defaultRefLoader,
): Promise<ResolvedNetFile> {
  const refViewStates: Record<string, ViewState> = {};
  const netSchema = await resolveSchemaRefs(file.netSchema, baseUrl, "", refViewStates, loader);
  return {
    file: { ...file, netSchema },
    refViewStates,
  };
}

async function resolveSchemaRefs(
  schema: NetSchema,
  basePath: string,
  prefix: string,
  refViewStates: Record<string, ViewState>,
  loader: RefLoader,
): Promise<NetSchema> {
  const entries = Object.entries(schema.subnets ?? {});
  if (entries.length === 0) return schema;

  const resolved: Record<string, NetSchema> = {};
  for (const [key, sub] of entries) {
    const absKey = prefix ? `${prefix}.${key}` : key;
    if (sub.ref && Object.keys(sub.places ?? {}).length === 0) {
      try {
        const { text, resolvedPath } = await loader(sub.ref, basePath);
        const refFile = parseNetFile(text);
        if (refFile.viewState) {
          refViewStates[absKey] = refFile.viewState;
        }
        let refSchema = await resolveSchemaRefs(refFile.netSchema, resolvedPath, absKey, refViewStates, loader);
        refSchema = { ...refSchema, ref: sub.ref, name: key };
        resolved[key] = refSchema;
      } catch {
        // Ref is unresolvable (e.g. no network access to local files) — keep as stub
        resolved[key] = sub;
      }
    } else {
      resolved[key] = await resolveSchemaRefs(sub, basePath, absKey, refViewStates, loader);
    }
  }

  return { ...schema, subnets: resolved };
}

/** Strip resolved ref content for save — keep only the ref pointer. */
export function stripRefs(schema: NetSchema): NetSchema {
  const entries = Object.entries(schema.subnets ?? {});
  const metadata = stripLiveTemplateMetadata(schema.metadata);

  const subnets: Record<string, NetSchema> = {};
  for (const [key, sub] of entries) {
    if (sub.ref) {
      subnets[key] = { ref: sub.ref } as NetSchema;
    } else {
      subnets[key] = stripRefs(sub);
    }
  }

  const result: NetSchema = {
    ...schema,
    subnets: entries.length > 0 ? subnets : schema.subnets,
  };
  if (metadata) result.metadata = metadata;
  else delete result.metadata;
  return result;
}

/** Strip layout entries that belong to ref subnets (their internals have no layout in the saved file). */
export function stripRefLayout(
  layout: Record<string, [number, number]>,
  schema: NetSchema,
): Record<string, [number, number]> {
  const refs = collectRefSubnets(schema);
  const prefixes = Object.keys(refs);
  if (prefixes.length === 0) return layout;

  const result: Record<string, [number, number]> = {};
  for (const [key, pos] of Object.entries(layout)) {
    let isInternal = false;
    for (const prefix of prefixes) {
      if (key.startsWith(prefix + ".")) { isInternal = true; break; }
    }
    if (!isInternal) result[key] = pos;
  }
  return result;
}

export interface RefSubnetPort { name: string; absPath: string }

export interface RefSubnetInfo {
  /** All interface places (recursive into nested subnets) */
  inputs: RefSubnetPort[];
  outputs: RefSubnetPort[];
  /** Only the ref subnet's own direct interface places (not from nested subnets) */
  directInputs: RefSubnetPort[];
  directOutputs: RefSubnetPort[];
}

/** Collect ref subnets and their interface places from a schema.
 *  When `deep` is true, recurse into ref subnets to find nested refs (for navigation).
 *  When false (default), stop at each ref boundary (for rendering/layout). */
export function collectRefSubnets(schema: NetSchema, rootPrefix = "", deep = false): Record<string, RefSubnetInfo> {
  const result: Record<string, RefSubnetInfo> = {};

  function walk(sub: NetSchema, prefix: string): void {
    for (const [key, child] of Object.entries(sub.subnets ?? {})) {
      const absKey = prefix ? `${prefix}.${key}` : key;
      if (isRefBoundary(child)) {
        const inputs: RefSubnetPort[] = [];
        const outputs: RefSubnetPort[] = [];
        // Skip unresolved ref stubs (no places/transitions yet)
        if (child.places) {
          const walked = walkSchema(child, absKey);
          for (const [placeId, def] of Object.entries(walked.places)) {
            if (def.interface === "input") inputs.push({ name: placeId.slice(absKey.length + 1), absPath: placeId });
            else if (def.interface === "output") outputs.push({ name: placeId.slice(absKey.length + 1), absPath: placeId });
          }
        }
        inputs.sort((a, b) => a.name.localeCompare(b.name));
        outputs.sort((a, b) => a.name.localeCompare(b.name));

        // Direct (shallow) ports: only from the ref subnet's own places
        const directInputs: RefSubnetPort[] = [];
        const directOutputs: RefSubnetPort[] = [];
        for (const [pid, pdef] of Object.entries(child.places ?? {})) {
          const absPath = `${absKey}.${pid}`;
          if (pdef.interface === "input") directInputs.push({ name: pid, absPath });
          else if (pdef.interface === "output") directOutputs.push({ name: pid, absPath });
        }
        directInputs.sort((a, b) => a.name.localeCompare(b.name));
        directOutputs.sort((a, b) => a.name.localeCompare(b.name));

        result[absKey] = { inputs, outputs, directInputs, directOutputs };
        if (deep) walk(child, absKey);
      } else {
        walk(child, absKey);
      }
    }
  }

  walk(schema, rootPrefix);
  return result;
}
