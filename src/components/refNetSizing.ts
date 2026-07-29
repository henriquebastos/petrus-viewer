export interface ArcPlace {
  name: string;
  tokens: number;
  kind?: "normal" | "read" | "inhibitor";
}

export interface TransitionRow {
  name: string;
  guard?: string;
  handler?: string;
  inputs: ArcPlace[];
  outputs: ArcPlace[];
}

export interface RefNetPort {
  name: string;
  absPath: string;
  tokens: number;
}

export interface RefNetNodeData {
  label: string;
  ref: string;
  inputs: RefNetPort[];
  outputs: RefNetPort[];
  transitions: TransitionRow[];
  internalMarking?: Record<string, number>;
  /** Whether this ref has nested subnet interface places beyond its direct ones */
  hasDeepPorts: boolean;
  /** Whether the deep (all recursive) ports are currently shown */
  expanded: boolean;
  [key: string]: unknown;
}

export const REF_NET_WIDTH = 500;
export const HANDLE_GAP = 30;

const HEADER_H = 38;
const GRID_ROW_H = 36;
const DEAD_BASE_H = 50;
const DEAD_ROW_H = 28;
const PADDING_BOTTOM = 10;
// CSS chrome: padding (8+8) + border (2+2) — must match .rn-node styles
const CSS_CHROME = 20;

export function estimateRefNetHeight(
  inputCount: number,
  outputCount: number,
  transitionCount: number,
  internalMarkingCount?: number,
): number {
  const maxPorts = Math.max(inputCount, outputCount);
  const portHeight = (maxPorts + 1) * HANDLE_GAP;
  if (transitionCount > 0) {
    const gridHeight = HEADER_H + transitionCount * GRID_ROW_H + PADDING_BOTTOM;
    return Math.max(gridHeight, portHeight) + CSS_CHROME;
  }
  const markingRows = internalMarkingCount ?? 0;
  const deadHeight = HEADER_H + DEAD_BASE_H + markingRows * DEAD_ROW_H + PADDING_BOTTOM;
  return Math.max(deadHeight, portHeight) + CSS_CHROME;
}
