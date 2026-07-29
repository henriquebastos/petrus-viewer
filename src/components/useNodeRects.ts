import { useContext } from "react";
import type { NodeRect } from "../utils/edgeRouting";
import { NodeRectsContext } from "./node-rects-shared";

export function useNodeRects(): NodeRect[] {
  return useContext(NodeRectsContext);
}
