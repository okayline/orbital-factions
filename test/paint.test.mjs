import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.js";

// A stand-in for D1 on top of a real SQLite database, so the real SQL runs.
function fakeD1() {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE paint (sat INTEGER PRIMARY KEY, faction INTEGER NOT NULL CHECK (faction BETWEEN 0 AND 2), at INTEGER NOT NULL)");
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    async run() { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
  });
  return { prepare: (sql) => stmt(sql), batch: async (list) => Promise.all(list.map((s) => s.run())) };
}

let stamp = 0;
const tle = (name, n) => name + "\n1 " + String(n).padStart(5, "0") + "U 98067A   26332.79850729  .00010000  00000+0  18000-3 0  9990\n2 " + String(n).padStart(5, "0") + "  51.6400 120.0000 0005000 100.0000 260.0000 15.50000000 10000\n";

function setup() {
  const kv = new Map();
  kv.set("orbits", tle("A", 25544) + tle("B", 7530) + tle("C", 48274));
  kv.set("meta", JSON.stringify({ fetchedAt: ++stamp, attemptedAt: stamp }));
  const env = {
    ORBITS: { async get(k, type) { const v = kv.get(k); return v === undefined ? null : type === "json" ? JSON.parse(v) : v; }, async put(k, v) { kv.set(k, v); } },
    ASSETS: { fetch: async () => new Response("asset") },
    PAINT: fakeD1(),
  };
  const ctx = { waitUntil() {} };
  const post = (body, raw) => worker.fetch(new Request("https://x.test/api/paint", { method: "POST", body: raw ?? JSON.stringify(body) }), env, ctx);
  const get = () => worker.fetch(new Request("https://x.test/api/paint"), env, ctx);
  return { env, post, get, kv };
}

test("painting stores satellites for a faction and the world list groups them", async () => {
  const { post, get } = setup();
  const res = await post({ faction: 1, ids: [25544, 7530] });
  assert.deepEqual(await res.json(), { ok: true, changed: 2, ignored: 0 });
  const world = await (await get()).json();
  assert.deepEqual(world.f.map((l) => l.sort((a, b) => a - b)), [[], [7530, 25544], []]);
});

test("repainting your own color writes nothing; another faction takes it over", async () => {
  const { post, get } = setup();
  await post({ faction: 0, ids: [25544] });
  assert.equal((await (await post({ faction: 0, ids: [25544] })).json()).changed, 0);
  assert.equal((await (await post({ faction: 2, ids: [25544] })).json()).changed, 1);
  assert.deepEqual((await (await get()).json()).f, [[], [], [25544]]);
});

test("satellites not in the catalog are ignored, and a repeated number counts once", async () => {
  const { post, get } = setup();
  const res = await (await post({ faction: 1, ids: [25544, 25544, 99999] })).json();
  assert.deepEqual(res, { ok: true, changed: 1, ignored: 2 });
  assert.deepEqual((await (await get()).json()).f, [[], [25544], []]);
});

test("bad requests are refused: faction, ids, size, json, method", async () => {
  const { post, env } = setup();
  assert.equal((await post({ faction: 3, ids: [25544] })).status, 400);
  assert.equal((await post({ faction: -1, ids: [25544] })).status, 400);
  assert.equal((await post({ faction: 0, ids: [] })).status, 400);
  assert.equal((await post({ faction: 0 })).status, 400);
  assert.equal((await post({ faction: 0, ids: ["25544"] })).status, 400);
  assert.equal((await post({ faction: 0, ids: [1.5] })).status, 400);
  assert.equal((await post({ faction: 0, ids: Array.from({ length: 401 }, (_, i) => i + 1) })).status, 400);
  assert.equal((await post(null, "not json")).status, 400);
  assert.equal((await post(null, "x".repeat(9000))).status, 413);
  const put = await worker.fetch(new Request("https://x.test/api/paint", { method: "PUT" }), env, { waitUntil() {} });
  assert.equal(put.status, 405);
});

test("no orbit data yet gives a 503 with retry-after", async () => {
  const { post, kv } = setup();
  kv.delete("orbits");
  const res = await post({ faction: 0, ids: [25544] });
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("retry-after"), "60");
});

test("the world list can be cached for a few seconds", async () => {
  const { get } = setup();
  assert.match((await get()).headers.get("cache-control"), /max-age=10/);
});
