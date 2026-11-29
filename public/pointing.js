// Where the back of the phone points, from the browser's orientation angles (degrees).
// Compass bearing is clockwise from north; height is above the horizon (negative = below).
(function (root) {
  var D = Math.PI / 180;

  function pointing(alpha, beta, gamma) {
    var a = alpha * D, b = beta * D, g = gamma * D;
    var x = -Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g); // east
    var y = -Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g); // north
    var z = -Math.cos(b) * Math.cos(g); // up
    return {
      az: (Math.atan2(x, y) / D + 360) % 360,
      el: Math.asin(Math.max(-1, Math.min(1, z))) / D,
    };
  }

  // Wobble of compass bearings: the biggest distance from their circular mean, in degrees.
  function bearingSpread(list) {
    if (list.length === 0) return 0;
    var sx = 0, sy = 0, i;
    for (i = 0; i < list.length; i++) {
      sx += Math.sin(list[i] * D);
      sy += Math.cos(list[i] * D);
    }
    var mean = Math.atan2(sx, sy) / D;
    var worst = 0;
    for (i = 0; i < list.length; i++) {
      var d = Math.abs(((list[i] - mean + 540) % 360) - 180);
      if (d > worst) worst = d;
    }
    return worst;
  }

  // Wobble of plain numbers (heights): half the gap between the smallest and the largest.
  function spread(list) {
    if (list.length === 0) return 0;
    return (Math.max.apply(null, list) - Math.min.apply(null, list)) / 2;
  }

  var api = { pointing: pointing, bearingSpread: bearingSpread, spread: spread };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Pointing = api;
})(typeof window !== "undefined" ? window : globalThis);
