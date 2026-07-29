import dagre from "@dagrejs/dagre";
import type { NetSchema, PlaceDef, TransitionDef } from "../types";
import { walkSchema } from "./netpath";
import { getLocalName, getNamespace } from "./namespace";
import { collectRefSubnets } from "./fileIO";
import { REF_NET_WIDTH, estimateRefNetHeight } from "../components/refNetSizing";

const PLACE_WIDTH = 50;
const PLACE_HEIGHT = 50;
const TRANSITION_WIDTH = 20;
const TRANSITION_HEIGHT = 50;
const GROUP_PADDING = 40;

/** Classify a place by its role in the net flow. */
function classifyPlace(
  id: string,
  incomingSet: Set<string>,
  outgoingSet: Set<string>,
  places: Record<string, { initial?: number }>,
  startPlaceId: string | null,
): "start" | "terminal" | "signal" | "resource" | "normal" {
  const local = getLocalName(id);
  if (local.startsWith("sig_")) return "signal";
  if (id === startPlaceId) return "start";
  if (!incomingSet.has(id) && outgoingSet.has(id)) return "resource";
  if ((places[id]?.initial ?? 0) > 0 && !incomingSet.has(id)) return "start";
  if (!outgoingSet.has(id)) return "terminal";
  return "normal";
}

/** Compute adaptive dagre spacing based on graph density. */
function computeSpacing(nodeCount: number): { nodesep: number; ranksep: number } {
  if (nodeCount <= 4) return { nodesep: 60, ranksep: 100 };
  if (nodeCount <= 12) return { nodesep: 80, ranksep: 120 };
  if (nodeCount <= 30) return { nodesep: 70, ranksep: 110 };
  return { nodesep: 60, ranksep: 100 };
}

