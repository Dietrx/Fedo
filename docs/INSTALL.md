# Installing Contra in any browser

One codebase, three builds. Run once:

```bash
npm install
cp .env.example .env        # then paste your OPENROUTER_API_KEY or OPENAI_API_KEY into .env (optional: Sightengine keys)
npm run build:all           # → dist/ (Chromium) · dist-firefox/ · dist-safari/
```

Without a key everything still works in **Local** mode (rule engine inside the browser, nothing is sent anywhere).
With a key, choose **Cloud** in the Contra popup (gear → Analysis) to get the language models, speech, pictures, AI-media hints and
fact-checks.

> The build folders contain your API key. Never share them or upload them to a store. `npm run package` refuses to
> zip a build that contains a key.

| Browser | Build folder | How to load it |
|---|---|---|
| **Chrome** | `dist/` | `chrome://extensions` → Developer mode (top right) → **Load unpacked** → choose `dist/` |
| **Edge** | `dist/` | `edge://extensions` → Developer mode (left) → **Load unpacked** → `dist/` |
| **Brave** | `dist/` | `brave://extensions` → Developer mode → **Load unpacked** → `dist/` |
| **Arc** | `dist/` | `arc://extensions` → Developer mode → **Load unpacked** → `dist/` |
| **Opera** | `dist/` | `opera://extensions` → Developer mode → **Load unpacked** → `dist/` |
| **Vivaldi** | `dist/` | `vivaldi://extensions` → Developer mode → **Load unpacked** → `dist/` |
| **Firefox 128+** | `dist-firefox/` | `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → pick `dist-firefox/manifest.json` (stays until Firefox restarts; a permanent install needs a signed build from addons.mozilla.org) |
| **Safari 17+ (macOS)** | `dist-safari/` | needs Xcode: `xcrun safari-web-extension-converter dist-safari --app-name "Contra" --macos-only`, open the project, ▶ Run, then Safari → Settings → Advanced → "Show features for web developers", Develop → **Allow unsigned extensions**, enable Contra in Settings → Extensions |

After every rebuild: reload the extension (↻ on the extensions page) **and** reload the tab.

## What runs where

| Site | Status |
|---|---|
| X / Twitter | stable |
| TikTok | experimental |
| Reddit | on by default (switch in the popup) |
| Facebook, Instagram | experimental, off by default (switch in the popup) |
| www.thesun.co.uk | runs by itself (teaser cards and articles) |
| Any other page (news sites, blogs) | only when you click **Check this page** in the popup |
| Text you mark on any page | right-click → **Check with Contra** (fact-check, Cloud mode) |

## Known limits per browser

- **Firefox:** temporary add-ons are removed when Firefox restarts. Video audio uses `mozCaptureStream`.
- **Safari:** the MAIN-world script that reads X's and TikTok's own data (`content_scripts` `"world": "MAIN"`) is not
  supported the same way, so on X/TikTok Safari falls back to reading the page (long posts may be truncated).
  Requires Xcode to build; not tested in this repository yet.
- **Mobile:** feeds in the native TikTok/Instagram/X apps cannot be read by any extension. Safari on iOS can run the
  Safari build on the mobile web versions (via the Xcode project, iOS target).

## Sharing a build without your key

```bash
mv .env .env.off && npm run package && mv .env.off .env   # → release/*.zip, Local mode only
```
