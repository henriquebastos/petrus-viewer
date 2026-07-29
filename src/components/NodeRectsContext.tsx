/**
 * Shared context that computes nodesToRects() once per render cycle,
 * instead of redundantly in every RoutedEdge instance.
 *
 * Place <NodeRectsProvider> inside <ReactFlow> so useNodes() works.
 */
import { useMemo } from "react";
import { useNodes } from "@xyflow/react";
import { nodesToRects, type NodeRect } from "../utils/edgeRouting";
import { NodeRectsContext } from "./node-rects-shared";

const NODE_RECTS_CACHE_LIMIT = 12;
const nodeRectsCache = new Map<string, NodeRect[]>();

function fingerprintNodes(rfNodes: ReturnType<typeof useNodes>): string {
  let fp = "";
  for (const n of rfNodes) {
    if (n.type === "namespace-group" || n.type === "text-note") continue;
    fp += n.id;
    fp += ":";
    fp += n.position.x;
    fp += ",";
    fp += n.position.y;
    fp += ",";
    fp += n.measured?.width ?? 0;
    fp += ",";
    fp += n.measured?.height ?? 0;
    if (n.type === "ref-net") {
      const s = n.style as { width?: unknown; height?: unknown } | undefined;
      fp += ",";
      fp += typeof s?.width === "number" ? s.width : 0;
      fp += ",";
      fp += typeof s?.height === "number" ? s.height : 0;
    }
    fp += ",";
    fp += n.parentId ?? "";
    fp += ";";
  }
  return fp;
}

function getCachedNodeRects(fp: string, rfNodes: ReturnType<typeof useNodes>): NodeRect[] {
  const cached = nodeRectsCache.get(fp);
  if (cached) {
    nodeRectsCache.delete(fp);
    nodeRectsCache.set(fp, cached);
    return cached;
  }

  const rects = nodesToRects(rfNodes);
  nodeRectsCache.set(fp, rects);
  if (nodeRectsCache.size > NODE_RECTS_CACHE_LIMIT) {
    const oldestKey = nodeRectsCache.keys().next().value;
    if (oldestKey) nodeRectsCache.delete(oldestKey);
  }
  return rects;
}

/**
 * Compute nodeRects once and provide to all edges.
 */
export function NodeRectsProvider({ children }: { children: React.ReactNode }) {
  const rfNodes = useNodes();
  const fingerprint = useMemo(() => fingerprintNodes(rfNodes), [rfNodes]);
  const nodeRects = useMemo(() => getCachedNodeRects(fingerprint, rfNodes), [fingerprint, rfNodes]);

  return (
    <NodeRectsContext.Provider value={nodeRects}>
      {children}
    </NodeRectsContext.Provider>
  );
}
