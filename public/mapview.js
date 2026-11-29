// Drawing helpers for the world map page (a flat map: longitude across, latitude down).

// Where a place goes on a canvas of w by h pixels.
export function project(lonDeg, latDeg, w, h) {
  return { x: ((lonDeg + 180) / 360) * w, y: ((90 - latDeg) / 180) * h };
}

// Land from land.json: rings of [lon, lat, lon, lat, ...] in tenths of a degree, filled with the even-odd rule so holes stay open.
export function drawLand(ctx, rings, w, h) {
  ctx.beginPath();
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 2) {
      const p = project(ring[i] / 10, ring[i + 1] / 10, w, h);
      if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
  }
  ctx.fill("evenodd");
}

// Lines every 30 degrees.
export function drawGrid(ctx, w, h) {
  ctx.beginPath();
  for (let lon = -150; lon <= 150; lon += 30) { const p = project(lon, 0, w, h); ctx.moveTo(p.x, 0); ctx.lineTo(p.x, h); }
  for (let lat = -60; lat <= 60; lat += 30) { const p = project(0, lat, w, h); ctx.moveTo(0, p.y); ctx.lineTo(w, p.y); }
  ctx.stroke();
}
