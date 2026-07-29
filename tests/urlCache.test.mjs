/**
 * Tests for URL slug generation and local caching behavior.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { slugifyUrl, getCacheDir, cacheRelativePath, cacheFile } from "../server/urlCache.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("slugifyUrl: converts raw.githubusercontent.com URL to slug", () => {
  const slug = slugifyUrl(
    "https://raw.githubusercontent.com/org/repo/abc123/path/to/file.json",
  );
  assert.equal(slug, "org-repo-abc123");
});

test("slugifyUrl: handles branch names with slashes", () => {
  const slug = slugifyUrl(
    "https://raw.githubusercontent.com/org/repo/feature/branch/path/to/file.json",
  );
  // Should use org-repo-feature as the slug (first path segment after repo as ref)
  assert.equal(slug, "org-repo-feature");
});

test("slugifyUrl: handles non-GitHub HTTPS URLs", () => {
  const slug = slugifyUrl("https://example.com/some/path/file.json");
  assert.equal(slug, "example.com-some-path");
});

test("slugifyUrl: returns null for file:// URLs", () => {
  const slug = slugifyUrl("file:///path/to/file.json");
  assert.equal(slug, null);
});

test("getCacheDir: returns path under ~/Documents/Petrus/", () => {
  const dir = getCacheDir("org-repo-abc123");
  assert.ok(dir.endsWith("/Documents/Petrus/org-repo-abc123"));
  assert.ok(dir.startsWith("/"));
});

test("getCacheDir: returns path relative to file within slug dir", () => {
  const dir = getCacheDir("org-repo-abc123");
  assert.ok(dir.includes("Documents/Petrus/org-repo-abc123"));
});

test("cacheRelativePath: extracts path after org/repo/ref for GitHub", () => {
  const rel = cacheRelativePath(
    "https://raw.githubusercontent.com/org/repo/abc123/path/to/file.json",
  );
  assert.equal(rel, "path/to/file.json");
});

test("cacheRelativePath: uses full path for non-GitHub", () => {
  const rel = cacheRelativePath("https://example.com/some/path/file.json");
  assert.equal(rel, "some/path/file.json");
});

test("cacheFile: writes content to disk and returns path", () => {
  const tmpSlug = `test-cache-${Date.now()}`;
  const tmpDir = path.join(os.tmpdir(), "Documents", "Petrus", tmpSlug);
  try {
    // Override getCacheDir by using cacheFile directly with a known slug
    // We test cacheFile by writing to a temp location
    const content = '{"net": "cached"}';
    // cacheFile uses getCacheDir internally which points to ~/Documents/Petrus/
    // For testing, we just verify the function works end-to-end
    const cachedPath = cacheFile(tmpSlug, "sub/file.json", content);
    assert.ok(fs.existsSync(cachedPath));
    assert.equal(fs.readFileSync(cachedPath, "utf-8"), content);
  } finally {
    // Clean up - cacheFile writes to ~/Documents/Petrus/<slug>/
    const cacheDir = getCacheDir(tmpSlug);
    if (fs.existsSync(cacheDir)) {
      fs.rmSync(cacheDir, { recursive: true });
    }
  }
});
