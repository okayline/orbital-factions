import test from "node:test";
import assert from "node:assert/strict";
import { FACTIONS, css, shade, lighten } from "../public/factions.js";

test("three factions with their own names and colors", () => {
  assert.equal(FACTIONS.length, 3);
  assert.equal(new Set(FACTIONS.map((f) => f.name)).size, 3);
  assert.equal(new Set(FACTIONS.map((f) => f.rgb.join(","))).size, 3);
  for (const f of FACTIONS) for (const v of f.rgb) assert.ok(v >= 0 && v <= 255);
});

test("color helpers: css text, darker and lighter", () => {
  assert.equal(css([1, 2, 3]), "rgb(1,2,3)");
  assert.equal(css([1, 2, 3], 0.5), "rgba(1,2,3,0.5)");
  assert.deepEqual(shade([100, 200, 50], 0.5), [50, 100, 25]);
  assert.deepEqual(lighten([0, 100, 255], 0.5), [128, 178, 255]);
  assert.deepEqual(shade([9, 9, 9], 0), [0, 0, 0]);
  assert.deepEqual(lighten([9, 9, 9], 1), [255, 255, 255]);
});
