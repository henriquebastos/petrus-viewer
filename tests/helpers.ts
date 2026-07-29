import type { NodeId } from "../src/types";

/** Cast a string literal to NodeId — convenience for test fixtures. */
export const id = (s: string) => s as NodeId;
