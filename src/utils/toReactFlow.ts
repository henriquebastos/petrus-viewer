import { MarkerType, type Node, type Edge } from "@xyflow/react";
import type { ArcKind, NetSchema, NodeId, PlaceDef, TransitionDef, ViewState } from "../types";
import { getNamespace, getLocalName, getParentNamespace, groupNodeId, computeGroupBounds, type GroupRect } from "./namespace";
import { getSubnetAt, walkSchema } from "./netpath";
import { collectRefSubnets, type RefSubnetInfo } from "./fileIO";
import { getLiveTemplateName } from "./liveSchemaMetadata";
import { REF_NET_WIDTH, estimateRefNetHeight, type RefNetPort, type TransitionRow, type ArcPlace } from "../components/refNetSizing";
import { perf } from "./perf";

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// Direction vectors for each handle, pointing outward from node center.
const HANDLE_DIRS: Record<string, [number, number]> = {
  "right":        [ 1,  0],
  "right-top":    [ 1, -0.5],
  "right-bottom": [ 1,  0.5],
  "top-right":    [ 0.5, -1],
  "top":          [ 0, -1],
  "top-left":     [-0.5, -1],
  "left-top":     [-1, -0.5],
  "left":         [-1,  0],
  "left-bottom":  [-1,  0.5],
  "bottom-left":  [-0.5,  1],
  "bottom":       [ 0,  1],
  "bottom-right": [ 0.5,  1],
};

const HANDLE_NAMES = Object.keys(HANDLE_DIRS);

// Handle positions as fractions of node width/height [fracX, fracY]
const HANDLE_POS: Record<string, [number, number]> = {
  "top":          [0.50, 0],
  "top-left":     [0.15, 0],
  "top-right":    [0.85, 0],
  "right":        [1,    0.50],
  "right-top":    [1,    0.15],
  "right-bottom": [1,    0.85],
  "bottom":       [0.50, 1],
  "bottom-left":  [0.15, 1],
  "bottom-right": [0.85, 1],
  "left":         [0,    0.50],
  "left-top":     [0,    0.15],
  "left-bottom":  [0,    0.85],
};

// Obstacle sizing constants (must match edgeRouting.ts)
const PLACE_SIZE = 50;
const TRANSITION_W = 20;
const TRANSITION_H = 50;
const OBS_PADDING = 18;
const OBS_LABEL_H = 20;
const OBS_GUARD_H = 18;
const OBS_MIN_LABEL_W = 60;

interface ObsRect { id: string; x: number; y: number; w: number; h: number }

/** Build obstacle rects from layout positions (mirrors edgeRouting.nodesToRects + toObstacle). */
function buildObstacleRects(
  layout: Record<string, [number, number]>,
  placeSet: Set<string>,
  transitionSet: Set<string>,
): ObsRect[] {
  const rects: ObsRect[] = [];
  for (const [id, pos] of Object.entries(layout)) {
    const isTr = transitionSet.has(id);
    if (!isTr && !placeSet.has(id)) continue;
    const shapeW = isTr ? TRANSITION_W : PLACE_SIZE;
    const shapeH = isTr ? TRANSITION_H : PLACE_SIZE;
    const extraTop = isTr ? OBS_GUARD_H : 0;
    const w = Math.max(shapeW, OBS_MIN_LABEL_W);
    const h = shapeH + extraTop + OBS_LABEL_H;
    const cx = pos[0] + shapeW / 2;
    const cy = pos[1] + shapeH / 2 + (OBS_LABEL_H - extraTop) / 2;
    rects.push({
      id,
      x: cx - w / 2 - OBS_PADDING,
      y: cy - h / 2 - OBS_PADDING,
      w: w + OBS_PADDING * 2,
      h: h + OBS_PADDING * 2,
    });
  }
  return rects;
}

