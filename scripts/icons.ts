/**
 * Rasterize src/ui/icons/icon.svg into the PNG sizes the extension manifest
 * declares (16/48/128). Deterministic: same SVG in, byte-identical PNGs out
 * (resvg has no timestamps or randomness). Run with: bun run icons
 */
import { Resvg } from "@resvg/resvg-js";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const svg = readFileSync(join(root, "src/ui/icons/icon.svg"), "utf8");

for (const size of [16, 48, 128]) {
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: size },
    background: "rgba(0,0,0,0)",
  });
  const png = resvg.render().asPng();
  const out = join(root, `src/ui/icons/icon${size}.png`);
  writeFileSync(out, png);
  console.log(`icon${size}.png  ${png.length} B`);
}
