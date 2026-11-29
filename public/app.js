import { pointing, bearingSpread, spread, worldToDevice, toScreen } from "./pointing.js";
import { parseCatalog, lookAll, inBeam, nearestInBeam } from "./sky.js";
import { direction } from "./pointing.js";
import { FACTIONS, css, shade, lighten } from "./factions.js";

const ping = document.getElementById("status");
const pick = document.getElementById("pick");
const canvas = document.getElementById("sky");
const out = document.getElementById("out");
const fire = document.getElementById("fire");

const BEAM_DEG = 2;     // full width of the cone
const SHOW_DEG = 1.5;   // aim moving this much during a press shows the circle and line (sweep settings are unchanged)
const FLY_MS = 1000;    // a tap's bolt takes this long to fly out
const HIT_MS = 1550;    // the result (star lights up, or nothing) shows this long after the tap, once the bolt is out of sight
const VANISH = 0.85;    // the bolt fades out of sight at this fraction of the way to the crosshair
const GLOW_MS = 450;
const BOLT_NEAR_PX = 22;  // bolt width where it leaves
const BOLT_FAR_PX = 1;    // thinnest the bolt gets
const BOLT_DEPTH = 10;    // how fast it narrows: the crosshair is this much further than where it leaves    // a hit star glows this long after the bolt arrives
const TAP_DEG = 3;      // aim moving less than this during a press is a tap: one star only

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
let firing = false;   // the button is held
let strokes = [];     // the path of every press this visit (world vectors), kept until the page closes
let trail = [];       // the path of the current press
let shotHit = new Set();   // satellites the current or last press touched
let startAim = null;  // where the current press began
let moved = false;    // the aim has moved past TAP_DEG, so this press is a sweep
let bolts = [];       // taps still animating: { t0, star (the hit star or null) }
let seen = false;     // the circle and line are showing for the current press
let shotNew = 0;      // of those, how many were not painted before
let faction = null;   // the faction picked this visit (index into FACTIONS), kept only in memory
let painted = new Map();   // satellite number -> faction, painted here and not yet confirmed by the server
let world = new Map();     // satellite number -> faction, everyone's paint as the server last told us
let outbox = new Set();    // satellite numbers painted here that the server has not heard about yet
let mine = new Set();      // satellites this visit painted (for the count)
let sending = false;
let worldNote = "";        // how the shared paint is doing
let shotTaken = 0;         // of the hits, how many were another faction's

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

function startShot() {
  firing = true;
  trail = [];
  startAim = null;
  moved = false;
  seen = false;
  shotHit = new Set();
  shotNew = 0;
  shotTaken = 0;
  fire.textContent = "Firing...";
}

function endShot() {
  if (!firing) return;
  firing = false;
  fire.textContent = "Hold to fire";
}

const ownerOf = (id) => painted.get(id) ?? world.get(id);

function take(s) {
  if (shotHit.has(s.i)) return;
  shotHit.add(s.i);
  const prev = ownerOf(s.id);
  if (prev === faction) return;
  if (prev === undefined) shotNew++; else shotTaken++;
  painted.set(s.id, faction);
  outbox.add(s.id);
  mine.add(s.id);
}

// Tell the server what was painted: the satellite numbers and the faction, nothing else.
async function flush() {
  if (sending || outbox.size === 0 || faction === null) return;
  sending = true;
  const ids = [...outbox].slice(0, 400);
  try {
    const res = await fetch("/api/paint", { method: "POST", body: JSON.stringify({ faction, ids }) });
    if (!res.ok) throw new Error("paint: " + res.status);
    for (const id of ids) {
      outbox.delete(id);
      world.set(id, faction);
      if (painted.get(id) === faction) painted.delete(id);
    }
    worldNote = "";
  } catch (err) {
    worldNote = "shared paint: not sent yet (" + String((err && err.message) || err) + "), will retry";
  }
  sending = false;
}

// Everyone's paint, as the server has it.
async function pollWorld() {
  try {
    const res = await fetch("/api/paint");
    if (!res.ok) throw new Error("paint: " + res.status);
    const d = await res.json();
    const next = new Map();
    d.f.forEach((list, f) => { for (const id of list) next.set(id, f); });
    world = next;
    worldNote = "";
  } catch (err) {
    worldNote = "shared paint: not reachable (" + String((err && err.message) || err) + ")";
  }
}

// One pixel of the screen, as an angle: how close a tap must be to a star's dot.
function pixelDeg() {
  const focal = (canvas.clientHeight / 2) / Math.tan((30 * Math.PI) / 180);
  return (Math.atan(1 / focal) * 180) / Math.PI;
}