/** Find handles on `nodeId` whose absolute position falls inside another node's obstacle rect. */
function blockedHandles(
  nodePos: [number, number],
  nodeId: string,
  otherNodeId: string,
  isTransition: boolean,
  obstacles: ObsRect[],
): Set<string> {
  const blocked = new Set<string>();
  const nw = isTransition ? TRANSITION_W : PLACE_SIZE;
  const nh = isTransition ? TRANSITION_H : PLACE_SIZE;
  for (const name of HANDLE_NAMES) {
    const [fx, fy] = HANDLE_POS[name];
    const hx = nodePos[0] + fx * nw;
    const hy = nodePos[1] + fy * nh;
    for (const obs of obstacles) {
      if (obs.id === nodeId || obs.id === otherNodeId) continue;
      if (hx >= obs.x && hx <= obs.x + obs.w && hy >= obs.y && hy <= obs.y + obs.h) {
        blocked.add(name);
        break;
      }
    }
  }
  return blocked;
}

function dot(a: [number, number], b: [number, number]): number {
  return a[0] * b[0] + a[1] * b[1];
}

function normalize(v: [number, number]): [number, number] {
  const len = Math.sqrt(v[0] * v[0] + v[1] * v[1]);
  if (len === 0) return [1, 0];
  return [v[0] / len, v[1] / len];
}

/**
 * Pick the best available handle for a node given a desired direction.
 * Prefers handles whose outward direction aligns most with `dir`.
 * Skips blocked handles (unless ALL are blocked, then picks best anyway).
 */
function pickHandle(
  dir: [number, number],
  used: Map<string, number>,
  blocked?: Set<string>,
): string {
  const ndir = normalize(dir);
  const candidates = blocked && blocked.size < HANDLE_NAMES.length
    ? HANDLE_NAMES.filter((name) => !blocked.has(name))
    : HANDLE_NAMES;
  const scored = candidates.map((name) => ({
    id: name,
    count: used.get(name) ?? 0,
    score: dot(normalize(HANDLE_DIRS[name]), ndir),
  }));
  // Sort by fewest uses first, then by best directional alignment
  scored.sort((a, b) => a.count - b.count || b.score - a.score);
  return scored[0].id;
}

function arcStyle(kind: ArcKind): { stroke: string; strokeDasharray?: string } {
  if (kind === "inhibitor") return { stroke: cssVar("--inhibitor"), strokeDasharray: "5 5" };
  if (kind === "read") return { stroke: cssVar("--read-arc"), strokeDasharray: "5 5" };
  return { stroke: cssVar("--text") };
}

function edgeMarker(kind: ArcKind) {
  const color = kind === "inhibitor" ? cssVar("--inhibitor") : kind === "read" ? cssVar("--read-arc") : cssVar("--text");
  return { type: MarkerType.Arrow, width: 12, height: 12, color };
}

interface ScopedStructure {
  walked: ReturnType<typeof walkSchema>;
  allPlaces: Record<string, PlaceDef>;
  allTransitions: Record<string, TransitionDef>;
  arcs: ReturnType<typeof walkSchema>["arcs"];
  refSubnets: Record<string, RefSubnetInfo>;
  refPrefixes: string[];
  places: Record<string, PlaceDef>;
  transitions: Record<string, TransitionDef>;
  placeIds: string[];
  incoming: Set<string>;
  outgoing: Set<string>;
  resourcePlaceSet: Set<string>;
  allNamespaces: string[];
  namespaceDirect: Map<string, string[]>;
  namespaceAll: Map<string, string[]>;
  sortedNamespaceDesc: string[];
  sortedNamespaceAsc: string[];
  transitionsWithInput: Set<string>;
}

const scopedStructureCache = new WeakMap<NetSchema, Map<string, ScopedStructure>>();

