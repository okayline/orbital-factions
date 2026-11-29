import test from "node:test";
import assert from "node:assert/strict";
import { pointing, bearingSpread, spread, direction, worldToDevice, toScreen } from "../public/pointing.js";

const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-6, why + ": " + a + " vs " + b);
const nearAll = (a, b, why) => a.forEach((v, i) => near(v, b[i], why + "[" + i + "]"));

test("flat on a table, screen up: the back points straight down", () => {
  near(pointing(0, 0, 0).el, -90, "height");
});

test("held upright with the back facing north", () => {
  const p = pointing(0, 90, 0);
  near(p.az, 0, "bearing");
  near(p.el, 0, "height");
});

test("held upright facing east (alpha 270) and south (alpha 180)", () => {
  near(pointing(270, 90, 0).az, 90, "east");
  near(pointing(180, 90, 0).az, 180, "south");
});

test("held up at the sky, screen facing down: the back points straight up", () => {
  near(pointing(0, 180, 0).el, 90, "height");
});

test("tipped back 45 degrees from upright, facing north", () => {
  const p = pointing(0, 135, 0);
  near(p.el, 45, "height");
  near(p.az, 0, "bearing");
});

test("a sideways tilt of the phone does not change the height when upright", () => {
  near(pointing(0, 90, 30).el, 0, "height");
});

test("bearing wobble wraps around north", () => {
  near(bearingSpread([359, 1]), 1, "across north");
  near(bearingSpread([10, 10, 10]), 0, "steady");
  near(bearingSpread([]), 0, "empty");
});

test("height wobble is half the gap", () => {
  near(spread([40, 44, 42]), 2, "gap 4");
  near(spread([]), 0, "empty");
});

test("direction: east on the horizon, straight up", () => {
  nearAll(direction(90, 0), [1, 0, 0], "east");
  nearAll(direction(0, 90), [0, 0, 1], "up");
  nearAll(direction(0, 0), [0, 1, 0], "north");
});

test("upright facing north: north is ahead, up is the top, east is the right", () => {
  nearAll(worldToDevice(0, 1, 0, 0, 90, 0), [0, 0, -1], "north");
  nearAll(worldToDevice(0, 0, 1, 0, 90, 0), [0, 1, 0], "up");
  nearAll(worldToDevice(1, 0, 0, 0, 90, 0), [1, 0, 0], "east");
});

test("whatever way the phone is held, the spot it points at is straight ahead", () => {
  for (const [a, b, g] of [[37, 123, -20], [200, 95, 10], [310, 160, 5], [0, 45, 0], [90, 100, -40]]) {
    const p = pointing(a, b, g);
    const d = direction(p.az, p.el);
    nearAll(worldToDevice(d[0], d[1], d[2], a, b, g), [0, 0, -1], "angles " + [a, b, g]);
  }
});

test("a world vector keeps its length in the phone's axes", () => {
  const d = worldToDevice(0.3, -0.5, 0.8, 123, 77, -31);
  near(Math.hypot(...d), Math.hypot(0.3, -0.5, 0.8), "length");
});

test("screen: ahead is the center, 45 degrees to the right is f to the right, behind is gone", () => {
  const f = 400;
  assert.deepEqual(toScreen([0, 0, -1], f), { x: 0, y: 0 });
  const p = toScreen([Math.SQRT1_2, 0, -Math.SQRT1_2], f);
  near(p.x, f, "x");
  near(p.y, 0, "y");
  assert.equal(toScreen([0, 0, 1], f), null);
});
