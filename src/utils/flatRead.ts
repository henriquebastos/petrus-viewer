import type {
  ArcDef,
  FlatNetFile,
  NetSchema,
  NodeId,
  ViewState,
} from "../types";

// ── Convert flat format back to nested NetSchema ────────────────

export function flatToNested(flatNet: FlatNetFile): NetSchema {
  const netName = flatNet.net;

  // Build the root schema
  const root: NetSchema = {
    name: netName,
    places: {},
    transitions: {},
    arcs: [],
    subnets: {},
  };

  // Collect all subnet paths (inferred from dot-paths in places/transitions)
  const subnetPaths = new Set<string>();

  function inferSubnets(path: string): void {
    const parts = path.split(".");
    for (let i = 1; i < parts.length; i++) {
      subnetPaths.add(parts.slice(0, i).join("."));
    }
  }

  for (const key of Object.keys(flatNet.places ?? {})) inferSubnets(key);
  for (const key of Object.keys(flatNet.transitions ?? {})) inferSubnets(key);

  // Ensure all subnets exist in the tree
  for (const subnetPath of [...subnetPaths].sort()) {
    ensureSubnet(root, subnetPath);
  }

  // Place refs
  for (const [path, refEntry] of Object.entries(flatNet.refs ?? {})) {
    const parts = path.split(".");
    const localName = parts[parts.length - 1];
    const parentPath = parts.slice(0, -1).join(".");
    const parent = parentPath ? getSubnet(root, parentPath) : root;
    parent.subnets[localName] = { ref: refEntry.ref } as NetSchema;
  }

  // Place places into their owning subnet
  for (const [path, def] of Object.entries(flatNet.places ?? {})) {
    const { ownerPath, localName } = findOwner(path, subnetPaths);
    const owner = ownerPath ? getSubnet(root, ownerPath) : root;
    owner.places[localName as NodeId] = def;
  }

  // Place transitions into their owning subnet
  for (const [path, def] of Object.entries(flatNet.transitions ?? {})) {
    const { ownerPath, localName } = findOwner(path, subnetPaths);
    const owner = ownerPath ? getSubnet(root, ownerPath) : root;
    owner.transitions[localName as NodeId] = def;
  }

  // Place arcs into their owning subnet (based on LCA of source and target)
  for (const flatArc of (flatNet.arcs ?? [])) {
    const relSource = flatArc.source;
    const relTarget = flatArc.target;

    const ownerPath = findArcOwner(relSource, relTarget, subnetPaths);
    const owner = ownerPath ? getSubnet(root, ownerPath) : root;

    // Make source and target relative to the owner
    const ownerPrefix = ownerPath ? ownerPath + "." : "";
    const localSource = relSource.startsWith(ownerPrefix)
      ? relSource.slice(ownerPrefix.length)
      : relSource;
    const localTarget = relTarget.startsWith(ownerPrefix)
      ? relTarget.slice(ownerPrefix.length)
      : relTarget;

    const arc: ArcDef = {
      source: localSource as NodeId,
      target: localTarget as NodeId,
    };
    if (flatArc.kind) arc.kind = flatArc.kind;
    if (flatArc.weight != null) arc.weight = flatArc.weight;
    if (flatArc.metadata) arc.metadata = flatArc.metadata;
    owner.arcs.push(arc);
  }

  return root;
}

// ── Pass-through viewState (no prefix in V2 format) ─────────────

export function unprefixViewState(vs: ViewState): ViewState {
  return vs;
}

// ── Helpers ─────────────────────────────────────────────────────

function ensureSubnet(root: NetSchema, dotPath: string): void {
  const parts = dotPath.split(".");
  let current = root;
  for (const part of parts) {
    if (!(part in current.subnets)) {
      current.subnets[part] = {
        name: part,
        places: {},
        transitions: {},
        arcs: [],
        subnets: {},
      };
    }
    current = current.subnets[part];
  }
}

function getSubnet(root: NetSchema, dotPath: string): NetSchema {
  const parts = dotPath.split(".");
  let current = root;
  for (const part of parts) {
    current = current.subnets[part];
  }
  return current;
}

/** Find the owning subnet for a place/transition. The owner is the deepest subnet that is a prefix of the path. */
function findOwner(
  path: string,
  subnetPaths: Set<string>,
): { ownerPath: string; localName: string } {
  const parts = path.split(".");
  // Try longest prefix first
  for (let i = parts.length - 1; i >= 1; i--) {
    const candidate = parts.slice(0, i).join(".");
    if (subnetPaths.has(candidate)) {
      return { ownerPath: candidate, localName: parts.slice(i).join(".") };
    }
  }
  return { ownerPath: "", localName: path };
}

/** Find the owning subnet for an arc (the LCA of source and target paths). */
function findArcOwner(
  relSource: string,
  relTarget: string,
  subnetPaths: Set<string>,
): string {
  const srcParts = relSource.split(".");
  const tgtParts = relTarget.split(".");
  const common: string[] = [];
  for (let i = 0; i < Math.min(srcParts.length - 1, tgtParts.length - 1); i++) {
    if (srcParts[i] === tgtParts[i]) common.push(srcParts[i]);
    else break;
  }
  // Walk back to find a valid subnet boundary
  while (common.length > 0) {
    const candidate = common.join(".");
    if (subnetPaths.has(candidate)) return candidate;
    common.pop();
  }
  return "";
}
