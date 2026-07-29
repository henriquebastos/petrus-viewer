import test from "node:test";
import assert from "node:assert/strict";
import { normalizeGitHubUrl } from "../src/utils/refResolver";

test("normalizeGitHubUrl: converts github.com blob URL to raw URL", () => {
  const result = normalizeGitHubUrl(
    "https://github.com/org/repo/blob/abc123/path/to/file.json",
  );
  assert.equal(
    result,
    "https://raw.githubusercontent.com/org/repo/abc123/path/to/file.json",
  );
});

test("normalizeGitHubUrl: converts github.com blob URL with branch name", () => {
  const result = normalizeGitHubUrl(
    "https://github.com/org/repo/blob/main/path/to/file.json",
  );
  assert.equal(
    result,
    "https://raw.githubusercontent.com/org/repo/main/path/to/file.json",
  );
});

test("normalizeGitHubUrl: converts github.com blob URL with deep path", () => {
  const result = normalizeGitHubUrl(
    "https://github.com/myorg/myrepo/blob/feature-branch/some/deep/path/nets/net.json",
  );
  assert.equal(
    result,
    "https://raw.githubusercontent.com/myorg/myrepo/feature-branch/some/deep/path/nets/net.json",
  );
});

test("normalizeGitHubUrl: passes through raw.githubusercontent.com URLs unchanged", () => {
  const url = "https://raw.githubusercontent.com/org/repo/abc123/path/to/file.json";
  assert.equal(normalizeGitHubUrl(url), url);
});

test("normalizeGitHubUrl: passes through non-GitHub URLs unchanged", () => {
  const url = "https://example.com/some/file.json";
  assert.equal(normalizeGitHubUrl(url), url);
});

test("normalizeGitHubUrl: passes through file:// URLs unchanged", () => {
  const url = "file:///path/to/file.json";
  assert.equal(normalizeGitHubUrl(url), url);
});

test("normalizeGitHubUrl: handles github.com URL without blob (tree URL)", () => {
  // tree URLs are for directories, not files — pass through
  const url = "https://github.com/org/repo/tree/main/path";
  assert.equal(normalizeGitHubUrl(url), url);
});

test("normalizeGitHubUrl: handles github.com blob URL with full SHA", () => {
  const result = normalizeGitHubUrl(
    "https://github.com/org/repo/blob/a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2/file.json",
  );
  assert.equal(
    result,
    "https://raw.githubusercontent.com/org/repo/a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2/file.json",
  );
});
