import test from "node:test";
import assert from "node:assert/strict";
import { parseCatalog, lookAll } from "../public/sky.js";
import { propagate } from "../public/satellite/propagation.js";

// CALSPHERE 1 and 2, as they came out of /api/orbits on Nov 28, 2026 (read off a screenshot).
const L = [
  "CALSPHERE 1",
  "1 00900U 64063C   26332.79850729  .00000426  00000+0  42218-3 0  9992",
  "2 00900  90.2245  75.5991 0027815 152.5672 307.2772 13.76780110 94072",
  "CALSPHERE 2",
  "1 00902U 64063E   26332.75924940  .00000033  00000+0  35920-4 0  9994",
  "2 00902  90.2371  79.6742 0020516 108.1900  56.1129 13.52911109878518",
];
const catalog = L.join("\n") + "\n";
const epoch = new Date(Date.UTC(2026, 0, 1) + (332.79850729 - 1) * 86400000); // day 332.7985 of 2026

test("reads names and orbits, skips junk lines and a half entry", () => {
  const list = parseCatalog("No GP data found\n" + catalog + "LONELY NAME\n1 00001U ...\n");
  assert.deepEqual(list.map((e) => e.name), ["CALSPHERE 1", "CALSPHERE 2"]);
});

test("an empty or error answer gives an empty list", () => {
  assert.deepEqual(parseCatalog(""), []);
  assert.deepEqual(parseCatalog("<html>nope</html>"), []);
});

test("the computed orbit has the size its own period says", () => {
  // 13.7678011 revolutions a day fixes the orbit's size (Kepler); the library's distance from Earth's center must match.
  const rec = parseCatalog(catalog)[0].rec;
  const pv = propagate(rec, epoch);
  const r = Math.hypot(pv.position.x, pv.position.y, pv.position.z);
  const n = (13.7678011 * 2 * Math.PI) / 86400;
  const a = Math.cbrt(398600.4418 / (n * n));
  assert.ok(Math.abs(r - a) / a < 0.01, "distance " + r + " km vs " + a + " km");
});

test("looking from a point: heights are real, vectors are unit length, only above the horizon is listed", () => {
  const r = lookAll(parseCatalog(catalog), epoch, 21.3069, -157.8583);
  assert.equal(r.total, 2);
  assert.equal(r.failed, 0);
  for (const s of r.visible) {
    assert.ok(s.el > 0 && s.el <= 90, "height " + s.el);
    assert.ok(s.az >= 0 && s.az < 360, "bearing " + s.az);
    assert.ok(Math.abs(Math.hypot(...s.dir) - 1) < 1e-9, "unit length");
    assert.ok(s.range > 400 && s.range < 15000, "range " + s.range);
  }
});

test("a satellite below the horizon is listed only when watched", () => {
  const list = parseCatalog(catalog);
  const all = lookAll(list, epoch, 21.3069, -157.8583);
  const watched = lookAll(list, epoch, 21.3069, -157.8583, "CALSPHERE 2");
  assert.ok(watched.watched);
  assert.equal(watched.watched.name, "CALSPHERE 2");
  assert.equal(watched.visible.length, all.visible.length);
});

test("one satellite cannot be high in the sky in two opposite places", () => {
  const list = parseCatalog(catalog);
  const here = lookAll(list, epoch, 0, 0, "CALSPHERE 1").watched;
  const opposite = lookAll(list, epoch, 0, 180, "CALSPHERE 1").watched;
  assert.ok(!(here.el > 30 && opposite.el > 30), "heights " + here.el + " and " + opposite.el);
});
