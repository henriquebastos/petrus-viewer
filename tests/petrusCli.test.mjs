/**
 * Tests for the petrus CLI entry point.
 *
 * We can't easily test that it spawns vite correctly (that would be an
 * integration test), but we can test the argument parsing and validation.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const CLI_PATH = path.resolve("bin/petrus.mjs");

function runCli(args, timeout = 3000) {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    const proc = spawn(process.execPath, [CLI_PATH, ...args], {
      stdio: ["ignore", "pipe", "pipe"],
      timeout,
    });
    proc.stdout.on("data", (d) => { stdout += d.toString(); });
    proc.stderr.on("data", (d) => { stderr += d.toString(); });
    proc.on("close", (code) => resolve({ code, stdout, stderr }));
    proc.on("error", () => resolve({ code: 1, stdout, stderr }));
  });
}

test("--help prints usage and exits 0", async () => {
  const { code, stdout } = await runCli(["--help"]);
  assert.equal(code, 0);
  assert.ok(stdout.includes("Usage:"), "should print usage");
  assert.ok(stdout.includes("petrus"), "should mention petrus");
});

test("-h prints usage and exits 0", async () => {
  const { code, stdout } = await runCli(["-h"]);
  assert.equal(code, 0);
  assert.ok(stdout.includes("Usage:"));
});

test("nonexistent file exits with error", async () => {
  const { code, stderr } = await runCli(["/nonexistent/file.json"]);
  assert.equal(code, 1);
  assert.ok(stderr.includes("not found"), `stderr: ${stderr}`);
});

test("URL argument is detected as a URL, not a file path", async () => {
  // Pass a URL to a non-existent server — should fail with a fetch error, not "file not found"
  const { code, stderr } = await runCli(["https://raw.githubusercontent.com/nonexistent/repo/main/file.json"], 10000);
  assert.equal(code, 1);
  // Should NOT say "file not found" (that's the local file check)
  assert.ok(!stderr.includes("file not found"), `should not treat URL as local file: ${stderr}`);
  // Should mention fetch/download failure
  assert.ok(stderr.includes("fetch") || stderr.includes("Failed") || stderr.includes("Error"), `stderr: ${stderr}`);
});

test("--help mentions URL support", async () => {
  const { stdout } = await runCli(["--help"]);
  assert.ok(stdout.includes("https://"), "help should mention URL support");
});
