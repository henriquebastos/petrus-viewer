/** Extract the full parent namespace from a dot-delimited node ID. Returns null if no dot. */
export function getNamespace(id: string): string | null {
  const dotIndex = id.lastIndexOf(".");
  return dotIndex > 0 ? id.substring(0, dotIndex) : null;
}

/** Return the leaf name (last segment after the last dot). */
export function getLocalName(id: string): string {
  const dotIndex = id.lastIndexOf(".");
  return dotIndex > 0 ? id.substring(dotIndex + 1) : id;
}

/** Return the parent namespace of a namespace, or null if top-level. */
export function getParentNamespace(ns: string): string | null {
  const dotIndex = ns.lastIndexOf(".");
  return dotIndex > 0 ? ns.substring(0, dotIndex) : null;
}

/** Synthetic group node ID for a namespace. */
export function groupNodeId(namespace: string): string {
  return `__group__${namespace}`;
}

export interface GroupRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Compute a bounding box for a set of absolute positions, with padding.
 */
export function computeGroupBounds(
  positions: [number, number][],
  childRects: GroupRect[] = [],
  padding = 40,
  nodeWidth = 50,
  nodeHeight = 50,
): GroupRect {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

  for (const [x, y] of positions) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + nodeWidth);
    maxY = Math.max(maxY, y + nodeHeight);
  }

  for (const r of childRects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }

  return {
    x: minX - padding,
    y: minY - padding,
    width: maxX - minX + padding * 2,
    height: maxY - minY + padding * 2,
  };
}
