/**
 * Module-level drag state flag.
 *
 * Set by App.tsx onNodeDragStart / onNodeDragStop.
 * Read by RoutedEdge to skip expensive re-routing for unconnected edges.
 *
 * Using a module-level variable instead of store/context avoids
 * triggering React re-renders just for the drag flag change.
 */
let _isDragging = false;

export function setDragging(v: boolean): void {
  _isDragging = v;
}

export function isDragging(): boolean {
  return _isDragging;
}
