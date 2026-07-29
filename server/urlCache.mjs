/**
 * URL caching utilities for Petrus.
 *
 * When files are fetched from HTTP URLs (e.g. GitHub), they are cached
 * locally under ~/Documents/Petrus/<slug>/ for offline access and editing.
 */

import path from "node:path";
import os from "node:os";
import fs from "node:fs";

/**
 * Normalize a GitHub URL to its raw content equivalent.
 * Converts https://github.com/org/repo/blob/REF/path URLs to
 * https://raw.githubusercontent.com/org/repo/REF/path.
 * Non-GitHub and already-raw URLs are returned unchanged.
 */
export function normalizeGitHubUrl(url) {
  const match = url.match(
    /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/,
  );
  if (!match) return url;
  const [, owner, repo, rest] = match;
  return `https://raw.githubusercontent.com/${owner}/${repo}/${rest}`;
}

/**
 * Generate a directory slug from a URL.
 * For raw.githubusercontent.com: org-repo-ref
 * For other HTTPS URLs: host-path-segments (excluding filename)
 * Returns null for file:// URLs (no caching needed).
 */
export function slugifyUrl(url) {
  const parsed = new URL(url);

  if (parsed.protocol === "file:") return null;

  if (parsed.hostname === "raw.githubusercontent.com") {
    // Path: /org/repo/ref/path/to/file.json
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length >= 3) {
      const [org, repo, ref] = segments;
      return `${org}-${repo}-${ref}`;
    }
  }

  // Generic HTTPS: host + path segments (excluding filename)
  const segments = parsed.pathname.split("/").filter(Boolean);
  const dirSegments = segments.slice(0, -1); // remove filename
  return [parsed.hostname, ...dirSegments].join("-");
}

/**
 * Get the local cache directory for a given slug.
 * Returns ~/Documents/Petrus/<slug>
 */
export function getCacheDir(slug) {
  return path.join(os.homedir(), "Documents", "Petrus", slug);
}

/**
 * Compute the relative file path from a URL for caching.
 * For raw.githubusercontent.com: strips org/repo/ref prefix.
 * For others: uses the full pathname.
 */
export function cacheRelativePath(url) {
  const parsed = new URL(url);

  if (parsed.hostname === "raw.githubusercontent.com") {
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length > 3) {
      return segments.slice(3).join("/");
    }
    return segments[segments.length - 1] || "file.json";
  }

  // For other URLs, use the full path
  return parsed.pathname.split("/").filter(Boolean).join("/");
}

/**
 * Cache a fetched file locally. Creates directories as needed.
 * Returns the absolute path of the cached file.
 */
export function cacheFile(slug, relativePath, content) {
  const dir = getCacheDir(slug);
  const filePath = path.join(dir, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf-8");
  return filePath;
}
