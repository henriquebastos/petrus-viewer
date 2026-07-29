import type { ArcDef, NetSchema, NodeId, PlaceDef, TransitionDef } from "../types";

// ── Walk: collect all places, transitions, arcs with absolute paths ──

export interface WalkResult {
  places: Record<NodeId, PlaceDef>;
  transitions: Record<NodeId, TransitionDef>;
  arcs: ArcDef[];
}

export function walkSchema(schema: NetSchema, prefix?: string): WalkResult {
  const places: Record<NodeId, PlaceDef> = {};
  const transitions: Record<NodeId, TransitionDef> = {};
  const arcs: ArcDef[] = [];

  const pfx = prefix ?? "";
  const dot = pfx ? pfx + "." : "";

  for (const [id, def] of Object.entries(schema.places)) {
    places[(dot + id) as NodeId] = def;
  }

  for (const [id, def] of Object.entries(schema.transitions)) {
    transitions[(dot + id) as NodeId] = def;
  }

  for (const arc of schema.arcs) {
    arcs.push({ ...arc, source: (dot + arc.source) as NodeId, target: (dot + arc.target) as NodeId });
  }

  for (const [subName, subSchema] of Object.entries(schema.subnets ?? {})) {
    // Skip unresolved ref stubs (they only have a `ref` pointer, no content)
    if (subSchema.ref && !subSchema.places) continue;
    const sub = walkSchema(subSchema, dot + subName);
    Object.assign(places, sub.places);
    Object.assign(transitions, sub.transitions);
    arcs.push(...sub.arcs);
  }

  return { places, transitions, arcs };
}

// ── Navigate to a specific subnet ────────────────────────────────

export function getSubnetAt(schema: NetSchema, dotPath: string): NetSchema {
  if (!dotPath) return schema;
  const parts = dotPath.split(".");
  let current = schema;
  for (const part of parts) {
    if (!(part in (current.subnets ?? {}))) {
      throw new Error(`Subnet "${part}" not found in path "${dotPath}"`);
    }
    current = current.subnets[part];
  }
  return current;
}

// ── Immutable deep update at a subnet path ───────────────────────

export function updateSubnetAt(
  schema: NetSchema,
  dotPath: string,
  updater: (sub: NetSchema) => NetSchema,
): NetSchema {
  if (!dotPath) return updater(schema);
  const parts = dotPath.split(".");
  const [first, ...rest] = parts;
  const restPath = rest.join(".");
  const existing = (schema.subnets ?? {})[first];
  const child: NetSchema = existing ?? {
    name: first,
    version: null,
    metadata: {},
    places: {},
    transitions: {},
    arcs: [],
    subnets: {},
  };
  return {
    ...schema,
    subnets: {
      ...(schema.subnets ?? {}),
      [first]: updateSubnetAt(child, restPath, updater),
    },
  };
}

// ── Parse a dot-path into subnet path + local name ───────────────

export function parseNodeId(
  id: NodeId | string,
  schema: NetSchema,
  opts?: { autoCreate?: boolean },
): { subnetPath: string; localName: NodeId } {
  const parts = id.split(".");
  if (parts.length === 1) return { subnetPath: "", localName: id as NodeId };

  // When auto-creating, all segments except the last are the subnet path.
  if (opts?.autoCreate) {
    return {
      subnetPath: parts.slice(0, -1).join("."),
      localName: parts[parts.length - 1] as NodeId,
    };
  }

  let current = schema;
  const consumed: string[] = [];

  for (let i = 0; i < parts.length - 1; i++) {
    if (parts[i] in (current.subnets ?? {})) {
      consumed.push(parts[i]);
      current = current.subnets[parts[i]];
    } else {
      break;
    }
  }

  return {
    subnetPath: consumed.join("."),
    localName: parts.slice(consumed.length).join(".") as NodeId,
  };
}

// ── Find LCA of two subnet paths ─────────────────────────────────

export function findLCA(path1: string, path2: string): string {
  if (!path1 || !path2) return "";
  const parts1 = path1.split(".");
  const parts2 = path2.split(".");
  const common: string[] = [];
  for (let i = 0; i < Math.min(parts1.length, parts2.length); i++) {
    if (parts1[i] === parts2[i]) common.push(parts1[i]);
    else break;
  }
  return common.join(".");
}

