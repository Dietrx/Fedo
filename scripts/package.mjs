/**
 * Zips each build folder for the stores / for sharing a test build.
 *   npm run package                → release/fedo-shield-<version>-{chromium,firefox,safari}.zip   (shareable, never has keys)
 *   npm run package -- --allow-keys → private/fedo-shield-<version>-<target>-WITH-KEYS.zip       (for your own devices only)
 * A build with API keys never ends up in release/: a stale shareable zip of a keyed build is deleted, not kept.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const version = JSON.parse(readFileSync("extension/manifest.json", "utf8")).version;
// Matches both JSON ("key":"v") and what esbuild emits for the define (key: "v"), any quote style.
const KEY_PATTERN = /sk-or-[A-Za-z0-9-]{10,}|sk-[A-Za-z0-9]{20,}|["']?(?:jevApiKey|sttApiKey|visionApiKey|factCheckApiKey|detectorApiUser|detectorApiSecret)["']?\s*:\s*["'`][^"'`]+["'`]/;

for (const [target, dir] of [["chromium", "dist"], ["firefox", "dist-firefox"], ["safari", "dist-safari"]]) {
  if (!existsSync(dir)) { console.log(`skip ${target}: ${dir}/ missing (npm run build:all)`); continue; }
  const leaked = readdirSync(dir).filter((f) => f.endsWith(".js")).some((f) => KEY_PATTERN.test(readFileSync(join(dir, f), "utf8")));
  const shareable = resolve(`release/fedo-shield-${version}-${target}.zip`);
  if (leaked) {
    // Whatever happens next, release/ must not hold a zip of this keyed build (nor an older one under the same name).
    rmSync(shareable, { force: true });
    if (!process.argv.includes("--allow-keys")) {
      console.error(`✗ ${dir}/ contains an API key. Build without .env keys for a shareable zip, or pass --allow-keys for a private demo build.`);
      process.exitCode = 1;
      continue;
    }
  }
  const out = leaked ? resolve(`private/fedo-shield-${version}-${target}-WITH-KEYS.zip`) : shareable;
  mkdirSync(leaked ? "private" : "release", { recursive: true });
  rmSync(out, { force: true });
  execFileSync("zip", ["-qr", out, "."], { cwd: dir });
  console.log(leaked ? `⚠ ${out}  (contains your API key: do not share)` : `✓ ${out}`);
}
