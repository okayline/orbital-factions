import { pointing, bearingSpread, spread, worldToDevice, toScreen } from "./pointing.js";
import { parseCatalog, lookAll } from "./sky.js";

const ping = document.getElementById("status");
const button = document.getElementById("start");
const canvas = document.getElementById("sky");
const out = document.getElementById("out");

fetch("/api/ping")
  .then((r) => r.json())
  .then((d) => { ping.textContent = d.ok ? "Worker: ok" : "Worker: unexpected answer"; })
  .catch(() => { ping.textContent = "Worker: not reachable"; });

let last = null;      // newest orientation reading
let pos = null;       // newest location
let posError = "";
let oriError = "";
let recent = [];      // bearing and height readings from the last 3 seconds
let stamps = [];      // when readings arrived, last second
let catalog = null;   // every satellite's orbit
let catalogNote = "";
let sky = { visible: [], total: 0, watched: null, ms: 0 };
let nearest = null;   // the dot closest to the middle of the screen

function onOrientation(e) {
  if (e.alpha === null || e.beta === null || e.gamma === null) return;
  let alpha = e.alpha;
  let kind;
  if (typeof e.webkitCompassHeading === "number") {
    alpha = (360 - e.webkitCompassHeading) % 360;
    kind = "iPhone compass";
  } else if (e.absolute || e.type === "deviceorientationabsolute") {
    kind = "compass";
  } else {
    kind = "no compass (bearing is relative)";
  }
  const p = pointing(alpha, e.beta, e.gamma);
  const now = Date.now();
  last = {
    alpha: e.alpha, beta: e.beta, gamma: e.gamma, a: alpha,
    kind, acc: e.webkitCompassAccuracy, az: p.az, el: p.el,
  };
  recent.push({ t: now, az: p.az, el: p.el });
  while (recent.length && now - recent[0].t > 3000) recent.shift();
  stamps.push(now);
  while (stamps.length && now - stamps[0] > 1000) stamps.shift();
}

function f(n) { return (Math.abs(n) < 0.05 ? 0 : n).toFixed(1); }

async function loadCatalog() {
  catalogNote = "loading orbit data...";
  try {
    const t0 = performance.now();
    const res = await fetch("/api/orbits");
    if (!res.ok) throw new Error("orbit data: " + res.status);
    const text = await res.text();
    const fetchedAt = res.headers.get("x-fetched-at");
    catalog = parseCatalog(text);
    catalogNote = catalog.length + " satellites (list from " + (fetchedAt || "unknown time") + "), read in " + Math.round(performance.now() - t0) + " ms";
  } catch (err) {
    catalogNote = String((err && err.message) || err);
  }
}

function refresh() {
  if (!catalog || !pos) return;
  const t0 = performance.now();
  const r = lookAll(catalog, new Date(), pos.lat, pos.lon, "ISS (ZARYA)");
  sky = { visible: r.visible, total: r.total, watched: r.watched, ms: performance.now() - t0 };
}

function drawSky() {
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  nearest = null;
  if (!last) return;

  const focal = (h / 2) / Math.tan((30 * Math.PI) / 180); // 60 degrees top to bottom
  let best = null;
  let bestDepth = 0;
  ctx.fillStyle = "#cfe3ff";
  for (const s of sky.visible) {
    const d = worldToDevice(s.dir[0], s.dir[1], s.dir[2], last.a, last.beta, last.gamma);
    if (-d[2] > bestDepth) { bestDepth = -d[2]; best = s; }
    const p = toScreen(d, focal);
    if (!p) continue;
    const x = w / 2 + p.x;
    const y = h / 2 - p.y;
    if (x < -4 || x > w + 4 || y < -4 || y > h + 4) continue;
    ctx.fillRect(x - 1.25, y - 1.25, 2.5, 2.5);
  }
  if (best) nearest = { s: best, off: (Math.acos(Math.min(1, bestDepth)) * 180) / Math.PI };

  ctx.strokeStyle = "rgba(159,208,255,0.6)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 8, h / 2); ctx.lineTo(w / 2 + 8, h / 2);
  ctx.moveTo(w / 2, h / 2 - 8); ctx.lineTo(w / 2, h / 2 + 8);
  ctx.stroke();
}

function frame() {
  drawSky();
  requestAnimationFrame(frame);
}

function draw() {
  const lines = ["LOCATION"];
  lines.push(pos
    ? "lat " + pos.lat.toFixed(4) + "  lon " + pos.lon.toFixed(4) + "  (within " + Math.round(pos.acc) + " m)"
    : (posError || "waiting for location..."));
  lines.push("", "ORIENTATION");
  if (!last) {
    lines.push(oriError || "waiting for orientation... (nothing yet may mean this browser has no sensor)");
  } else {
    lines.push("alpha " + f(last.alpha) + "  beta " + f(last.beta) + "  gamma " + f(last.gamma));
    lines.push("source: " + last.kind + (typeof last.acc === "number" ? " (within " + f(last.acc) + "°)" : ""));
    lines.push("", "POINTING (back of the phone)");
    lines.push("bearing " + f(last.az) + "°   height " + f(last.el) + "°");
    lines.push("", "WOBBLE (last 3 seconds)");
    lines.push("bearing ±" + f(bearingSpread(recent.map((r) => r.az))) + "°   height ±" + f(spread(recent.map((r) => r.el))) + "°   (" + stamps.length + " readings/s)");
    if (last.el > 80) lines.push("", "Nearly straight up: the bearing jumps around here, the height is fine.");
  }
  lines.push("", "SATELLITES", catalogNote || "waiting...");
  if (catalog && !pos) lines.push("waiting for location to place them");
  if (catalog && pos) {
    lines.push("above the horizon: " + sky.visible.length + " of " + sky.total + "   (worked out in " + f(sky.ms) + " ms, every second)");
    if (nearest) {
      lines.push("nearest the center: " + nearest.s.name + "   (bearing " + f(nearest.s.az) + "°, height " + f(nearest.s.el) + "°, " + f(nearest.off) + "° off center)");
    }
    if (sky.watched) {
      const w = sky.watched;
      lines.push("ISS: bearing " + f(w.az) + "°, height " + f(w.el) + "°, " + Math.round(w.range) + " km away" + (w.el > 0 ? " (above the horizon)" : " (below the horizon)"));
    } else {
      lines.push("ISS: not in the list");
    }
  }
  lines.push("", "Your location and direction stay on this page and are not saved.");
  out.textContent = lines.join("\n");
}

button.addEventListener("click", async () => {
  button.hidden = true;
  canvas.hidden = false;
  try {
    const Ev = window.DeviceOrientationEvent;
    if (Ev && typeof Ev.requestPermission === "function") {
      const answer = await Ev.requestPermission();
      if (answer !== "granted") throw new Error("orientation permission: " + answer);
    }
    // A browser with the absolute event gives a true-north compass; iPhone gives it through the plain event.
    window.addEventListener("ondeviceorientationabsolute" in window ? "deviceorientationabsolute" : "deviceorientation", onOrientation);
  } catch (err) {
    oriError = String((err && err.message) || err);
  }
  if (navigator.geolocation) {
    navigator.geolocation.watchPosition(
      (p) => { pos = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }; },
      (err) => { posError = "location: " + err.message; },
      { enableHighAccuracy: true }
    );
  } else {
    posError = "this browser has no location";
  }
  draw();
  setInterval(draw, 200);
  setInterval(refresh, 1000);
  requestAnimationFrame(frame);
  await loadCatalog();
  refresh();
});
