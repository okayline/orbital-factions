import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { pointing, bearingSpread, spread } = createRequire(import.meta.url)("../public/pointing.js");

const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-6, why + ": " + a + " vs " + b);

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
