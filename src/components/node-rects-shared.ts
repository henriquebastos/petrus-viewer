import { createContext } from "react";
import type { NodeRect } from "../utils/edgeRouting";

export const NodeRectsContext = createContext<NodeRect[]>([]);
