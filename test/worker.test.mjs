import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const catalog = Array.from({ length: 3001 }, (_, i) => "SAT " + i).join("\n");

function fakeKV() {
  const m = new Map();
  return {
    m,
    async get(key, type) {
      const v = m.get(key);
      if (v === undefined) return null;
      return type === "json" ? JSON.parse(v) : v;
    },
    async put(key, value) {
      m.set(key, value);
    },
  };
}

function setup(answer) {
  const calls = { fetch: 0 };
  const pending = [];
  globalThis.fetch = async () => {
    calls.fetch++;
    return answer();
  };
  const env = { ORBITS: fakeKV(), ASSETS: { fetch: async () => new Response("asset") } };
  const ctx = { waitUntil: (p) => pending.push(p) };
  const get = (path) => worker.fetch(new Request("https://x.test" + path), env, ctx);
  return { calls, env, get, settle: () => Promise.all(pending) };
}

const good = () => new Response(catalog, { status: 200 });

test("ping and assets still answer", async () => {
  const { get } = setup(good);
  const ping = await get("/api/ping");
  assert.deepEqual(await ping.json(), { ok: true });
  assert.equal(await (await get("/")).text(), "asset");
});

test("first request fetches, keeps and serves the catalog", async () => {
  const { calls, env, get } = setup(good);
  const res = await get("/api/orbits");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.ok(res.headers.get("x-fetched-at"));
  assert.equal(await res.text(), catalog);
  assert.equal(calls.fetch, 1);
  assert.ok(env.ORBITS.m.has("orbits"));
});

test("a fresh copy is served without fetching again", async () => {
  const { calls, get } = setup(good);
  await get("/api/orbits");
  await get("/api/orbits");
  assert.equal(calls.fetch, 1);
});

test("a stale copy is served at once and refreshed behind it", async () => {
  const { calls, env, get, settle } = setup(good);
  await get("/api/orbits");
  env.ORBITS.m.set("orbits", "OLD");
  env.ORBITS.m.set("meta", JSON.stringify({ fetchedAt: Date.now() - 4 * 3600e3, attemptedAt: Date.now() - 3600e3 }));
  const res = await get("/api/orbits");
  assert.equal(await res.text(), "OLD");
  await settle();
  assert.equal(calls.fetch, 2);
  assert.equal(env.ORBITS.m.get("orbits"), catalog);
});

test("a failing source with no copy gives 503 and is not hammered", async () => {
  const { calls, get } = setup(() => new Response("nope", { status: 403 }));
  assert.equal((await get("/api/orbits")).status, 503);
  assert.equal((await get("/api/orbits")).status, 503);
  assert.equal(calls.fetch, 1);
});

test("a too-short answer is not kept", async () => {
  const { env, get } = setup(() => new Response("No GP data found", { status: 200 }));
  assert.equal((await get("/api/orbits")).status, 503);
  assert.equal(env.ORBITS.m.has("orbits"), false);
});

test("a failing refresh keeps serving the old copy", async () => {
  const { env, get, settle } = setup(() => new Response("nope", { status: 500 }));
  env.ORBITS.m.set("orbits", "OLD");
  env.ORBITS.m.set("meta", JSON.stringify({ fetchedAt: Date.now() - 4 * 3600e3, attemptedAt: 0 }));
  assert.equal(await (await get("/api/orbits")).text(), "OLD");
  await settle();
  assert.equal(env.ORBITS.m.get("orbits"), "OLD");
});
