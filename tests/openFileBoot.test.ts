import test from "node:test";
import assert from "node:assert/strict";
import { parseNetFile } from "../src/utils/fileIO";

/**
 * Tests that the open-file boot flow correctly parses server responses.
 * The actual fetch + loadFile wiring is in App.tsx (browser-only).
 */

test("parseNetFile handles content from open-file endpoint response", () => {
  // Simulate what the server returns: the raw file content as a string
  const content = JSON.stringify({
    fileVersion: "2",
    net: "boot-net",
    arcs: [{ source: "p1", target: "t1" }],
    places: { p1: { initial: 1 } },
    transitions: { t1: {} },
    viewState: { layout: { p1: [0, 0], t1: [100, 0] } },
  });

  const file = parseNetFile(content);
  assert.equal(file.netSchema.name, "boot-net");
  assert.equal(file.fileVersion, "2");
  assert.ok(file.viewState);
});