function getScopedStructure(schema: NetSchema, scopePath: string): ScopedStructure {
  let byScope = scopedStructureCache.get(schema);
  if (!byScope) {
    byScope = new Map();
    scopedStructureCache.set(schema, byScope);
  }
  const cached = byScope.get(scopePath);
  if (cached) return cached;

  const scopedSchema = scopePath ? getSubnetAt(schema, scopePath) : schema;

  const endWalk = perf.start("toReactFlow.walkSchema");
  const walked = walkSchema(scopedSchema, scopePath || undefined);
  const { places: allPlaces, transitions: allTransitions, arcs } = walked;
  endWalk();

  const endRefSubnets = perf.start("toReactFlow.collectRefSubnets");
  const refSubnets = collectRefSubnets(scopedSchema, scopePath);
  const refPrefixes = Object.keys(refSubnets);
  endRefSubnets();

  function owningRefSubnet(nodeId: string): string | null {
    for (const prefix of refPrefixes) {
      if (nodeId === prefix || nodeId.startsWith(prefix + ".")) return prefix;
    }
    return null;
  }

  const places: Record<string, PlaceDef> = {};
  const transitions: Record<string, TransitionDef> = {};
  for (const [id, def] of Object.entries(allPlaces)) {
    if (!owningRefSubnet(id)) places[id] = def;
  }
  for (const [id, def] of Object.entries(allTransitions)) {
    if (!owningRefSubnet(id)) transitions[id] = def;
  }

  const placeIds = Object.keys(places);
  const incoming = new Set<string>();
  const outgoing = new Set<string>();
  for (const arc of arcs) {
    incoming.add(arc.target);
    outgoing.add(arc.source);
  }
  const sourcePlaces = placeIds.filter(
    (id) => !incoming.has(id) && outgoing.has(id),
  );
  const resourcePlaceSet = new Set(
    sourcePlaces.length > 1 ? sourcePlaces.slice(1) : [],
  );

  const allNodeIds = [...Object.keys(places), ...Object.keys(transitions), ...refPrefixes];
  const allNamespacesSet = new Set<string>();
  const namespaceDirect = new Map<string, string[]>();
  const namespaceAll = new Map<string, string[]>();

  for (const id of allNodeIds) {
    const ns = getNamespace(id);
    if (!ns) continue;
    if (!namespaceDirect.has(ns)) namespaceDirect.set(ns, []);
    namespaceDirect.get(ns)!.push(id);
    const parts = ns.split(".");
    for (let i = 1; i <= parts.length; i++) {
      const ancestorNs = parts.slice(0, i).join(".");
      allNamespacesSet.add(ancestorNs);
      if (!namespaceAll.has(ancestorNs)) namespaceAll.set(ancestorNs, []);
      namespaceAll.get(ancestorNs)!.push(id);
    }
  }

  const allNamespaces = [...allNamespacesSet];
  const sortedNamespaceDesc = [...allNamespaces].sort(
    (a, b) => b.split(".").length - a.split(".").length,
  );
  const sortedNamespaceAsc = [...allNamespaces]
    .sort((a, b) => a.split(".").length - b.split(".").length);

  const transitionsWithInput = new Set<string>();
  for (const arc of arcs) {
    if (arc.target in transitions && arc.source in places) {
      transitionsWithInput.add(arc.target);
    }
  }

  const structure: ScopedStructure = {
    walked,
    allPlaces,
    allTransitions,
    arcs,
    refSubnets,
    refPrefixes,
    places,
    transitions,
    placeIds,
    incoming,
    outgoing,
    resourcePlaceSet,
    allNamespaces,
    namespaceDirect,
    namespaceAll,
    sortedNamespaceDesc,
    sortedNamespaceAsc,
    transitionsWithInput,
  };
  byScope.set(scopePath, structure);
  return structure;
}

