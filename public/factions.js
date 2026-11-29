// The three factions and their colors. The faction is picked each visit and held only in page memory.
export const FACTIONS = [
  { name: "Red", rgb: [255, 90, 90] },
  { name: "Blue", rgb: [77, 163, 255] },
  { name: "Green", rgb: [70, 211, 122] },
];

export function css(rgb, alpha = 1) {
  return alpha === 1 ? "rgb(" + rgb.join(",") + ")" : "rgba(" + rgb.join(",") + "," + alpha + ")";
}

// f of the way to black (0.35 gives the flat dark color for a swept line).
export function shade(rgb, f) { return rgb.map((v) => Math.round(v * f)); }

// f of the way to white.
export function lighten(rgb, f) { return rgb.map((v) => Math.round(v + (255 - v) * f)); }
