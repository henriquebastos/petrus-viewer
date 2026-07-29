/**
 * Tests for the Vite open-file endpoint plugin.
 *
 * Starts a minimal HTTP server with the open-file middleware attached
 * and verifies GET/POST behavior.
 */

import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { attachOpenFileEndpoint } from "../server/openFileEndpoint.mjs";

/** Start an HTTP server with the open-file middleware */
function startServer(initialFile = null) {
  return new Promise((resolve) => {
    const server = http.createServer();
    attachOpenFileEndpoint(server, initialFile);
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

/** Create a temp net file */
function createTempNetFile(content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "petrus-test-"));
  const filePath = path.join(dir, "test-net.json");
  fs.writeFileSync(filePath, typeof content === "string" ? content : JSON.stringify(content));
  return { filePath, cleanup: () => fs.rmSync(dir, { recursive: true }) };
}

const sampleNet = {
  fileVersion: "2",
  net: "test-net",
  arcs: [{ source: "p1", target: "t1" }],
  places: { p1: { initial: 1 } },
  transitions: { t1: {} },
  viewState: { layout: { p1: [0, 0], t1: [100, 0] } },
};

test("GET returns 204 when no file is pending", async () => {
  const server = await startServer();
  try {
    const { status } = await request(`${server.url}/__petrus/open-file`);
    assert.equal(status, 204);
  } finally {
    await server.close();
  }
});

test("GET returns file content when initial file is set", async () => {
  const { filePath, cleanup } = createTempNetFile(sampleNet);
  try {
    const server = await startServer(filePath);
    try {
      const { status, body } = await request(`${server.url}/__petrus/open-file`);
      assert.equal(status, 200);
      assert.equal(body.path, filePath);
      const parsed = JSON.parse(body.content);
      assert.equal(parsed.net, "test-net");
    } finally {
      await server.close();
    }
  } finally {
    cleanup();
  }
});

test("GET consumes the file — second GET returns 204", async () => {
  const { filePath, cleanup } = createTempNetFile(sampleNet);
  try {
    const server = await startServer(filePath);
    try {
      const first = await request(`${server.url}/__petrus/open-file`);
      assert.equal(first.status, 200);

      const second = await request(`${server.url}/__petrus/open-file`);
      assert.equal(second.status, 204);
    } finally {
      await server.close();
    }
  } finally {
    cleanup();
  }
});

test("POST sets a new pending file, GET returns it", async () => {
  const { filePath, cleanup } = createTempNetFile(sampleNet);
  try {
    const server = await startServer();
    try {
      const postResp = await request(`${server.url}/__petrus/open-file`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: filePath }),
      });
      assert.equal(postResp.status, 200);
      assert.equal(postResp.body.ok, true);

      const getResp = await request(`${server.url}/__petrus/open-file`);
      assert.equal(getResp.status, 200);
      const parsed = JSON.parse(getResp.body.content);
      assert.equal(parsed.net, "test-net");
    } finally {
      await server.close();
    }
  } finally {
    cleanup();
  }
});

test("POST with nonexistent path returns 400", async () => {
  const server = await startServer();
  try {
    const { status, body } = await request(`${server.url}/__petrus/open-file`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: "/nonexistent/file.json" }),
    });
    assert.equal(status, 400);
    assert.ok(body.error);
  } finally {
    await server.close();
  }
});

test("POST with invalid JSON returns 400", async () => {
  const server = await startServer();
  try {
    const { status } = await request(`${server.url}/__petrus/open-file`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not json{{{",
    });
    assert.equal(status, 400);
  } finally {
    await server.close();
  }
});
