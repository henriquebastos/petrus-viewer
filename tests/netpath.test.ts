import test from "node:test";
import assert from "node:assert/strict";
import {
  findArcNet,
  findLCA,
  parseNodeId,
  removeArcsReferencing,
  renameInAllArcs,
  updateArcOptions,
  walkSchema,
} from "../src/utils/netpath";
import type { NetSchema } from "../src/types";
import { id } from "./helpers";

function makeSchema(): NetSchema {
  return {
    name: "root",
    places: { p1: {}, p2: {} },
    transitions: { t1: {} },
    arcs: [{ source: "p1", target: "t1" }],
    subnets: {
      child: {
        name: "child",
        places: { p3: {} },
        transitions: { t2: {} },
        arcs: [{ source: "p3", target: "t2", weight: 2 }],
        subnets: {},
      },
    },
  } as unknown as NetSchema;
}

test("walkSchema returns absolute ids for nested nets", () => {
  const walked = walkSchema(makeSchema());
  assert.ok("child.p3" in walked.places);
  assert.ok("child.t2" in walked.transitions);
  assert.ok(walked.arcs.some((a) => a.source === "child.p3" && a.target === "child.t2"));
});

test("parseNodeId and findLCA handle hierarchical ids", () => {
  const schema = makeSchema();
  assert.deepEqual(parseNodeId("child.p3", schema), { subnetPath: "child", localName: id("p3") });
  assert.deepEqual(parseNodeId("new.branch.node", schema, { autoCreate: true }), { subnetPath: "new.branch", localName: id("node") });
  assert.equal(findLCA("a.b.c", "a.b.d"), "a.b");
  assert.equal(findLCA("", "a.b"), "");
});

test("arc helpers update and remove arcs across hierarchy", () => {
  const schema = makeSchema();
  const renamed = renameInAllArcs(schema, "child.p3", "child.p4", "");
  const renamedWalked = walkSchema(renamed);
  assert.ok(renamedWalked.arcs.some((a) => a.source === "child.p4" && a.target === "child.t2"));

  const updated = updateArcOptions(renamed, "child.p4", "child.t2", (arc) => ({ ...arc, kind: "read" }), "");
  const updatedWalked = walkSchema(updated);
  const arc = updatedWalked.arcs.find((a) => a.source === "child.p4" && a.target === "child.t2");
  assert.equal(arc?.kind, "read");

  const removed = removeArcsReferencing(updated, "child.p4", "");
  const removedWalked = walkSchema(removed);
  assert.ok(!removedWalked.arcs.some((a) => a.source === "child.p4" || a.target === "child.p4"));

  assert.equal(findArcNet(schema, "p1", "t1", ""), "");
  assert.equal(findArcNet(schema, "child.p3", "child.t2", ""), "child");
});
