/**
 * Builds the extension for every browser family.
 *   node scripts/build.mjs [--watch] [--analyzer=mock|jev] [--target=chromium|firefox|safari|all]
 *
 *   chromium → dist/           Chrome, Edge, Brave, Arc, Opera, Vivaldi  (default; "Load unpacked" → dist/)
 *   firefox  → dist-firefox/   Firefox 128+                              (about:debugging → "Load Temporary Add-on" → manifest.json)
 *   safari   → dist-safari/    Safari 17+ (macOS/iOS) via Xcode's safari-web-extension-converter (see docs/INSTALL.md)
 *
 * The code is the same for all targets; only the manifest differs (Firefox wants background.scripts and a gecko id).
 */
import * as esbuild from "esbuild";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { analyzerConfigFrom, loadEnv } from "./env.mjs";

const args = process.argv.slice(2);
const watch = args.includes("--watch");
const env = loadEnv();
const mode = args.find((a) => a.startsWith("--analyzer="))?.split("=")[1] ?? env.FEDO_ANALYZER ?? "mock";
const targetArg = args.find((a) => a.startsWith("--target="))?.split("=")[1] ?? "chromium";
const TARGETS = targetArg === "all" ? ["chromium", "firefox", "safari"] : targetArg.split(",");

const config = analyzerConfigFrom(env, mode);

/** API origins the background may call. Never "every site": content scripts get their sites from `content_scripts`. */
const apiOrigins = () => {
  const urls = [config.jevApiUrl, config.sttApiUrl, config.visionApiUrl, config.factCheckApiUrl].filter(Boolean);
  if (config.detectorApiUser) urls.push("https://api.sightengine.com/");
  return [...new Set(urls.map((u) => new URL(u).origin + "/*"))];
};

const OUT = { chromium: "dist", firefox: "dist-firefox", safari: "dist-safari" };
const ESBUILD_TARGET = { chromium: "chrome120", firefox: "firefox128", safari: "safari17" };

/**
 * Built-in news sites: the page script runs there without a click (feature "News sites, automatically"). The list has ONE
 * home, scraper/platforms/news-hosts.json, which the scraper reads too (`isNewsHost`); extension/manifest.json stays as it is.
 */
const newsMatches = () => {
  const hosts = JSON.parse(readFileSync("scraper/platforms/news-hosts.json", "utf8"));
  if (!Array.isArray(hosts) || hosts.some((h) => typeof h !== "string" || !/^[a-z0-9.-]+$/.test(h))) throw new Error("scraper/platforms/news-hosts.json must be a list of plain host names");
  return hosts.map((host) => `https://${host}/*`);
};

function manifestFor(target) {
  const m = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
  m.host_permissions = apiOrigins();
  // content_scripts[1] = content.js (index 0 is the MAIN-world script of the feeds: news sites do not get it)
  const pageScript = m.content_scripts[1];
  if (!pageScript?.js?.includes("content.js")) throw new Error("extension/manifest.json: content_scripts[1] is expected to be the content.js entry");
  const add = (list, more) => [...new Set([...list, ...more])];
  pageScript.matches = add(pageScript.matches, newsMatches());
  m.web_accessible_resources[0].matches = add(m.web_accessible_resources[0].matches, newsMatches());
  if (target === "firefox") {
    // Firefox MV3 has no background service worker: same file as an event-page module script.
    m.background = { scripts: ["background.js"], type: "module" };
    m.browser_specific_settings = {
      gecko: {
        id: "fedo-shield@fedo.app",
        // content_scripts "world": "MAIN" needs 128+
        strict_min_version: "128.0",
        data_collection_permissions: { required: ["none"], optional: ["websiteContent"] },
      },
    };
  }
  if (target === "safari") {
    // Safari does not know these keys; the converter warns but they are harmless. Kept identical otherwise.
    delete m.minimum_chrome_version;
  }
  return m;
}

function buildsFor(target) {
  const out = OUT[target];
  const common = {
    bundle: true,
    target: ESBUILD_TARGET[target],
    sourcemap: target === "chromium" ? "inline" : false,
    logLevel: "info",
    define: {
      __FEDO_CONFIG__: JSON.stringify(config),
      __FEDO_TARGET__: JSON.stringify(target),
      // Firefox: `chrome.*` is the callback-style porting aid there; the code awaits promises → use `browser.*`.
      ...(target === "firefox" ? { chrome: "browser" } : {}),
    },
  };
  return [
    { ...common, entryPoints: ["extension/src/background.ts"], outfile: `${out}/background.js`, format: "esm" },
    { ...common, entryPoints: ["extension/src/content.ts"], outfile: `${out}/content.js`, format: "iife" },
    // scraper's MAIN-world script (page world, see extension/manifest.json content_scripts[0])
    { ...common, entryPoints: ["scraper/main-world.ts"], outfile: `${out}/main-world.js`, format: "iife" },
    { ...common, entryPoints: ["ui/popup/popup.ts"], outfile: `${out}/popup.js`, format: "iife" },
    { ...common, entryPoints: ["ui/dashboard/dashboard.ts"], outfile: `${out}/dashboard.js`, format: "iife" },
    // Contra: the tools page ("Fact-check a link", "Check a picture")
    { ...common, entryPoints: ["ui/tools/tools.ts"], outfile: `${out}/tools.js`, format: "iife" },
  ];
}

function prepare(target) {
  const out = OUT[target];
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  writeFileSync(`${out}/manifest.json`, JSON.stringify(manifestFor(target), null, 2));
  cpSync("ui/popup/popup.html", `${out}/popup.html`);
  cpSync("ui/dashboard/dashboard.html", `${out}/dashboard.html`);
  cpSync("ui/tools/tools.html", `${out}/tools.html`);
  cpSync("extension/icons", `${out}/icons`, { recursive: true });
  // store name + description per language (manifest "__MSG_…__", default_locale "en")
  cpSync("extension/_locales", `${out}/_locales`, { recursive: true });
}

const on = (v) => (v ? "on" : "off");
console.log(
  `[fedo] targets: ${TARGETS.join(", ")} · analyzer: ${config.mode} · speech: ${on(config.sttApiUrl)} · pictures: ${on(config.visionApiUrl || config.sttApiUrl)}` +
    ` · fact-check: ${on(config.factCheckApiUrl)} · AI-image detector: ${on(config.detectorApiUser)}`,
);
if (config.jevApiKey || config.sttApiKey || config.factCheckApiKey) console.log("[fedo] API keys are compiled into the build folders: never share or upload them.");

for (const target of TARGETS) {
  if (!OUT[target]) throw new Error(`unknown target "${target}" (chromium | firefox | safari | all)`);
  prepare(target);
  const builds = buildsFor(target);
  if (watch) {
    for (const b of builds) await (await esbuild.context(b)).watch();
  } else {
    await Promise.all(builds.map((b) => esbuild.build(b)));
  }
}
if (watch) console.log("[fedo] watching… reload the extension after changes");
