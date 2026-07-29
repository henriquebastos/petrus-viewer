/**
 * Tests for the /__petrus/resolve-ref server endpoint.
 *
 * Starts a minimal HTTP server with the endpoint attached
 * and verifies ref resolution for local files and HTTP URLs.
 */

import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { attachOpenFileEndpoint } from "../server/openFileEndpoint.mjs";

/** Start an HTTP server with the endpoint middleware */
function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer();
    attachOpenFileEndpoint(server);
    server.listen(0, "localhost", () => {
      const port = server.address().port;
      resolve({
        port,
        url: `http://localhost:${port}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

/** Helper: HTTP request returning { status, body } */
async function request(url, opts = {}) {
  const resp = await fetch(url, opts);
  const text = await resp.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  return { status: resp.status, body };
}

test("resolve-ref: resolves a relative ref against a file:// basePath", async () => {
  // Create two temp files: A.json and B.json in the same directory
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "petrus-ref-test-"));
  const fileB = path.join(dir, "B.json");
  fs.writeFileSync(fileB, JSON.stringify({ fileVersion: "2", net: "B-net", arcs: [], places: {}, transitions: {} }));

  const server = await startServer();
  try {
    const basePath = `file://${path.join(dir, "A.json")}`;
    const { status, body } = await request(`${server.url}/__petrus/resolve-ref`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "./B.json", basePath }),
    });
    assert.equal(status, 200);
    assert.ok(body.content);
    const parsed = JSON.parse(body.content);
    assert.equal(parsed.net, "B-net");
    assert.ok(body.resolvedPath);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true });
  }
});

test("resolve-ref: resolves bare relative ref (subdir/B.json)", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "petrus-ref-test-"));
  const subdir = path.join(dir, "subdir");
  fs.mkdirSync(subdir);
  const fileB = path.join(subdir, "B.json");
  fs.writeFileSync(fileB, JSON.stringify({ fileVersion: "2", net: "sub-net", arcs: [], places: {}, transitions: {} }));

  const server = await startServer();
  try {
    const basePath = `file://${path.join(dir, "A.json")}`;
    const { status, body } = await request(`${server.url}/__petrus/resolve-ref`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "subdir/B.json", basePath }),
    });
    assert.equal(status, 200);
    const parsed = JSON.parse(body.content);
    assert.equal(parsed.net, "sub-net");
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true });
  }
});

test("resolve-ref: resolves ../ ref", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "petrus-ref-test-"));
  const subdir = path.join(dir, "sub");
  fs.mkdirSync(subdir);
  const fileC = path.join(dir, "C.json");
  fs.writeFileSync(fileC, JSON.stringify({ fileVersion: "2", net: "C-net", arcs: [], places: {}, transitions: {} }));

  const server = await startServer();
  try {
    const basePath = `file://${path.join(subdir, "A.json")}`;
    const { status, body } = await request(`${server.url}/__petrus/resolve-ref`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "../C.json", basePath }),
    });
    assert.equal(status, 200);
    const parsed = JSON.parse(body.content);
    assert.equal(parsed.net, "C-net");
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true });
  }
});

test("resolve-ref: appends .json if missing", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "petrus-ref-test-"));
  const fileB = path.join(dir, "B.json");
  fs.writeFileSync(fileB, JSON.stringify({ fileVersion: "2", net: "B-net", arcs: [], places: {}, transitions: {} }));

  const server = await startServer();
  try {
    const basePath = `file://${path.join(dir, "A.json")}`;
    const { status, body } = await request(`${server.url}/__petrus/resolve-ref`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "B", basePath }),
    });
    assert.equal(status, 200);
    const parsed = JSON.parse(body.content);
    assert.equal(parsed.net, "B-net");
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true });
  }
});

test("resolve-ref: returns 400 for nonexistent local file", async () => {
  const server = await startServer();
  try {
    const { status, body } = await request(`${server.url}/__petrus/resolve-ref`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "missing.json", basePath: "file:///tmp/A.json" }),
    });
    assert.equal(status, 400);
    assert.ok(body.error);
  } finally {
    await server.close();
  }
});

test("resolve-ref: returns 400 for invalid JSON body", async () => {
  const server = await startServer();
  try {
    const { status } = await request(`${server.url}/__petrus/resolve-ref`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not json{{{",
    });
    assert.equal(status, 400);
  } finally {
    await server.close();
  }
});

test("resolve-ref: returns 400 when ref is missing", async () => {
  const server = await startServer();
  try {
    const { status, body } = await request(`${server.url}/__petrus/resolve-ref`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ basePath: "file:///tmp/A.json" }),
    });
    assert.equal(status, 400);
    assert.ok(body.error);
  } finally {
    await server.close();
  }
});

test("resolve-ref: OPTIONS returns 204 (CORS preflight)", async () => {
  const server = await startServer();
  try {
    const resp = await fetch(`${server.url}/__petrus/resolve-ref`, { method: "OPTIONS" });
    assert.equal(resp.status, 204);
  } finally {
    await server.close();
  }
});
