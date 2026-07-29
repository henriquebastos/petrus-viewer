/**
 * Open-file HTTP endpoint — extracted from the Vite plugin for testability.
 *
 * - GET  /__petrus/open-file → returns pending file content (consumed once)
 * - POST /__petrus/open-file → sets a new pending file by path
 */

import fs from "node:fs";
import { slugifyUrl, cacheRelativePath, cacheFile } from "./urlCache.mjs";

/**
 * Attach the open-file endpoint to an HTTP server.
 * @param {import('http').Server} httpServer
 * @param {string|null} initialFile — absolute path to serve on first GET
 * @param {string|null} sourceUrl — original remote URL (for ref resolution base path)
 */
export function attachOpenFileEndpoint(httpServer, initialFile = null, sourceUrl = null) {
  let pendingFile = initialFile;
  let pendingSourceUrl = sourceUrl;

  const listeners = httpServer.listeners("request").slice();

  httpServer.removeAllListeners("request");
  httpServer.on("request", (req, res) => {
    if (req.url === "/__petrus/open-file") {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");

      if (req.method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }

      if (req.method === "GET") {
        if (!pendingFile) {
          res.statusCode = 204;
          res.end();
          return;
        }
        try {
          const content = fs.readFileSync(pendingFile, "utf-8");
          const filePath = pendingFile;
          const srcUrl = pendingSourceUrl;
          pendingFile = null; // consume once
          pendingSourceUrl = null;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ path: filePath, content, sourceUrl: srcUrl }));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: err.message }));
        }
        return;
      }

      if (req.method === "POST") {
        let body = "";
        req.on("data", (chunk) => { body += chunk.toString(); });
        req.on("end", () => {
          try {
            const { path: filePath } = JSON.parse(body);
            if (!filePath || !fs.existsSync(filePath)) {
              res.statusCode = 400;
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ error: "File not found" }));
              return;
            }
            pendingFile = filePath;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ ok: true, path: filePath }));
          } catch {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Invalid request body" }));
          }
        });
        return;
      }

      res.statusCode = 405;
      res.end();
      return;
    }

    // ── Resolve-ref endpoint (unified ref resolution) ───────────
    if (req.url === "/__petrus/resolve-ref" && req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.statusCode = 204;
      res.end();
      return;
    }

    if (req.url === "/__petrus/resolve-ref" && req.method === "POST") {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      let body = "";
      req.on("data", (chunk) => { body += chunk.toString(); });
      req.on("end", () => {
        try {
          const { ref, basePath } = JSON.parse(body);
          if (!ref || !basePath) {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Missing ref or basePath" }));
            return;
          }
          const normalizedRef = ref.endsWith(".json") ? ref : `${ref}.json`;
          const resolvedUrl = new URL(normalizedRef, basePath).toString();

          // Route based on protocol
          const parsed = new URL(resolvedUrl);
          if (parsed.protocol === "file:") {
            const filePath = decodeURIComponent(parsed.pathname);
            if (!fs.existsSync(filePath)) {
              res.statusCode = 400;
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ error: `File not found: ${filePath}` }));
              return;
            }
            const content = fs.readFileSync(filePath, "utf-8");
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ content, resolvedPath: `file://${filePath}` }));
          } else if (parsed.protocol === "https:" || parsed.protocol === "http:") {
            fetch(resolvedUrl)
              .then(async (fetchResp) => {
                if (!fetchResp.ok) {
                  res.statusCode = 400;
                  res.setHeader("Content-Type", "application/json");
                  res.end(JSON.stringify({ error: `HTTP ${fetchResp.status}: ${resolvedUrl}` }));
                  return;
                }
                const content = await fetchResp.text();
                // Cache the fetched file locally
                let cachedPath = undefined;
                const slug = slugifyUrl(resolvedUrl);
                if (slug) {
                  try {
                    const relPath = cacheRelativePath(resolvedUrl);
                    cachedPath = cacheFile(slug, relPath, content);
                  } catch {
                    // Cache write failed — continue without caching
                  }
                }
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ content, resolvedPath: resolvedUrl, cachedPath }));
              })
              .catch((err) => {
                res.statusCode = 400;
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ error: `Fetch failed: ${err.message}` }));
              });
          } else {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: `Unsupported protocol: ${parsed.protocol}` }));
          }
        } catch (err) {
          res.statusCode = 400;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: err.message }));
        }
      });
      return;
    }

    // Pass through to other handlers
    for (const listener of listeners) {
      listener.call(httpServer, req, res);
    }
  });
}
