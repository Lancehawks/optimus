// Renders every app icon from the Optimus mark (src/components/brand/OptimusLogo.js):
// the installable web app's icons and the Android app's launcher, adaptive,
// splash and notification icons. Run with `node scripts/generate-app-icons.mjs`.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "..");
const CANVAS = "#f4f3f0";
const INK = "#1a1917";
const ACCENT = "#3346d3";

// The mark in its own 32-unit space; its drawn extent is about 28 units wide,
// centred near (16, 16.25).
function markSvg(size, { fraction, background = null, ring = INK, dot = ACCENT }) {
  const scale = (size * fraction) / 28;
  const offsetX = size / 2 - 16 * scale;
  const offsetY = size / 2 - 16.25 * scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  ${background ? `<rect width="${size}" height="${size}" fill="${background}"/>` : ""}
  ${fraction > 0 ? `<g transform="translate(${offsetX} ${offsetY}) scale(${scale})">
    <circle cx="14" cy="15.5" r="10.25" fill="none" stroke="${ring}" stroke-width="3.5"/>
    <circle cx="27.25" cy="26.25" r="2.75" fill="${dot}"/>
  </g>` : ""}
</svg>`;
}

const outputs = [
  // Installable web app (manifest + iOS home screen).
  ["public/icons/icon-192.png", 192, { fraction: 0.6, background: CANVAS }],
  ["public/icons/icon-512.png", 512, { fraction: 0.6, background: CANVAS }],
  // Maskable icons are cropped to a circle of 80% diameter.
  ["public/icons/maskable-512.png", 512, { fraction: 0.46, background: CANVAS }],
  ["src/app/apple-icon.png", 180, { fraction: 0.6, background: CANVAS }],
  // Monochrome badge Android shows in the status bar for web pushes.
  ["public/icons/badge-96.png", 96, { fraction: 0.8, ring: "#ffffff", dot: "#ffffff" }],
  // Android app (Expo).
  ["mobile/assets/icon.png", 1024, { fraction: 0.6, background: CANVAS }],
  ["mobile/assets/favicon.png", 48, { fraction: 0.8, background: CANVAS }],
  // Adaptive icon layers: launchers crop the foreground to its central 66%,
  // and themed (Material You) icons tint the monochrome layer.
  ["mobile/assets/android-icon-foreground.png", 1024, { fraction: 0.42 }],
  ["mobile/assets/android-icon-background.png", 1024, { fraction: 0, background: CANVAS }],
  ["mobile/assets/android-icon-monochrome.png", 1024, { fraction: 0.42, ring: "#000000", dot: "#000000" }],
  ["mobile/assets/splash-icon.png", 1024, { fraction: 0.9 }],
  ["mobile/assets/notification-icon.png", 96, { fraction: 0.8, ring: "#ffffff", dot: "#ffffff" }],
];

for (const [relativePath, size, options] of outputs) {
  const target = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  await sharp(Buffer.from(markSvg(size, options))).png().toFile(target);
  console.log(`wrote ${relativePath}`);
}
