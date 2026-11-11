// Makes the small copies of the logo used by the UI.
// Resize only: no recolor, crop or redraw. public/logo.png stays the original.
// Run from frontend/: node scripts/resize-logo.mjs
import sharp from "sharp";

for (const size of [256, 512]) {
  const info = await sharp("public/logo.png")
    .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(`public/logo-${size}.png`);
  console.log(`public/logo-${size}.png`, `${info.width}x${info.height}`, `${info.size} bytes`);
}
