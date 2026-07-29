import test from "node:test";
import assert from "node:assert/strict";
import { resolveRefPath } from "../src/utils/refResolver";

test("resolveRefPath: ./ relative ref against file:// base", () => {
  const result = resolveRefPath("./B.json", "file:///path/to/A.json");
  assert.equal(result, "file:///path/to/B.json");
});

test("resolveRefPath: ../ relative ref against file:// base", () => {
  const result = resolveRefPath("../C.json", "file:///path/to/A.json");
  assert.equal(result, "file:///path/C.json");
});

test("resolveRefPath: bare relative ref (subdir/B.json) against file:// base", () => {
  const result = resolveRefPath("subdir/B.json", "file:///path/to/A.json");
  assert.equal(result, "file:///path/to/subdir/B.json");
});

test("resolveRefPath: absolute path ref against file:// base", () => {
  const result = resolveRefPath("/other/B.json", "file:///path/to/A.json");
  assert.equal(result, "file:///other/B.json");
});

test("resolveRefPath: relative ref against https:// base", () => {
  const result = resolveRefPath(
    "./subdir/B.json",
    "https://raw.githubusercontent.com/org/repo/abc123/path/to/A.json",
  );
  assert.equal(
    result,
    "https://raw.githubusercontent.com/org/repo/abc123/path/to/subdir/B.json",
  );
});

test("resolveRefPath: bare relative ref against https:// base", () => {
  const result = resolveRefPath(
    "B.json",
    "https://raw.githubusercontent.com/org/repo/abc123/path/to/A.json",
  );
  assert.equal(
    result,
    "https://raw.githubusercontent.com/org/repo/abc123/path/to/B.json",
  );
});

test("resolveRefPath: appends .json if missing", () => {
  const result = resolveRefPath("B", "file:///path/to/A.json");
  assert.equal(result, "file:///path/to/B.json");
});

test("resolveRefPath: does not double-append .json", () => {
  const result = resolveRefPath("B.json", "file:///path/to/A.json");
  assert.equal(result, "file:///path/to/B.json");
});
