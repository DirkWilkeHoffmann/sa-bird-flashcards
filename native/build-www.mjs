// Copies the web app (the folder above) into native/www, the files the iPhone app bundles.
// Run by `npm run ios:sync`. Nothing here changes the website: it only reads the repo root.
import { cpSync, rmSync, mkdirSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const out = join(here, "www");

rmSync(out, { recursive: true, force: true });
mkdirSync(out);

// The app's own files: every .js and .html it loads, plus these folders.
const files = readdirSync(root).filter((f) => statSync(join(root, f)).isFile()
  && (/^(index|privacy|delete-account)\.html$/.test(f) || /\.js$/.test(f) || f === "styles.css" || f === "manifest.webmanifest"));
for (const f of files) cpSync(join(root, f), join(out, f));
for (const d of ["data", "icons", "stickers", "vendor"]) {
  if (existsSync(join(root, d))) cpSync(join(root, d), join(out, d), { recursive: true, filter: (src) => !/[\\/]icons[\\/]dev([\\/]|$)/.test(src) && !src.endsWith(".DS_Store") });
}
console.log(`native/www: ${files.length} files + data, icons, stickers, vendor`);
