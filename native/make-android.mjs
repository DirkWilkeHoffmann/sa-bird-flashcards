// Makes the Android app (a Trusted Web Activity: sabirds.co.za in full-screen Chrome) in native/android.
// Run: node make-android.mjs   Then build:  ./build-android.sh
// Nothing in the website changes. The app opens the live site, so web releases reach it at once.
import { TwaManifest, TwaGenerator, ConsoleLog } from "@bubblewrap/core";
import { readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "android");
const keystore = join(homedir(), ".sabirds-keys", "sabirds-upload.keystore");
const web = JSON.parse(readFileSync(join(here, "..", "manifest.webmanifest"), "utf8"));
const SITE = "https://sabirds.co.za";

const manifest = TwaManifest.fromWebManifestJson(new URL(`${SITE}/manifest.webmanifest`), web);
Object.assign(manifest, {
  packageId: "za.co.sabirds.app",
  host: "sabirds.co.za",
  name: "SA Birds: Bird Flashcards",
  launcherName: "SA Birds",
  startUrl: "/",
  iconUrl: `${SITE}/icons/icon-512.png`,
  maskableIconUrl: `${SITE}/icons/icon-maskable-512.png`,
  enableNotifications: true,          // the website's quiz notifications are web push; Chrome shows them
  appVersionCode: 1,
  appVersionName: "1.0.0",
  fallbackType: "customtabs",
  orientation: "portrait",
  signingKey: { path: keystore, alias: "sabirds" },
  generatorApp: "sabirds make-android.mjs",
});
const problem = manifest.validate();
if (problem) throw new Error(problem);

if (existsSync(out)) rmSync(out, { recursive: true, force: true });
await new TwaGenerator().createTwaProject(out, manifest, new ConsoleLog("android"));
await manifest.saveToFile(join(out, "twa-manifest.json"));
console.log("android project made in", out);
