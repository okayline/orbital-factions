import test from "node:test";
import assert from "node:assert/strict";
import { parseCatalog, lookAll, inBeam, sweep, nearestInBeam, orbitClass } from "../public/sky.js";
import { direction } from "../public/pointing.js";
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

const sat = (i, az, el) => ({ i, name: "S" + i, az, el, dir: direction(az, el) });

test("the beam takes what is inside its half angle and nothing outside", () => {
  const aim = direction(100, 40);
  const list = [sat(1, 100, 40), sat(2, 100, 44.9), sat(3, 100, 45.1), sat(4, 280, 40), sat(5, 100, 5)];
  assert.deepEqual(inBeam(list, aim, 5).map((s) => s.i), [1, 2]);
});

test("a sideways offset counts by true angle, not by bearing: near the top a big bearing gap is a small angle", () => {
  const aim = direction(0, 88);
  const list = [sat(1, 90, 88), sat(2, 180, 88), sat(3, 0, 70)];
  assert.deepEqual(inBeam(list, aim, 5).map((s) => s.i), [1, 2]);
});

test("a sweep takes what the path touches and misses what it does not, and counts each once", () => {
  const path = [];
  for (let az = 0; az <= 90; az += 2) path.push(direction(az, 45)); // a line across the sky at height 45
  const list = [sat(1, 45, 45), sat(2, 46, 45), sat(3, 45, 70), sat(4, 200, 45), sat(5, 10, 49)];
  assert.deepEqual([...sweep(list, path, 5)].sort(), [1, 2, 5]);
});

test("an empty path or an empty sky hits nothing", () => {
  assert.equal(sweep([sat(1, 0, 45)], [], 5).size, 0);
  assert.equal(sweep([], [direction(0, 45)], 5).size, 0);
});

test("every listed satellite carries its place in the list", () => {
  const r = lookAll(parseCatalog(catalog), epoch, 21.3069, -157.8583, "CALSPHERE 2");
  for (const s of [...r.visible, r.watched]) assert.ok(s.i === 0 || s.i === 1, "index " + s.i);
});

test("nearestInBeam takes only the closest star to the middle, and none when nothing is inside", () => {
  const aim = direction(100, 40);
  const list = [sat(1, 101, 40), sat(2, 100, 40.5), sat(3, 100, 60)];
  assert.equal(nearestInBeam(list, aim, 5).i, 2);
  assert.equal(nearestInBeam([sat(3, 100, 60)], aim, 5), null);
  assert.equal(nearestInBeam([], aim, 5), null);
});

test("orbits sort by how long a lap takes: low, mid and geostationary", () => {
  const issLine1 = "1 25544U 98067A   26332.79850729  .00010000  00000+0  18000-3 0  9990";
  const entry = (name, mm) => name + "\n" + issLine1 + "\n2 25544  51.6400 120.0000 0005000 100.0000 260.0000 " + mm + " 10000\n";
  const list = parseCatalog(
    entry("LOW", "15.50000000") + entry("GPS-LIKE", " 2.00570000") + entry("GEO-LIKE", " 1.00270000") + entry("GTO-LIKE", " 2.25000000")
  );
  assert.deepEqual(list.map((e) => e.cls), ["low", "mid", "geo", "mid"]);
  assert.equal(orbitClass(list[2].rec), "geo");
  assert.deepEqual(list.map((e) => e.id), [25544, 25544, 25544, 25544]);
});