// ── Find which net contains a specific arc ───────────────────────

export function findArcNet(
  schema: NetSchema,
  absSource: string,
  absTarget: string,
  prefix: string,
): string | null {
  const dot = prefix ? prefix + "." : "";

  for (const arc of schema.arcs) {
    if (dot + arc.source === absSource && dot + arc.target === absTarget) {
      return prefix;
    }
  }

  for (const [name, sub] of Object.entries(schema.subnets ?? {})) {
    const result = findArcNet(sub, absSource, absTarget, dot + name);
    if (result !== null) return result;
  }

  return null;
}

// ── Remove all arcs whose source or target starts with an absolute prefix ──

export function removeArcsWithPrefix(
  schema: NetSchema,
  absPrefix: string,
  schemaPrefix: string,
): NetSchema {
  const dot = schemaPrefix ? schemaPrefix + "." : "";
  const matchPrefix = absPrefix + ".";

  const filteredArcs = schema.arcs.filter((a) => {
    const absSrc = dot + a.source;
    const absTgt = dot + a.target;
    return !absSrc.startsWith(matchPrefix) && !absTgt.startsWith(matchPrefix);
  });

  let subnetsChanged = false;
  const newSubnets: Record<string, NetSchema> = {};
  for (const [name, sub] of Object.entries(schema.subnets ?? {})) {
    const updated = removeArcsWithPrefix(sub, absPrefix, dot + name);
    newSubnets[name] = updated;
    if (updated !== sub) subnetsChanged = true;
  }

  if (filteredArcs.length === schema.arcs.length && !subnetsChanged) return schema;

  return {
    ...schema,
    arcs: filteredArcs,
    ...(subnetsChanged ? { subnets: newSubnets } : {}),
  };
}

// ── Rename a prefix in all arcs across the schema tree ────────────

export function renamePrefixInAllArcs(
  schema: NetSchema,
  oldAbsPrefix: string,
  newAbsPrefix: string,
  schemaPrefix: string,
): NetSchema {
  const dot = schemaPrefix ? schemaPrefix + "." : "";
  const oldMatch = oldAbsPrefix + ".";

  let arcsChanged = false;
  const newArcs = schema.arcs.map((a): ArcDef => {
    let s: NodeId = a.source, t: NodeId = a.target;
    const absSrc = dot + s;
    const absTgt = dot + t;

    if (absSrc.startsWith(oldMatch)) {
      const relNew = newAbsPrefix + absSrc.slice(oldAbsPrefix.length);
      s = (relNew.startsWith(dot) ? relNew.slice(dot.length) : relNew) as NodeId;
      arcsChanged = true;
    }
    if (absTgt.startsWith(oldMatch)) {
      const relNew = newAbsPrefix + absTgt.slice(oldAbsPrefix.length);
      t = (relNew.startsWith(dot) ? relNew.slice(dot.length) : relNew) as NodeId;
      arcsChanged = true;
    }
    if (s !== a.source || t !== a.target) return { ...a, source: s, target: t };
    return a;
  });

  let subnetsChanged = false;
  const newSubnets: Record<string, NetSchema> = {};
  for (const [name, sub] of Object.entries(schema.subnets ?? {})) {
    const updated = renamePrefixInAllArcs(sub, oldAbsPrefix, newAbsPrefix, dot + name);
    newSubnets[name] = updated;
    if (updated !== sub) subnetsChanged = true;
  }

  if (!arcsChanged && !subnetsChanged) return schema;

  return {
    ...schema,
    ...(arcsChanged ? { arcs: newArcs } : {}),
    ...(subnetsChanged ? { subnets: newSubnets } : {}),
  };
}

// ── Remove all arcs referencing an absolute node ID ──────────────

