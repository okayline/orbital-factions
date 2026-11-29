import { parseCatalog } from "./sky.js";
import { propagate, gstime } from "./satellite/propagation.js";
import { eciToGeodetic, degreesLat, degreesLong } from "./satellite/transforms.js";
import { FACTIONS, css } from "./factions.js";
import { project, drawLand, drawGrid } from "./mapview.js";

const canvas = document.getElementById("map");
const info = document.getElementById("info");

let land = [];
let byId = new Map();      // satellite number -> its orbit
let world = new Map();     // satellite number -> faction
let note = "loading...";
let updated = null;

async function loadOrbits() {
  const res = await fetch("/api/orbits");
  if (!res.ok) throw new Error("orbit data: " + res.status);
  const entries = parseCatalog(await res.text());
  byId = new Map(entries.map((e) => [e.id, e]));
}

async function pollWorld() {
  try {
    const res = await fetch("/api/paint");
    if (!res.ok) throw new Error("paint: " + res.status);
    const d = await res.json();
    const next = new Map();
    d.f.forEach((list, f) => { for (const id of list) next.set(id, f); });
    world = next;
    updated = new Date();
    note = "";
  } catch (err) {
    note = String((err && err.message) || err);
  }
}

function draw() {
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#07101c";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#16283d";
  drawLand(ctx, land, w, h);
  ctx.strokeStyle = "rgba(159,208,255,0.12)";
  ctx.lineWidth = 1;
  drawGrid(ctx, w, h);

  const now = new Date();
  const gmst = gstime(now);
  const held = [0, 0, 0];
  let shown = 0;
  for (const [id, f] of world) {
    held[f]++;
    const e = byId.get(id);
    if (!e) continue;
    const pv = propagate(e.rec, now);
    if (!pv || !pv.position || typeof pv.position === "boolean") continue;
    let lat, lon;
    try {
      const g = eciToGeodetic(pv.position, gmst);
      lat = degreesLat(g.latitude);
      lon = degreesLong(g.longitude);
    } catch (err) {
      continue;
    }
    const p = project(lon, lat, w, h);
    ctx.fillStyle = css(FACTIONS[f].rgb);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
    ctx.fill();
    shown++;
  }
  const lines = ["holding: " + FACTIONS.map((f, i) => f.name + " " + held[i]).join(", ")];
  if (world.size === 0 && !note) lines.push("Nothing painted yet.");
  else lines.push(shown + " of " + world.size + " painted satellites on the map" + (updated ? "   (paint updated " + updated.toLocaleTimeString() + ")" : ""));
  if (note) lines.push(note);
  info.textContent = lines.join("\n");
}

async function start() {
  try {
    const res = await fetch("/land.json");
    land = await res.json();
  } catch (err) {
    note = "land outline: " + String((err && err.message) || err);
  }
  setInterval(draw, 1000);
  draw();
  await Promise.all([loadOrbits().catch((err) => { note = String((err && err.message) || err); }), pollWorld()]);
  setInterval(pollWorld, 15000);
  draw();
}
start();
