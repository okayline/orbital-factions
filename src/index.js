const SOURCE = "https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=tle";
const MAX_AGE_MS = 3 * 60 * 60 * 1000; // refresh when the copy is older than this
const RETRY_AFTER_MS = 15 * 60 * 1000; // after a try, wait this long before trying again
const MIN_LINES = 3000; // anything shorter is an error page, not the catalog

async function readMeta(env) {
  return (await env.ORBITS.get("meta", "json")) || { fetchedAt: 0, attemptedAt: 0 };
}

async function refresh(env, meta, now) {
  await env.ORBITS.put("meta", JSON.stringify({ ...meta, attemptedAt: now }));
  const res = await fetch(SOURCE, { headers: { "user-agent": "orbital-factions (orbit.88x31.app)" } });
  if (!res.ok) throw new Error("source answered " + res.status);
  const text = await res.text();
  if (text.split("\n").length < MIN_LINES) throw new Error("source answer too short");
  await env.ORBITS.put("orbits", text);
  await env.ORBITS.put("meta", JSON.stringify({ fetchedAt: now, attemptedAt: now }));
  return text;
}

async function orbits(env, ctx) {
  const now = Date.now();
  const meta = await readMeta(env);
  const have = meta.fetchedAt > 0;
  let text = null;
  let fetchedAt = meta.fetchedAt;

  if (now - meta.fetchedAt > MAX_AGE_MS && now - meta.attemptedAt > RETRY_AFTER_MS) {
    const job = refresh(env, meta, now).catch(() => null);
    if (have) {
      ctx.waitUntil(job); // serve the old copy now, refresh behind it
    } else {
      text = await job;
      if (text) fetchedAt = now;
    }
  }
  if (text === null && have) text = await env.ORBITS.get("orbits");
  if (!text) return new Response("No orbit data yet", { status: 503, headers: { "retry-after": "60" } });

  return new Response(text, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-fetched-at": new Date(fetchedAt).toISOString(),
    },
  });
}

const MAX_IDS = 400;       // satellites in one paint request
const MAX_BODY = 8000;     // bytes in one paint request

// The satellite numbers in the catalog, kept until the catalog copy is replaced.
let known = null;
async function knownIds(env) {
  const meta = await readMeta(env);
  if (known && known.at === meta.fetchedAt) return known.ids;
  const text = await env.ORBITS.get("orbits");
  if (!text) return null;
  const ids = new Set();
  for (const line of text.split("\n")) {
    if (line.startsWith("1 ")) {
      const n = parseInt(line.slice(2, 7), 10);
      if (n > 0) ids.add(n);
    }
  }
  known = { at: meta.fetchedAt, ids };
  return ids;
}

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...extra } });

// Paint: the phone sends the satellite numbers and the faction, nothing else.
async function paintPost(request, env) {
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: "too big" }, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: "not json" }, 400); }
  const faction = body && body.faction;
  const ids = body && body.ids;
  if (!Number.isInteger(faction) || faction < 0 || faction > 2) return json({ error: "faction must be 0, 1 or 2" }, 400);
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_IDS) return json({ error: "ids must be 1 to " + MAX_IDS + " numbers" }, 400);
  if (!ids.every((n) => Number.isInteger(n) && n > 0)) return json({ error: "ids must be whole numbers" }, 400);
  const catalog = await knownIds(env);
  if (!catalog) return json({ error: "no orbit data yet" }, 503, { "retry-after": "60" });
  const wanted = [...new Set(ids)].filter((n) => catalog.has(n));
  if (wanted.length === 0) return json({ ok: true, changed: 0, ignored: ids.length });
  const now = Date.now();
  // Only a change of faction writes a row, which keeps the daily write count low.
  const sql = "INSERT INTO paint (sat, faction, at) VALUES (?1, ?2, ?3) ON CONFLICT(sat) DO UPDATE SET faction = excluded.faction, at = excluded.at WHERE paint.faction != excluded.faction";
  const results = await env.PAINT.batch(wanted.map((n) => env.PAINT.prepare(sql).bind(n, faction, now)));
  const changed = results.reduce((sum, r) => sum + ((r.meta && r.meta.changes) || 0), 0);
  return json({ ok: true, changed, ignored: ids.length - wanted.length });
}

// The whole world's paint, grouped by faction: { f: [[red satellites], [blue], [green]] }
async function paintGet(env) {
  const rows = (await env.PAINT.prepare("SELECT sat, faction FROM paint").all()).results;
  const f = [[], [], []];
  for (const r of rows) f[r.faction].push(r.sat);
  return json({ f }, 200, { "cache-control": "public, max-age=10" });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/api/ping") {
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      });
    }
    if (url.pathname === "/api/orbits") return orbits(env, ctx);
    if (url.pathname === "/api/paint") {
      if (request.method === "POST") return paintPost(request, env);
      if (request.method === "GET") return paintGet(env);
      return json({ error: "use GET or POST" }, 405, { allow: "GET, POST" });
    }
    return env.ASSETS.fetch(request);
  },
};
