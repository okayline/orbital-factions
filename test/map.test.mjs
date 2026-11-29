import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { project } from "../public/mapview.js";

test("the map is flat: west edge left, north edge top, the middle in the middle", () => {
  assert.deepEqual(project(-180, 90, 360, 180), { x: 0, y: 0 });
  assert.deepEqual(project(180, -90, 360, 180), { x: 360, y: 180 });
  assert.deepEqual(project(0, 0, 360, 180), { x: 180, y: 90 });
  assert.deepEqual(project(-157.8583, 21.3069, 720, 360).x, ((-157.8583 + 180) / 360) * 720);
});

test("the land file is well formed: rings of whole tenths of a degree inside the world", () => {
  const rings = JSON.parse(fs.readFileSync(new URL("../public/land.json", import.meta.url), "utf8"));
  assert.ok(rings.length > 100);
  for (const r of rings) {
    assert.equal(r.length % 2, 0);
    assert.ok(r.length >= 6);
    for (let i = 0; i < r.length; i += 2) {
      assert.ok(Number.isInteger(r[i]) && r[i] >= -1800 && r[i] <= 1800);
      assert.ok(Number.isInteger(r[i + 1]) && r[i + 1] >= -900 && r[i + 1] <= 900);
    }
  }
});
