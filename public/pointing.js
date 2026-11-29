// Phone geometry, from the browser's orientation angles (degrees).
// Compass bearing is clockwise from north; height is above the horizon (negative = below).
// World vectors are [east, north, up]; phone vectors are [right, top, out of the screen].
const D = Math.PI / 180;

// Where the back of the phone points.
export function pointing(alpha, beta, gamma) {
  const a = alpha * D, b = beta * D, g = gamma * D;
  const x = -Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g); // east
  const y = -Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g); // north
  const z = -Math.cos(b) * Math.cos(g); // up
  return {
    az: (Math.atan2(x, y) / D + 360) % 360,
    el: Math.asin(Math.max(-1, Math.min(1, z))) / D,
  };
}

// Wobble of compass bearings: the biggest distance from their circular mean, in degrees.
export function bearingSpread(list) {
  if (list.length === 0) return 0;
  let sx = 0, sy = 0;
  for (const v of list) {
    sx += Math.sin(v * D);
    sy += Math.cos(v * D);
  }
  const mean = Math.atan2(sx, sy) / D;
  let worst = 0;
  for (const v of list) {
    const d = Math.abs(((v - mean + 540) % 360) - 180);
    if (d > worst) worst = d;
  }
  return worst;
}

// Wobble of plain numbers (heights): half the gap between the smallest and the largest.
export function spread(list) {
  if (list.length === 0) return 0;
  return (Math.max(...list) - Math.min(...list)) / 2;
}

// A bearing and height as a world vector.
export function direction(azDeg, elDeg) {
  const a = azDeg * D, e = elDeg * D;
  return [Math.cos(e) * Math.sin(a), Math.cos(e) * Math.cos(a), Math.sin(e)];
}

// A world vector as seen in the phone's own axes.
export function worldToDevice(x, y, z, alpha, beta, gamma) {
  const a = alpha * D, b = beta * D, g = gamma * D;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
  const r00 = ca * cg - sa * sb * sg, r01 = -sa * cb, r02 = ca * sg + sa * sb * cg;
  const r10 = sa * cg + ca * sb * sg, r11 = ca * cb, r12 = sa * sg - ca * sb * cg;
  const r20 = -cb * sg, r21 = sb, r22 = cb * cg;
  return [
    r00 * x + r10 * y + r20 * z,
    r01 * x + r11 * y + r21 * z,
    r02 * x + r12 * y + r22 * z,
  ];
}

// A phone vector as a point on a screen seen through the back of the phone
// (x right, y up, from the center, in pixels for focal length f). Null if it is behind.
export function toScreen(d, f) {
  const depth = -d[2];
  if (depth < 0.05) return null;
  return { x: (f * d[0]) / depth, y: (f * d[1]) / depth };
}