export function autoLayout(schema: NetSchema): Record<string, [number, number]> {
  const walked = walkSchema(schema);
  const { places: allPlaces, transitions: allTransitions, arcs: allArcs } = walked;

  // Identify ref-net subnets — treated as single box nodes
  const refSubnets = collectRefSubnets(schema);
  const refPrefixes = Object.keys(refSubnets);

  function owningRefSubnet(nodeId: string): string | null {
    for (const prefix of refPrefixes) {
      if (nodeId === prefix || nodeId.startsWith(prefix + ".")) return prefix;
    }
    return null;
  }

  // Filter out internal ref-net nodes
  const places: Record<string, PlaceDef> = {};
  const transitions: Record<string, TransitionDef> = {};
  for (const [id, def] of Object.entries(allPlaces)) {
    if (!owningRefSubnet(id)) places[id] = def;
  }
  for (const [id, def] of Object.entries(allTransitions)) {
    if (!owningRefSubnet(id)) transitions[id] = def;
  }

  // Rewrite arcs: replace ref-net endpoints with box node IDs.
  // Count multiplicity per edge pair so dagre sees true graph density.
  const edgeMultiplicity = new Map<string, number>();
  const arcs: { source: string; target: string }[] = [];

  for (const arc of allArcs) {
    const srcRef = owningRefSubnet(arc.source);
    const tgtRef = owningRefSubnet(arc.target);
    if (srcRef && tgtRef && srcRef === tgtRef) continue;

    const source = srcRef ?? arc.source;
    const target = tgtRef ?? arc.target;
    const edgeKey = `${source}->${target}`;
    const count = edgeMultiplicity.get(edgeKey) ?? 0;
    edgeMultiplicity.set(edgeKey, count + 1);

    if (count === 0) {
      arcs.push({ source, target });
    }
  }

  const placeIds = Object.keys(places);
  const transitionIds = Object.keys(transitions);
  const graphNodeIds = [...placeIds, ...transitionIds, ...refPrefixes];

  if (graphNodeIds.length === 0) return {};

  // Build incoming/outgoing sets for classification
  const incomingSet = new Set<string>();
  const outgoingSet = new Set<string>();
  for (const arc of arcs) {
    incomingSet.add(arc.target);
    outgoingSet.add(arc.source);
  }

  const targets = new Map<string, string[]>();
  for (const arc of arcs) {
    const list = targets.get(arc.source);
    if (list) list.push(arc.target);
    else targets.set(arc.source, [arc.target]);
  }

  // Identify the single start place (first source place with initial tokens or first source)
  const sourcePlaces = placeIds.filter(
    (id) => !incomingSet.has(id) && outgoingSet.has(id),
  );
  const startPlaceId = sourcePlaces.length > 0 ? sourcePlaces[0] : null;

  // Classify all places
  const placeRoles = new Map<string, ReturnType<typeof classifyPlace>>();
  const resourcePlaces = new Set<string>();
  const signalPlaces = new Set<string>();

  for (const id of placeIds) {
    const role = classifyPlace(id, incomingSet, outgoingSet, places, startPlaceId);
    placeRoles.set(id, role);
    if (role === "resource") resourcePlaces.add(id);
    if (role === "signal") signalPlaces.add(id);
  }

  // Collect namespaces for compound graph clustering
  const allNamespaces = new Set<string>();
  for (const id of [...placeIds, ...transitionIds]) {
    if (resourcePlaces.has(id) || signalPlaces.has(id)) continue;
    const ns = getNamespace(id);
    if (!ns) continue;
    const parts = ns.split(".");
    for (let i = 1; i <= parts.length; i++) {
      allNamespaces.add(parts.slice(0, i).join("."));
    }
  }

  // Count nodes that will participate in dagre (for adaptive spacing)
  const dagreNodeCount = graphNodeIds.length - resourcePlaces.size - signalPlaces.size;
  const { nodesep, ranksep } = computeSpacing(dagreNodeCount);

  const g = new dagre.graphlib.Graph({ compound: true }).setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: "LR", nodesep, ranksep });

  // Add namespace group nodes for compound clustering
  for (const ns of allNamespaces) {
    g.setNode(`__group__${ns}`, {
      clusterLabelPos: "top",
    });
    const dot = ns.lastIndexOf(".");
    if (dot > 0) {
      const parentNs = ns.substring(0, dot);
      g.setParent(`__group__${ns}`, `__group__${parentNs}`);
    }
  }

  const placeSet = new Set(placeIds);
  const transitionSet = new Set(transitionIds);

  // Add regular places and transitions (skip resources and signals — positioned manually)
  for (const id of [...placeIds, ...transitionIds]) {
    if (resourcePlaces.has(id) || signalPlaces.has(id)) continue;
    const isPlace = placeSet.has(id);
    g.setNode(id, {
      width: isPlace ? PLACE_WIDTH : TRANSITION_WIDTH,
      height: isPlace ? PLACE_HEIGHT : TRANSITION_HEIGHT,
      paddingLeft: GROUP_PADDING,
      paddingRight: GROUP_PADDING,
      paddingTop: GROUP_PADDING,
      paddingBottom: GROUP_PADDING,
    });

    const ns = getNamespace(id);
    if (ns) {
      g.setParent(id, `__group__${ns}`);
    }
  }

  // Add ref-net box nodes with actual dimensions
  for (const refPath of refPrefixes) {
    const info = refSubnets[refPath];
    const refHeight = estimateRefNetHeight(info.inputs.length, info.outputs.length, 0);
    g.setNode(refPath, {
      width: REF_NET_WIDTH,
      height: refHeight,
    });
  }

  // Add edges with weight hints from multiplicity
  for (const arc of arcs) {
    if (resourcePlaces.has(arc.source) || resourcePlaces.has(arc.target)) continue;
    if (signalPlaces.has(arc.source) || signalPlaces.has(arc.target)) continue;
    const edgeKey = `${arc.source}->${arc.target}`;
    const weight = edgeMultiplicity.get(edgeKey) ?? 1;
    g.setEdge(arc.source, arc.target, { weight });
  }

  dagre.layout(g);

  const result: Record<string, [number, number]> = {};

  // Extract positions for regular nodes
  for (const id of [...placeIds, ...transitionIds]) {
    if (resourcePlaces.has(id) || signalPlaces.has(id)) continue;
    const node = g.node(id);
    const isPlace = placeSet.has(id);
    const isTransition = transitionSet.has(id);
    const w = isPlace ? PLACE_WIDTH : TRANSITION_WIDTH;
    const h = isPlace ? PLACE_HEIGHT : TRANSITION_HEIGHT;
    const rawX = node.x - w / 2;
    result[id] = [isTransition ? Math.round((rawX + 5 ) / 10) * 10 - 5 : rawX, node.y - h / 2];
  }

  // Extract positions for ref-net box nodes
  for (const refPath of refPrefixes) {
    const node = g.node(refPath);
    const info = refSubnets[refPath];
    const refHeight = estimateRefNetHeight(info.inputs.length, info.outputs.length, 0);
    result[refPath] = [node.x - REF_NET_WIDTH / 2, node.y - refHeight / 2];
  }

  // Compute bounding box of the main flow for positioning satellites
  let flowMinX = Infinity, flowMinY = Infinity, flowMaxX = -Infinity, flowMaxY = -Infinity;
  for (const [x, y] of Object.values(result)) {
    flowMinX = Math.min(flowMinX, x);
    flowMinY = Math.min(flowMinY, y);
    flowMaxX = Math.max(flowMaxX, x + PLACE_WIDTH);
    flowMaxY = Math.max(flowMaxY, y + PLACE_HEIGHT);
  }

  const MARGIN = 30;

  function overlapsAny(x: number, y: number, w: number, h: number): boolean {
    for (const pos of Object.values(result)) {
      const ox = pos[0], oy = pos[1];
      if (
        x < ox + PLACE_WIDTH + MARGIN &&
        x + w + MARGIN > ox &&
        y < oy + PLACE_HEIGHT + MARGIN &&
        y + h + MARGIN > oy
      ) return true;
    }
    return false;
  }

  // Position signal places above the main flow, spread horizontally
  const signalIds = [...signalPlaces];
  if (signalIds.length > 0) {
    const signalY = flowMinY - PLACE_HEIGHT - MARGIN * 2;
    const startX = flowMinX;
    const spacing = PLACE_WIDTH + MARGIN;

    for (let i = 0; i < signalIds.length; i++) {
      const x = startX + i * spacing;
      result[signalIds[i]] = [x, signalY];
    }
  }

  // Position resource places using 4-quadrant search around their targets
  for (const id of resourcePlaces) {
    const tgts = targets.get(id) ?? [];
    const targetPositions = tgts
      .map((t) => result[t])
      .filter((p): p is [number, number] => p !== undefined);

    if (targetPositions.length === 0) {
      result[id] = [flowMinX, flowMinY - PLACE_HEIGHT - MARGIN * 2];
      continue;
    }

    // Centroid of all targets
    const cx = targetPositions.reduce((s, p) => s + p[0], 0) / targetPositions.length;
    const cy = targetPositions.reduce((s, p) => s + p[1], 0) / targetPositions.length;

    // Try candidates in spiral: above, left-above, right-above, below, left-below, right-below
    const offsets: [number, number][] = [
      [0, -(PLACE_HEIGHT + MARGIN * 2)],        // above center
      [-(PLACE_WIDTH + MARGIN), -(PLACE_HEIGHT + MARGIN * 2)],  // above-left
      [PLACE_WIDTH + MARGIN, -(PLACE_HEIGHT + MARGIN * 2)],     // above-right
      [-(PLACE_WIDTH + MARGIN * 2), 0],          // left
      [0, PLACE_HEIGHT + MARGIN * 2],            // below center
      [-(PLACE_WIDTH + MARGIN), PLACE_HEIGHT + MARGIN * 2],     // below-left
      [PLACE_WIDTH + MARGIN, PLACE_HEIGHT + MARGIN * 2],        // below-right
    ];

    let placed = false;
    for (const [ox, oy] of offsets) {
      const candidate: [number, number] = [cx + ox, cy + oy];
      if (!overlapsAny(candidate[0], candidate[1], PLACE_WIDTH, PLACE_HEIGHT)) {
        result[id] = candidate;
        placed = true;
        break;
      }
    }

    if (!placed) {
      // Fallback: stack above the flow bounds
      let y = flowMinY - PLACE_HEIGHT - MARGIN * 2;
      let attempts = 0;
      while (overlapsAny(cx, y, PLACE_WIDTH, PLACE_HEIGHT) && attempts < 20) {
        y -= PLACE_HEIGHT + MARGIN;
        attempts++;
      }
      result[id] = [cx, y];
    }
  }

  return result;
}
