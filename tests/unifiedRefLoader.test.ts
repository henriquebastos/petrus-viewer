import test from "node:test";
import assert from "node:assert/strict";
import { createUnifiedRefLoader } from "../src/utils/refResolver";

test("createUnifiedRefLoader: uses server endpoint when available", async () => {
  let serverCalled = false;
  const loader = createUnifiedRefLoader(async (_url, opts) => {
    serverCalled = true;
    const body = JSON.parse((opts as { body: string }).body);
    assert.equal(body.ref, "./B.json");
    assert.equal(body.basePath, "file:///path/to/A.json");
    return {
      ok: true,
      status: 200,
      json: async () => ({ content: '{"net":"B"}', resolvedPath: "file:///path/to/B.json" }),
      text: async () => "",
    } as unknown as Response;
  });

  const result = await loader("./B.json", "file:///path/to/A.json");
  assert.equal(serverCalled, true);
  assert.equal(result.text, '{"net":"B"}');
  assert.equal(result.resolvedPath, "file:///path/to/B.json");
});

test("createUnifiedRefLoader: falls back to direct fetch when server returns non-ok", async () => {
  let callCount = 0;
  const loader = createUnifiedRefLoader(async (url) => {
    callCount++;
    if (callCount === 1) {
      // Server endpoint fails
      return { ok: false, status: 404 } as Response;
    }
    // Fallback direct fetch
    assert.ok(typeof url === "string");
    return {
      ok: true,
      status: 200,
      text: async () => '{"net":"fallback"}',
    } as unknown as Response;
  });

  const result = await loader("./B.json", "https://example.com/A.json");
  assert.equal(callCount, 2);
  assert.equal(result.text, '{"net":"fallback"}');
});

test("createUnifiedRefLoader: falls back to direct fetch when server throws", async () => {
  let callCount = 0;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const loader = createUnifiedRefLoader(async (_url) => {
    callCount++;
    if (callCount === 1) {
      throw new Error("server not available");
    }
    return {
      ok: true,
      status: 200,
      text: async () => '{"net":"fallback"}',
    } as unknown as Response;
  });

  const result = await loader("./B.json", "https://example.com/A.json");
  assert.equal(callCount, 2);
  assert.equal(result.text, '{"net":"fallback"}');
});

test("createUnifiedRefLoader: fallback resolves ref path correctly", async () => {
  let fallbackUrl = "";
  const loader = createUnifiedRefLoader(async (url) => {
    if (String(url).includes("resolve-ref")) {
      return { ok: false, status: 404 } as Response;
    }
    fallbackUrl = String(url);
    return {
      ok: true,
      status: 200,
      text: async () => "{}",
    } as unknown as Response;
  });

  await loader("subdir/B", "https://example.com/path/to/A.json");
  assert.equal(fallbackUrl, "https://example.com/path/to/subdir/B.json");
});

test("createUnifiedRefLoader: throws when both server and fallback fail", async () => {
  const loader = createUnifiedRefLoader(async () => {
    return { ok: false, status: 500, statusText: "fail" } as Response;
  });

  await assert.rejects(
    () => loader("./B.json", "https://example.com/A.json"),
    /Failed to fetch ref/,
  );
});
