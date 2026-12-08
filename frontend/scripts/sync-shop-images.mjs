#!/usr/bin/env node
// Copies ../data/shops/<slug>/images/* -> public/shops/<slug>/* so Next serves them at /shops/<slug>/<file>.
// Safe to run when data/shops is missing or partial (another lane generates it).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.resolve(root, process.env.MUSIKA_DATA_DIR ?? "../data/shops");
const dest = path.join(root, "public", "shops");

// manifest.json lists what is actually servable; the mock API only emits image URLs found here
// in production (public/ is fixed at build time), so pages never point at a missing file.
const writeManifest = (m) => {
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, "manifest.json"), JSON.stringify(m, null, 1) + "\n");
};

if (!fs.existsSync(src)) {
  console.log(`[sync-shops] ${path.relative(root, src)} not found; skipping (pages will show empty states).`);
  writeManifest({});
  process.exit(0);
}

const manifest = {};

let copied = 0;
let skipped = 0;
for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const imagesDir = path.join(src, entry.name, "images");
  if (!fs.existsSync(imagesDir)) continue;
  const outDir = path.join(dest, entry.name);
  fs.mkdirSync(outDir, { recursive: true });
  manifest[entry.name] = [];
  for (const file of fs.readdirSync(imagesDir)) {
    if (!/\.(webp|png|jpe?g|avif|svg)$/i.test(file)) continue;
    const from = path.join(imagesDir, file);
    const to = path.join(outDir, file);
    manifest[entry.name].push(file);
    const a = fs.statSync(from);
    if (fs.existsSync(to)) {
      const b = fs.statSync(to);
      if (b.size === a.size && b.mtimeMs >= a.mtimeMs) {
        skipped++;
        continue;
      }
    }
    fs.copyFileSync(from, to);
    copied++;
  }
}
writeManifest(manifest);
console.log(`[sync-shops] copied ${copied} image(s), ${skipped} up to date -> public/shops/`);