function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

function shoot() {
  if (!firing || !last) return;
  const aim = direction(last.az, last.el);
  if (!startAim) {
    // First moment of the press: paint only the star within one pixel of the center.
    startAim = aim;
    trail.push(aim);
    const s = nearestInBeam(sky.visible, aim, pixelDeg());
    const prev = s ? ownerOf(s.id) : undefined;
    if (s) take(s);
    bolts.push({ t0: performance.now(), star: s, prev });
    return;
  }
  if (dot(aim, trail[trail.length - 1]) < Math.cos((0.3 * Math.PI) / 180)) trail.push(aim);
  if (!seen && dot(aim, startAim) < Math.cos((SHOW_DEG * Math.PI) / 180)) seen = true;
  if (!moved) {
    if (dot(aim, startAim) >= Math.cos((TAP_DEG * Math.PI) / 180)) return;
    // Enough motion: this is a sweep. Count the path walked so far too.
    moved = true;
    strokes.push(trail);
    for (const v of trail) for (const s of inBeam(sky.visible, v, BEAM_DEG / 2)) take(s);
  }
  for (const s of inBeam(sky.visible, aim, BEAM_DEG / 2)) take(s);
}

// A satellite's mark: a dot for low orbits, a plus for mid, a small open square for geostationary.
function mark(ctx, cls, x, y, owner) {
  const isPainted = owner !== undefined;
  ctx.fillStyle = isPainted ? css(FACTIONS[owner].rgb) : "#cfe3ff";
  ctx.strokeStyle = ctx.fillStyle;
  if (cls === "geo") {
    const n = isPainted ? 8 : 5;
    ctx.lineWidth = isPainted ? 2 : 1;
    ctx.strokeRect(x - n / 2, y - n / 2, n, n);
  } else if (cls === "mid") {
    const r = isPainted ? 5 : 3.5;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x - r, y); ctx.lineTo(x + r, y);
    ctx.moveTo(x, y - r); ctx.lineTo(x, y + r);
    ctx.stroke();
  } else {
    const n = isPainted ? 5 : 2.5;
    ctx.fillRect(x - n / 2, y - n / 2, n, n);
  }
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
  const now = performance.now();
  bolts = bolts.filter((b) => now - b.t0 < HIT_MS + GLOW_MS);

  const focal = (h / 2) / Math.tan((30 * Math.PI) / 180); // 60 degrees top to bottom
  let best = null;
  let bestDepth = 0;
  // every line the beam has swept, fixed to the sky
  if (strokes.length || (firing && seen)) {
    ctx.strokeStyle = css(shade(FACTIONS[faction].rgb, 0.35)); // solid, so lines that cross make one flat area
    ctx.lineWidth = 2 * focal * Math.tan((BEAM_DEG / 2 * Math.PI) / 180);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const line of (firing && seen && !moved ? [...strokes, trail] : strokes)) {
      ctx.beginPath();
      let open = false;
      for (const v of line) {
        const p = toScreen(worldToDevice(v[0], v[1], v[2], last.a, last.beta, last.gamma), focal);
        if (!p) { open = false; continue; }
        if (open) ctx.lineTo(w / 2 + p.x, h / 2 - p.y); else { ctx.moveTo(w / 2 + p.x, h / 2 - p.y); open = true; }
      }
      ctx.stroke();
    }
  }
  for (const s of sky.visible) {
    const d = worldToDevice(s.dir[0], s.dir[1], s.dir[2], last.a, last.beta, last.gamma);
    if (-d[2] > bestDepth) { bestDepth = -d[2]; best = s; }
    const p = toScreen(d, focal);
    if (!p) continue;
    const x = w / 2 + p.x;
    const y = h / 2 - p.y;
    if (x < -4 || x > w + 4 || y < -4 || y > h + 4) continue;
    const b = bolts.find((q) => q.star && q.star.i === s.i);
    const arrived = !b || now - b.t0 >= HIT_MS;
    const owner = !b || arrived ? ownerOf(s.id) : b.prev;   // while the bolt flies, the star still shows who held it before
    if (owner !== undefined && b) {
      // the hit star lights up, then settles to its faction color
      const age = (now - b.t0 - HIT_MS) / GLOW_MS;
      ctx.fillStyle = css(lighten(FACTIONS[owner].rgb, 0.6), (0.9 * (1 - age)).toFixed(2));
      ctx.beginPath();
      ctx.arc(x, y, 3 + 9 * age, 0, Math.PI * 2);
      ctx.fill();
    }
    mark(ctx, s.cls, x, y, owner);
  }
  if (best) nearest = { s: best, off: (Math.acos(Math.min(1, bestDepth)) * 180) / Math.PI };

  // a tap's bolt: a streak flying away from the bottom-right toward the crosshair,
  // fat near you and thin far away, slowing as it recedes
  const ease = (x) => 1 - (1 - x) * (1 - x);
  const sx = w * 0.8, sy = h;                // where it leaves
  const cx = w / 2, cy = h / 2;              // the crosshair, the far end
  const dx = cx - sx, dy = cy - sy;
  const len = Math.hypot(dx, dy);
  const nx = -dy / len, ny = dx / len;       // sideways, for the width
  // perspective: the further along, the further away, so the narrower (width goes as 1 over distance)
  const widthAt = (e) => Math.max(BOLT_FAR_PX, BOLT_NEAR_PX / (1 + BOLT_DEPTH * e)) / 2;
  for (const b of bolts) {
    const p = (now - b.t0) / FLY_MS;
    const he = ease(Math.min(1, p)) * VANISH;
    const tp = Math.min(1, Math.max(0, p - 0.4));
    if (tp >= 1) continue;
    const te = ease(tp) * VANISH;
    const hx = sx + dx * he, hy = sy + dy * he, hw = widthAt(he) * 0.15;  // the front comes to a point
    const tx = sx + dx * te, ty = sy + dy * te, tw = widthAt(te);
    const g = ctx.createLinearGradient(tx, ty, hx, hy);
    const boltRgb = lighten(FACTIONS[faction].rgb, 0.5);
    g.addColorStop(0, css(boltRgb, 0));
    g.addColorStop(1, css(boltRgb));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(tx + nx * tw, ty + ny * tw);
    ctx.lineTo(hx + nx * hw, hy + ny * hw);
    ctx.lineTo(hx - nx * hw, hy - ny * hw);
    ctx.lineTo(tx - nx * tw, ty - ny * tw);
    ctx.closePath();
    ctx.fill();
  }

  // the beam circle, once the press has moved enough to look like a sweep
  if (firing && seen) {
    ctx.strokeStyle = css(FACTIONS[faction].rgb, 0.9);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, focal * Math.tan((BEAM_DEG / 2 * Math.PI) / 180), 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(159,208,255,0.6)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 8, h / 2); ctx.lineTo(w / 2 + 8, h / 2);
  ctx.moveTo(w / 2, h / 2 - 8); ctx.lineTo(w / 2, h / 2 + 8);
  ctx.stroke();
}

