import { twoline2satrec } from "./satellite/io.js";
import { propagate, gstime } from "./satellite/propagation.js";
import { eciToEcf, ecfToLookAngles, degreesToRadians, radiansToDegrees } from "./satellite/transforms.js";
import { direction } from "./pointing.js";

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
        out.push({ name: lines[i].trim(), rec: twoline2satrec(l1.trimEnd(), l2.trimEnd()) });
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
  for (const e of entries) {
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
      const item = { name: e.name, az, el, range: look.rangeSat, dir: direction(az, el) };
      if (el > 0) visible.push(item);
      if (isWatched) watched = item;
    }
  }
  return { visible, watched, total: entries.length, failed };
}