export function toReactFlow(
  schema: NetSchema,
  viewState: ViewState,
  marking?: Record<string, number>,
  selectedArc?: { source: string; target: string } | null,
  selectedNodeIds?: string[],
  enabledTransitions?: Set<string>,
  terminalPlace?: string | null,
  isTerminal?: boolean,
  scopePath = "",
  refViewStates: Record<string, ViewState> = {},
  expandedRefNodes: Set<string> = new Set(),
): { nodes: Node[]; edges: Edge[] } {
  const endToReactFlow = perf.start("toReactFlow");
  const selectedSet = new Set(selectedNodeIds);

  const scopedSchema = scopePath ? getSubnetAt(schema, scopePath) : schema;
  const structure = getScopedStructure(schema, scopePath);
  const {
    walked,
    allPlaces,
    allTransitions,
    arcs,
    refSubnets,
    places,
    transitions,
    placeIds,
    incoming,
    outgoing,
    resourcePlaceSet,
    allNamespaces,
    namespaceDirect,
    namespaceAll,
    sortedNamespaceDesc,
    sortedNamespaceAsc,
    transitionsWithInput,
  } = structure;

  // Layout lookup: when scoped into a ref, use the ref's own viewState
  const scopedViewState = scopePath && refViewStates[scopePath]
    ? refViewStates[scopePath]
    : viewState;
  function getLayout(id: string): [number, number] | undefined {
    if (scopePath && refViewStates[scopePath]) {
      const relId = id.startsWith(scopePath + ".") ? id.slice(scopePath.length + 1) : id;
      return scopedViewState.layout[relId as NodeId];
    }
    return viewState.layout[id as NodeId];
  }

  function owningRefSubnet(nodeId: string): string | null {
    for (const prefix of Object.keys(refSubnets)) {
      if (nodeId === prefix || nodeId.startsWith(prefix + ".")) return prefix;
    }
    return null;
  }

  const nodes: Node[] = [];
  const edges: Edge[] = [];

  const tokens: Record<string, number> = {};
  for (const id of Object.keys(allPlaces)) {
    tokens[id] = marking?.[id] ?? 0;
  }

  function classifyPlace(id: string): string | undefined {
    const local = getLocalName(id);
    if (local.startsWith("sig_")) return "sig";
    if (resourcePlaceSet.has(id)) return "resource";
    if ((places[id]?.initial ?? 0) > 0 && incoming.has(id)) return "start";
    if (!outgoing.has(id)) return "terminal";
    return undefined;
  }

  // ── Hierarchical namespace grouping ─────────────────────────────
  const groupBounds = new Map<string, GroupRect>();

  for (const ns of sortedNamespaceDesc) {
    // Positions of direct member nodes (separate ref-net nodes which are larger)
    const members = namespaceDirect.get(ns) ?? [];
    const regularPositions: [number, number][] = [];
    const memberRefRects: GroupRect[] = [];

    for (const id of members) {
      const pos = getLayout(id);
      if (!pos) continue;
      const refInfo = refSubnets[id];
      if (refInfo) {
        const isExpanded = expandedRefNodes.has(id);
        const activeIn = isExpanded ? refInfo.inputs : refInfo.directInputs;
        const activeOut = isExpanded ? refInfo.outputs : refInfo.directOutputs;
        memberRefRects.push({
          x: pos[0], y: pos[1],
          width: REF_NET_WIDTH,
          height: estimateRefNetHeight(activeIn.length, activeOut.length, 0, 0),
        });
      } else {
        regularPositions.push(pos);
      }
    }

    // Child group rects (already computed since we go deepest-first)
    const childRects: GroupRect[] = [...memberRefRects];
    for (const childNs of allNamespaces) {
      if (getParentNamespace(childNs) === ns && groupBounds.has(childNs)) {
        childRects.push(groupBounds.get(childNs)!);
      }
    }

    if (regularPositions.length > 0 || childRects.length > 0) {
      groupBounds.set(ns, computeGroupBounds(regularPositions, childRects));
    }
  }

  // Emit group nodes shallowest-first (React Flow requires parents before children)
  for (const ns of sortedNamespaceAsc.filter((candidate) => groupBounds.has(candidate))) {
    const bounds = groupBounds.get(ns)!;
    const parentNs = getParentNamespace(ns);
    const parentBounds = parentNs ? groupBounds.get(parentNs) : undefined;

    nodes.push({
      id: groupNodeId(ns),
      type: "namespace-group",
      position: parentBounds
        ? { x: bounds.x - parentBounds.x, y: bounds.y - parentBounds.y }
        : { x: bounds.x, y: bounds.y },
      ...(parentBounds ? { parentId: groupNodeId(parentNs!) } : {}),
      selectable: false,
      data: { label: getLocalName(ns), members: namespaceAll.get(ns) ?? [] },
      style: {
        width: bounds.width,
        height: bounds.height,
        backgroundColor: "var(--bg-elevated)",
        border: "1px dashed var(--border-light)",
        borderRadius: 8,
        opacity: 0.6,
        padding: 0,
      },
    });
  }

  // ── Place nodes ─────────────────────────────────────────────────
  for (const id of placeIds) {
    const pos = getLayout(id) ?? [0, 0];
    const ns = getNamespace(id);
    const bounds = ns ? groupBounds.get(ns) : undefined;

    nodes.push({
      id,
      type: "place",
      position: bounds
        ? { x: pos[0] - bounds.x, y: pos[1] - bounds.y }
        : { x: pos[0], y: pos[1] },
      ...(bounds ? { parentId: groupNodeId(ns!) } : {}),
      selected: selectedSet.has(id),
      data: {
        label: getLocalName(id),
        tokens: tokens[id] ?? 0,
        placeType: classifyPlace(id),
        terminalActive: isTerminal && terminalPlace === id,
        placeInterface: places[id]?.interface,
      },
    });
  }

  // ── Transition nodes ────────────────────────────────────────────
  for (const id of Object.keys(transitions)) {
    const pos = getLayout(id) ?? [0, 0];
    const ns = getNamespace(id);
    const bounds = ns ? groupBounds.get(ns) : undefined;
    const tDef = transitions[id];

    nodes.push({
      id,
      type: "transition",
      position: bounds
        ? { x: pos[0] - bounds.x, y: pos[1] - bounds.y }
        : { x: pos[0], y: pos[1] },
      ...(bounds ? { parentId: groupNodeId(ns!) } : {}),
      selected: selectedSet.has(id),
      data: { label: getLocalName(id), enabled: enabledTransitions ? enabledTransitions.has(id) : true, guard: tDef.guard, handler: tDef.handler, timer: tDef.metadata?.timer === true, isSource: !transitionsWithInput.has(id) },
    });
  }

  // ── Ref-net box nodes ─────────────────────────────────────────────
  const enabledSet = enabledTransitions ?? new Set<string>();

  for (const [refPath, info] of Object.entries(refSubnets)) {
    const pos = getLayout(refPath) ?? [0, 0];
    const isExpanded = expandedRefNodes.has(refPath);
    const hasDeepPorts =
      info.inputs.length !== info.directInputs.length ||
      info.outputs.length !== info.directOutputs.length;

    // Select ports based on expanded state
    const activePorts = isExpanded
      ? { inputs: info.inputs, outputs: info.outputs }
      : { inputs: info.directInputs, outputs: info.directOutputs };

    const inputPorts: RefNetPort[] = activePorts.inputs.map((p) => ({
      ...p,
      tokens: tokens[p.absPath] ?? 0,
    }));
    const outputPorts: RefNetPort[] = activePorts.outputs.map((p) => ({
      ...p,
      tokens: tokens[p.absPath] ?? 0,
    }));

    const refTransitions = buildRefTransitions(refPath, walked, enabledSet, tokens);
    const interfaceAbsPaths = new Set([
      ...info.inputs.map((p) => p.absPath),
      ...info.outputs.map((p) => p.absPath),
    ]);
    const intMarking = buildInternalMarking(refPath, tokens, interfaceAbsPaths);
    const markingCount = Object.keys(intMarking).length;

    const refHeight = estimateRefNetHeight(
      inputPorts.length, outputPorts.length, refTransitions.length, markingCount,
    );

    const refLocalName = scopePath && refPath.startsWith(scopePath + ".")
      ? refPath.slice(scopePath.length + 1)
      : refPath;
    const refSchema = scopedSchema.subnets?.[refLocalName];

    const refNs = getNamespace(refPath);
    const refBounds = refNs ? groupBounds.get(refNs) : undefined;

    nodes.push({
      id: refPath,
      type: "ref-net",
      position: refBounds
        ? { x: pos[0] - refBounds.x, y: pos[1] - refBounds.y }
        : { x: pos[0], y: pos[1] },
      ...(refBounds ? { parentId: groupNodeId(refNs!) } : {}),
      selected: selectedSet.has(refPath),
      data: {
        label: getLocalName(refPath),
        ref: refSchema ? (refSchema.ref ?? getLiveTemplateName(refSchema) ?? "") : "",
        inputs: inputPorts,
        outputs: outputPorts,
        transitions: refTransitions,
        internalMarking: markingCount > 0 ? intMarking : undefined,
        hasDeepPorts,
        expanded: isExpanded,
      },
      style: { width: REF_NET_WIDTH, height: refHeight },
    });
  }

  const endHandles = perf.start("toReactFlow.handlePicking+arcs");
  // Track handle usage counts per node to spread arcs across handles
  const usedHandles = new Map<string, Map<string, number>>();

  // Pre-compute obstacle rects for handle-blocking checks
  const placeSet = new Set(Object.keys(places));
  const transitionSet = new Set(Object.keys(transitions));
  const resolvedLayout: Record<string, [number, number]> = {};
  for (const id of [...placeSet, ...transitionSet]) {
    const p = getLayout(id);
    if (p) resolvedLayout[id] = p;
  }
  const obsRects = buildObstacleRects(resolvedLayout, placeSet, transitionSet);

  // Add ref-net nodes as obstacle rects
  for (const [refPath, info] of Object.entries(refSubnets)) {
    const pos = getLayout(refPath);
    if (!pos) continue;
    const refNode = nodes.find((n) => n.id === refPath);
    const activeIn = expandedRefNodes.has(refPath) ? info.inputs : info.directInputs;
    const activeOut = expandedRefNodes.has(refPath) ? info.outputs : info.directOutputs;
    const h = refNode?.style?.height as number | undefined
      ?? estimateRefNetHeight(activeIn.length, activeOut.length, 0);
    obsRects.push({
      id: refPath,
      x: pos[0] - OBS_PADDING,
      y: pos[1] - OBS_PADDING,
      w: REF_NET_WIDTH + OBS_PADDING * 2,
      h: h + OBS_PADDING * 2,
    });
  }

  // Helper to find ref-net handle name for an interface place (only matches active/visible ports)
  // `role` indicates the handle type: "input" → target handle, "output" → source handle
  function refHandle(refPath: string, placeAbsPath: string, info: RefSubnetInfo): { nodeId: string; handle: string; role: "input" | "output" } | null {
    const relPath = placeAbsPath.slice(refPath.length + 1);
    const isExpanded = expandedRefNodes.has(refPath);
    const activeInputs = isExpanded ? info.inputs : info.directInputs;
    const activeOutputs = isExpanded ? info.outputs : info.directOutputs;
    for (const p of activeInputs) {
      if (p.name === relPath) return { nodeId: refPath, handle: `in-${relPath}`, role: "input" };
    }
    for (const p of activeOutputs) {
      if (p.name === relPath) return { nodeId: refPath, handle: `out-${relPath}`, role: "output" };
    }
    return null;
  }

  for (let i = 0; i < arcs.length; i++) {
    const arc = arcs[i];
    let source: string = arc.source;
    let target: string = arc.target;
    const weight = arc.weight ?? 1;
    const kind: ArcKind = arc.kind ?? "normal";

    // Rewrite source/target for ref subnets.
    // Input ports are target handles, output ports are source handles.
    // If the arc direction conflicts (e.g. input port as arc source),
    // swap the edge endpoints so React Flow wires to the correct handle type.
    let sourceHandle: string | undefined;
    let targetHandle: string | undefined;
    let srcIsRef = false;
    let tgtIsRef = false;
    let needsSwap = false;

    const srcRef = owningRefSubnet(source);
    if (srcRef && refSubnets[srcRef]) {
      const h = refHandle(srcRef, source, refSubnets[srcRef]);
      if (h) {
        source = h.nodeId; sourceHandle = h.handle; srcIsRef = true;
        // Input port as arc source → it's a target handle, needs swap
        if (h.role === "input") needsSwap = true;
      }
      else continue; // arc to non-interface place — skip
    }

    const tgtRef = owningRefSubnet(target);
    if (tgtRef && refSubnets[tgtRef]) {
      const h = refHandle(tgtRef, target, refSubnets[tgtRef]);
      if (h) {
        target = h.nodeId; targetHandle = h.handle; tgtIsRef = true;
        // Output port as arc target → it's a source handle, needs swap
        if (h.role === "output") needsSwap = true;
      }
      else continue; // arc to non-interface place — skip
    }

    // Swap edge endpoints so handles match their React Flow type
    if (needsSwap) {
      [source, target] = [target, source];
      [sourceHandle, targetHandle] = [targetHandle, sourceHandle];
      [srcIsRef, tgtIsRef] = [tgtIsRef, srcIsRef];
    }

    // Skip arcs entirely within the same ref subnet
    if (srcRef && tgtRef && srcRef === tgtRef) continue;

    const readEnabled = kind === "read" && (tokens[arc.source] ?? 0) >= weight;
    const inhibitorActive = kind === "inhibitor" && (tokens[arc.source] ?? 0) >= weight;
    const isInputArc = arc.source in allPlaces && arc.target in allTransitions;
    const isOutputArc = arc.source in allTransitions && arc.target in allPlaces;
    const satisfied = isInputArc
      ? (tokens[arc.source] ?? 0) >= weight
      : isOutputArc
        ? (enabledTransitions?.has(arc.source) ?? true)
        : true;

    const label = weight > 1 ? `${weight}` : undefined;

    // Compute handles dynamically for non-ref endpoints.
    // When waypoints exist, point the handle toward the first/last waypoint
    // instead of toward the other node's center — this keeps the attachment
    // point aligned with the actual path direction.
    const srcPos = getLayout(source) ?? [0, 0];
    const tgtPos = getLayout(target) ?? [0, 0];
    const wpKey = `${arc.source}->${arc.target}`;
    const wps = viewState.arcWaypoints?.[wpKey];
    const srcTarget = wps && wps.length > 0 ? wps[0] : tgtPos;
    const tgtOrigin = wps && wps.length > 0 ? wps[wps.length - 1] : srcPos;
    const srcDx = srcTarget[0] - srcPos[0];
    const srcDy = srcTarget[1] - srcPos[1];
    const tgtDx = tgtOrigin[0] - tgtPos[0];
    const tgtDy = tgtOrigin[1] - tgtPos[1];

    if (!srcIsRef) {
      if (!usedHandles.has(source)) usedHandles.set(source, new Map());
      const srcUsed = usedHandles.get(source)!;
      const srcBlocked = blockedHandles(srcPos, source, target, transitionSet.has(source), obsRects);
      sourceHandle = pickHandle([srcDx, srcDy], srcUsed, srcBlocked);
      srcUsed.set(sourceHandle, (srcUsed.get(sourceHandle) ?? 0) + 1);
    }

    if (!tgtIsRef) {
      if (!usedHandles.has(target)) usedHandles.set(target, new Map());
      const tgtUsed = usedHandles.get(target)!;
      const tgtBlocked = blockedHandles(tgtPos, target, source, transitionSet.has(target), obsRects);
      targetHandle = pickHandle([tgtDx, tgtDy], tgtUsed, tgtBlocked);
      tgtUsed.set(targetHandle, (tgtUsed.get(targetHandle) ?? 0) + 1);
    }

    const style = arcStyle(kind);
    const isSelected = selectedArc?.source === arc.source && selectedArc?.target === arc.target;

    edges.push({
      id: `e-${i}-${arc.source}-${arc.target}`,
      source,
      target,
      sourceHandle,
      targetHandle,
      label,
      selected: isSelected,
      reconnectable: isSelected,
      style: {
        stroke: style.stroke,
        strokeWidth: 2,
        ...(style.strokeDasharray ? { strokeDasharray: style.strokeDasharray } : {}),
        ...(isSelected ? { filter: `drop-shadow(0 0 3px ${style.stroke})` } : {}),
      },
      labelStyle: { fill: style.stroke, fontSize: 11, fontWeight: 600 },
      markerEnd: edgeMarker(kind),
      data: { kind, weight, source: arc.source, target: arc.target, readEnabled, inhibitorActive, satisfied, waypoints: wps },
    });
  }

  endHandles();

  // ── Annotation (text note) nodes ────────────────────────────────
  const annotations = scopedViewState.annotations ?? {};
  for (const [id, def] of Object.entries(annotations)) {
    const pos = scopedViewState.layout[id as NodeId] ?? [0, 0];
    nodes.push({
      id,
      type: "text-note",
      position: { x: pos[0], y: pos[1] },
      selected: selectedSet.has(id),
      data: { text: def.text },
      ...(def.width !== undefined ? { width: def.width } : {}),
    });
  }

  endToReactFlow();
  return { nodes, edges };
}