function frame() {
  shoot();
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
    lines.push("", "BEAM (" + BEAM_DEG + "° wide)   faction: " + FACTIONS[faction].name);
    lines.push("this shot: " + shotHit.size + " hit, " + shotNew + " new, " + shotTaken + " taken from others   |   painted this visit: " + mine.size);
    const held = [0, 0, 0];
    for (const [id, f] of world) if (!painted.has(id)) held[f]++;
    for (const f of painted.values()) held[f]++;
    lines.push("holding: " + FACTIONS.map((f, i) => f.name + " " + held[i]).join(", "));
    if (worldNote) lines.push(worldNote);
    if (sky.watched) {
      const w = sky.watched;
      lines.push("ISS: bearing " + f(w.az) + "°, height " + f(w.el) + "°, " + Math.round(w.range) + " km away" + (w.el > 0 ? " (above the horizon)" : " (below the horizon)"));
    } else {
      lines.push("ISS: not in the list");
    }
  }
  lines.push("", "Your location, direction and faction stay on this page and are not saved. Painting sends only satellite numbers and your faction.");
  out.textContent = lines.join("\n");
}

async function start(i) {
  faction = i;
  fire.style.background = css(FACTIONS[i].rgb);
  pick.hidden = true;
  canvas.hidden = false;
  fire.hidden = false;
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
  setInterval(flush, 2000);
  setInterval(pollWorld, 15000);
  pollWorld();
  requestAnimationFrame(frame);
  await loadCatalog();
  refresh();
}

FACTIONS.forEach((f, i) => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "faction";
  b.textContent = f.name;
  b.style.background = css(f.rgb);
  b.addEventListener("click", () => start(i));
  pick.appendChild(b);
});

fire.addEventListener("pointerdown", (e) => { fire.setPointerCapture(e.pointerId); startShot(); });
fire.addEventListener("pointerup", endShot);
fire.addEventListener("pointercancel", endShot);
fire.addEventListener("contextmenu", (e) => e.preventDefault());
