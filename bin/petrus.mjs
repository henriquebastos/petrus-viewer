#!/usr/bin/env node

/**
 * Petrus CLI — start the dev server with an optional file to open.
 *
 * Usage:
 *   petrus                          # start with no file
 *   petrus path/to/net.json         # start and open that file
 *   petrus --no-open path/to/net.json  # start without opening browser
 */

import { spawn } from "child_process";
import { resolve, dirname } from "path";
import { existsSync } from "fs";
import { fileURLToPath } from "url";
import { normalizeGitHubUrl } from "../server/urlCache.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(__dirname, "..");

/** Check if a string looks like a URL */
function isUrl(str) {
  return str.startsWith("https://") || str.startsWith("http://");
}

// Parse args
const args = process.argv.slice(2);
let noBrowser = false;
let filePath = null;
let sourceUrl = null;

for (const arg of args) {
  if (arg === "--no-open") {
    noBrowser = true;
  } else if (arg === "--help" || arg === "-h") {
    console.log(`Usage: petrus [options] [file | url]

Options:
  --no-open    Don't open the browser automatically
  -h, --help   Show this help

Examples:
  petrus                              Start with default/last-opened file
  petrus examples/sample-net.json     Open a specific net file
  petrus https://github.com/org/repo/blob/main/path/to/net.json   Open from GitHub
`);
    process.exit(0);
  } else if (!arg.startsWith("-")) {
    if (isUrl(arg)) {
      sourceUrl = arg;
    } else {
      filePath = resolve(arg);
    }
  }
}

if (filePath && !existsSync(filePath)) {
  console.error(`Error: file not found: ${filePath}`);
  process.exit(1);
}

// If a URL was provided, fetch and cache it locally
if (sourceUrl) {
  const { slugifyUrl, cacheRelativePath, cacheFile } = await import("../server/urlCache.mjs");
  const rawUrl = normalizeGitHubUrl(sourceUrl);
  try {
    const resp = await fetch(rawUrl);
    if (!resp.ok) {
      console.error(`Error: Failed to fetch ${rawUrl} (HTTP ${resp.status})`);
      process.exit(1);
    }
    const content = await resp.text();
    const slug = slugifyUrl(rawUrl);
    if (slug) {
      const relPath = cacheRelativePath(rawUrl);
      filePath = cacheFile(slug, relPath, content);
      console.log(`Cached to: ${filePath}`);
    } else {
      console.error(`Error: Failed to determine cache slug for ${rawUrl}`);
      process.exit(1);
    }
  } catch (err) {
    console.error(`Error: Failed to fetch URL: ${err.message}`);
    process.exit(1);
  }
}

// Build env
const env = { ...process.env };
if (filePath) {
  env.PETRUS_OPEN_FILE = filePath;
}
if (sourceUrl) {
  // Pass the original (raw) URL so the client resolves refs against the remote source
  env.PETRUS_SOURCE_URL = normalizeGitHubUrl(sourceUrl);
}

// Start vite
const viteArgs = ["exec", "vite"];
if (!noBrowser) {
  viteArgs.push("--open");
}

const child = spawn("pnpm", viteArgs, {
  cwd: projectRoot,
  env,
  stdio: "inherit",
  shell: true,
});

child.on("exit", (code) => process.exit(code ?? 0));

// Forward signals
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => child.kill(sig));
}
