import { twoline2satrec } from "./satellite/io.js";
import { propagate, gstime } from "./satellite/propagation.js";
import { eciToEcf, ecfToLookAngles, degreesToRadians, radiansToDegrees } from "./satellite/transforms.js";
import { direction } from "./pointing.js";

// How high a satellite orbits, from the time it takes to go round once:
// low up to about 2,000 km (under 128 minutes), geo about 35,786 km (one lap a day), mid is everything between and beyond.
export function orbitClass(rec) {
  const minutes = (2 * Math.PI) / rec.no;
  if (minutes < 128) return "low";
  if (minutes >= 1380 && minutes <= 1500) return "geo";
  return "mid";
}

// The orbit list is name, line 1, line 2 for each satellite. Anything else is skipped.
export function parseCatalog(text) {
  const lines = text.split("\n");
  const out = [];
  let i = 0;
  while (i + 2 < lines.length) {
    const l1 = lines[i + 1];
    const l2 = lines[i + 2];
    if (l1.startsWith("1 ") && l2.startsWith("2 ")) {
      try {
        const rec = twoline2satrec(l1.trimEnd(), l2.trimEnd());
        out.push({ name: lines[i].trim(), rec, cls: orbitClass(rec), id: Number(rec.satnum) });
      } catch (e) {
        // a bad entry is skipped
      }
      i += 3;
    } else {
      i += 1;
    }
  }
  return out;
}

// Every satellite above the horizon at `date` for someone at latDeg, lonDeg.
// `watchName` is also returned when it is below the horizon, to compare against another app.
export function lookAll(entries, date, latDeg, lonDeg, watchName) {
  const observer = { latitude: degreesToRadians(latDeg), longitude: degreesToRadians(lonDeg), height: 0 };
  const gmst = gstime(date);
  const visible = [];
  let watched = null;
  let failed = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const pv = propagate(e.rec, date);
    if (!pv || !pv.position || typeof pv.position === "boolean") {
      failed++;
      continue;
    }
    const look = ecfToLookAngles(observer, eciToEcf(pv.position, gmst));
    const el = radiansToDegrees(look.elevation);
    const isWatched = watchName !== undefined && e.name === watchName;
    if (el > 0 || isWatched) {
      const az = (radiansToDegrees(look.azimuth) + 360) % 360;
      const item = { i, name: e.name, cls: e.cls, id: e.id, az, el, range: look.rangeSat, dir: direction(az, el) };
      if (el > 0) visible.push(item);
      if (isWatched) watched = item;
    }
  }
  return { visible, watched, total: entries.length, failed };
}

// The satellites inside a cone around `aim` (a world vector), halfDeg wide on each side.
export function inBeam(visible, aim, halfDeg) {
  const c = Math.cos((halfDeg * Math.PI) / 180);
  return visible.filter((s) => s.dir[0] * aim[0] + s.dir[1] * aim[1] + s.dir[2] * aim[2] >= c);
}

// The one satellite closest to the middle of the cone, or null if none is inside it.
export function nearestInBeam(visible, aim, halfDeg) {
  let best = null;
  let bestDot = Math.cos((halfDeg * Math.PI) / 180);
  for (const s of visible) {
    const d = s.dir[0] * aim[0] + s.dir[1] * aim[1] + s.dir[2] * aim[2];
    if (d >= bestDot) { bestDot = d; best = s; }
  }
  return best;
}

// Every satellite the cone touches along a path of aim vectors, as a set of their `i`.
export function sweep(visible, aims, halfDeg) {
  const hit = new Set();
  for (const aim of aims) for (const s of inBeam(visible, aim, halfDeg)) hit.add(s.i);
  return hit;
}