function buildRefTransitions(
  refPath: string,
  walked: ReturnType<typeof walkSchema>,
  enabledSet: Set<string>,
  tokens: Record<string, number>,
): TransitionRow[] {
  const prefix = refPath + ".";
  const rows: TransitionRow[] = [];

  for (const [tId, tDef] of Object.entries(walked.transitions)) {
    if (!tId.startsWith(prefix)) continue;
    if (!enabledSet.has(tId)) continue;

    const inputs: ArcPlace[] = [];
    const outputs: ArcPlace[] = [];

    for (const arc of walked.arcs) {
      if (arc.target === tId && arc.source in walked.places) {
        inputs.push({
          name: arc.source.startsWith(prefix) ? arc.source.slice(prefix.length) : arc.source,
          tokens: tokens[arc.source] ?? 0,
          kind: arc.kind ?? "normal",
        });
      }
      if (arc.source === tId && arc.target in walked.places) {
        outputs.push({
          name: arc.target.startsWith(prefix) ? arc.target.slice(prefix.length) : arc.target,
          tokens: tokens[arc.target] ?? 0,
          kind: arc.kind ?? "normal",
        });
      }
    }

    rows.push({
      name: tId.slice(prefix.length),
      guard: tDef.guard ?? undefined,
      handler: tDef.handler ?? undefined,
      inputs,
      outputs,
    });
  }

  return rows;
}

function buildInternalMarking(
  refPath: string,
  tokens: Record<string, number>,
  interfaceAbsPaths: Set<string>,
): Record<string, number> {
  const prefix = refPath + ".";
  const result: Record<string, number> = {};
  for (const [placeId, count] of Object.entries(tokens)) {
    if (count > 0 && placeId.startsWith(prefix) && !interfaceAbsPaths.has(placeId)) {
      result[placeId.slice(prefix.length)] = count;
    }
  }
  return result;
}
