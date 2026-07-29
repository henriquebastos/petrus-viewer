/**
 * Ref path resolution utilities.
 *
 * Provides a single, correct way to resolve ref paths against a base URL,
 * supporting file://, https://, and all relative path styles (./,  ../, bare).
 */

/**
 * Normalize a GitHub URL to its raw content equivalent.
 * Converts https://github.com/org/repo/blob/REF/path URLs to
 * https://raw.githubusercontent.com/org/repo/REF/path.
 * Non-GitHub and already-raw URLs are returned unchanged.
 */
export function normalizeGitHubUrl(url: string): string {
  const match = url.match(
    /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/,
  );
  if (!match) return url;
  const [, owner, repo, rest] = match;
  return `https://raw.githubusercontent.com/${owner}/${repo}/${rest}`;
}

/** Resolve a ref path against a base URL. Appends .json if not present. */
export function resolveRefPath(ref: string, basePath: string): string {
  const normalizedRef = ref.endsWith(".json") ? ref : `${ref}.json`;
  return new URL(normalizedRef, basePath).toString();
}

/** A fetch-like function signature for dependency injection in tests. */
export type FetchFn = (url: string | URL | Request, init?: RequestInit) => Promise<Response>;

/**
 * Create a unified RefLoader that tries the server endpoint first,
 * then falls back to a direct fetch. The fetchFn parameter allows
 * test injection; defaults to global fetch.
 */
export function createUnifiedRefLoader(
  fetchFn: FetchFn = globalThis.fetch.bind(globalThis),
): (ref: string, basePath: string) => Promise<{ text: string; resolvedPath: string }> {
  return async (ref: string, basePath: string) => {
    // Try server endpoint first
    try {
      const resp = await fetchFn("/__petrus/resolve-ref", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ref, basePath }),
      });
      if (resp.ok) {
        const data = await resp.json() as { content: string; resolvedPath: string };
        return { text: data.content, resolvedPath: data.resolvedPath };
      }
    } catch {
      // Server not available — fall through to direct fetch
    }

    // Fallback: resolve URL and fetch directly (works for https:// only)
    const resolvedUrl = resolveRefPath(ref, basePath);
    try {
      const resp = await fetchFn(resolvedUrl);
      if (resp.ok) {
        const text = await resp.text();
        return { text, resolvedPath: resolvedUrl };
      }
    } catch {
      // Both paths failed
    }

    throw new Error(`Failed to fetch ref "${ref}" from basePath "${basePath}"`);
  };
}