export function removeArcsReferencing(
  schema: NetSchema,
  absoluteId: string,
  prefix: string,
): NetSchema {
  const dot = prefix ? prefix + "." : "";

  const filteredArcs = schema.arcs.filter((a) => {
    return (dot + a.source) !== absoluteId && (dot + a.target) !== absoluteId;
  });

  let subnetsChanged = false;
  const newSubnets: Record<string, NetSchema> = {};
  for (const [name, sub] of Object.entries(schema.subnets ?? {})) {
    const updated = removeArcsReferencing(sub, absoluteId, dot + name);
    newSubnets[name] = updated;
    if (updated !== sub) subnetsChanged = true;
  }

  if (filteredArcs.length === schema.arcs.length && !subnetsChanged) return schema;

  return {
    ...schema,
    arcs: filteredArcs,
    ...(subnetsChanged ? { subnets: newSubnets } : {}),
  };
}

// ── Rename a node in all arcs across the schema tree ─────────────

export function renameInAllArcs(
  schema: NetSchema,
  oldAbsId: string,
  newAbsId: string,
  prefix: string,
): NetSchema {
  const dot = prefix ? prefix + "." : "";

  let arcsChanged = false;
  const newArcs = schema.arcs.map((a): ArcDef => {
    let s: NodeId = a.source, t: NodeId = a.target;
    if (dot + s === oldAbsId) {
      s = (newAbsId.startsWith(dot) ? newAbsId.slice(dot.length) : newAbsId) as NodeId;
      arcsChanged = true;
    }
    if (dot + t === oldAbsId) {
      t = (newAbsId.startsWith(dot) ? newAbsId.slice(dot.length) : newAbsId) as NodeId;
      arcsChanged = true;
    }
    if (s !== a.source || t !== a.target) return { ...a, source: s, target: t };
    return a;
  });

  let subnetsChanged = false;
  const newSubnets: Record<string, NetSchema> = {};
  for (const [name, sub] of Object.entries(schema.subnets ?? {})) {
    const updated = renameInAllArcs(sub, oldAbsId, newAbsId, dot + name);
    newSubnets[name] = updated;
    if (updated !== sub) subnetsChanged = true;
  }

  if (!arcsChanged && !subnetsChanged) return schema;

  return {
    ...schema,
    ...(arcsChanged ? { arcs: newArcs } : {}),
    ...(subnetsChanged ? { subnets: newSubnets } : {}),
  };
}

// ── Update a specific arc's options across the schema tree ───────

export function pruneEmptySubnets(schema: NetSchema): NetSchema {
  const pruned: Record<string, NetSchema> = {};
  let changed = false;

  for (const [name, sub] of Object.entries(schema.subnets ?? {})) {
    const prunedSub = pruneEmptySubnets(sub);
    const isEmpty =
      Object.keys(prunedSub.places).length === 0 &&
      Object.keys(prunedSub.transitions).length === 0 &&
      prunedSub.arcs.length === 0 &&
      Object.keys(prunedSub.subnets ?? {}).length === 0;

    if (isEmpty) {
      changed = true;
    } else {
      pruned[name] = prunedSub;
      if (prunedSub !== sub) changed = true;
    }
  }

  if (!changed) return schema;
  return { ...schema, subnets: pruned };
}

export function updateArcOptions(
  schema: NetSchema,
  absSource: string,
  absTarget: string,
  updater: (arc: ArcDef) => ArcDef,
  prefix: string,
): NetSchema {
  const dot = prefix ? prefix + "." : "";

  let arcsChanged = false;
  const newArcs = schema.arcs.map((a): ArcDef => {
    if (dot + a.source === absSource && dot + a.target === absTarget) {
      arcsChanged = true;
      return updater(a);
    }
    return a;
  });

  let subnetsChanged = false;
  const newSubnets: Record<string, NetSchema> = {};
  for (const [name, sub] of Object.entries(schema.subnets ?? {})) {
    const updated = updateArcOptions(sub, absSource, absTarget, updater, dot + name);
    newSubnets[name] = updated;
    if (updated !== sub) subnetsChanged = true;
  }

  if (!arcsChanged && !subnetsChanged) return schema;

  return {
    ...schema,
    ...(arcsChanged ? { arcs: newArcs } : {}),
    ...(subnetsChanged ? { subnets: newSubnets } : {}),
  };
}
