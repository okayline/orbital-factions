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

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/api/ping") {
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      });
    }
    if (url.pathname === "/api/orbits") return orbits(env, ctx);
    return env.ASSETS.fetch(request);
  },
};
