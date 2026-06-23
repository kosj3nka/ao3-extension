# AO3 Enhancer — Multi-Browser Publishing Design

**Date:** 2026-06-23
**Status:** Approved

---

## Summary

Single codebase in one public GitHub repo, targeting Chrome and Firefox with true feature parity. Both browsers receive the same features at the same time, built from the same source. Firefox mobile support is included automatically via AMO listing (content scripts work on mobile; settings/popup requires a future options page). Auto-deployment to Firefox via GitHub Actions on git tag.

---

## Repository Structure

```
ao3-extension/
├── manifest.json              ← single manifest, works on both browsers
├── build.js                   ← build script: produces both browser zips
├── .gitignore                 ← excludes dist/, node_modules, OS files
├── src/
│   ├── background/
│   ├── content/
│   └── popup/
├── pages/
├── icons/
├── data/
└── dist/                      ← gitignored, build output only
    ├── ao3e-chrome-1.0.0.zip
    └── ao3e-firefox-1.0.0.zip
```

**Branches:**
- `main` — stable releases only. Every commit here is tagged and published.
- `dev` — active development. Feature branches merge here first.
- `feature/f17-*` etc. — individual feature branches, branch off `dev`, merge back to `dev`.

---

## Manifest Strategy

One `manifest.json` with a `browser_specific_settings` block added. Chrome ignores this block entirely; Firefox requires it for AMO listing.

```json
"browser_specific_settings": {
  "gecko": {
    "id": "ao3e@gitaprojic.com",
    "strict_min_version": "109.0"
  }
}
```

- `id`: stable identifier for the extension on AMO. Email-style format is convention.
- `strict_min_version`: Firefox 109 is when MV3 support landed — this gates out older versions.

No other manifest changes needed. All existing fields are valid on both browsers.

---

## Build System

**Dependency (install once globally):**
```
npm install -g web-ext
```

**Build script (`build.js`):**
- Reads version from `manifest.json` automatically
- Produces `dist/ao3e-chrome-X.Y.Z.zip` (standard zip, excludes dev files)
- Produces `dist/ao3e-firefox-X.Y.Z.zip` via `web-ext build` (validates against Firefox rules as it packages)

**Run with:**
```
node build.js
```

**During development — testing on Firefox:**
```
web-ext run
```
Launches Firefox with the extension loaded and auto-reloads on file changes. Use alongside Chrome's Load Unpacked for side-by-side testing.

**Files excluded from both zips:**
- `build.js`
- `dist/`
- `.git/`
- `.gitignore`
- `docs/`
- `node_modules/` (if ever present)

---

## Firefox Compatibility

No code changes required. Firefox MV3 supports `chrome.*` as an alias for `browser.*`, so all 50 existing `chrome.*` calls work unchanged.

| Feature | Chrome | Firefox | Notes |
|---|---|---|---|
| `chrome.storage.*` | ✓ | ✓ | |
| `chrome.runtime.*` | ✓ | ✓ | |
| `chrome.permissions.*` | ✓ | ✓ | |
| `chrome.history.*` | ✓ | ✓ | optional_permission |
| Service worker background | ✓ | ✓ | Firefox 109+ |
| Content scripts | ✓ | ✓ | |
| `web_accessible_resources` | ✓ | ✓ | MV3 format |
| Popup (browser action) | ✓ | ✓ desktop | Not available on Firefox Android |

---

## Versioning

- **Scheme:** Semantic versioning — `MAJOR.MINOR.PATCH`
- **Both browsers share the same version number.** Features ship simultaneously to both stores.
- **Version lives in `manifest.json`** — build script reads it from there automatically.
- **Git tags mark releases:** `v1.0.0`, `v1.1.0`, etc.

Version bump process:
1. Edit `manifest.json` — increment `"version"` field
2. Commit: `git commit -m "chore: bump to 1.1.0"`
3. Tag: `git tag v1.1.0`
4. Push: `git push origin main --tags` → triggers auto-deploy

---

## GitHub Actions — Auto-Deploy

A workflow file (`.github/workflows/release.yml`) triggers when a tag matching `v*` is pushed to `main`.

**What it does:**
1. Installs web-ext
2. Runs `node build.js` to produce both zips
3. Runs `web-ext sign` to submit the Firefox zip to AMO and get a signed package back
4. Creates a GitHub Release tagged with the version, attaching both zips

**Secrets required (stored in GitHub repo settings):**
- `AMO_API_KEY` — from your Firefox developer account
- `AMO_API_SECRET` — from your Firefox developer account

Chrome users download the Chrome zip from the GitHub Release page until Chrome Web Store publishing becomes available.

When Chrome Web Store publishing is available, the workflow is extended to also submit the Chrome zip via the Chrome Web Store API (one extra step, same trigger).

---

## Firefox Mobile

Extensions listed on AMO are automatically installable on Firefox for Android (Fenix) — no extra submission or configuration needed.

**What works on mobile:**
- All content script features (F1–F14, F16) — AO3 page modifications work
- Service worker background sync
- F15 history cache (runs on the History page)

**What doesn't work:**
- The popup — Firefox Android has no toolbar, so Settings, Saved Searches, Word Replacer, and Year in Review are inaccessible

**Future fix:** An options page (`pages/options.html`) that replicates the popup UI. Firefox Android surfaces this in the extension menu. Not in initial scope — mobile users get all AO3 enhancements from launch but cannot change settings until the options page is built.

---

## New Feature Workflow

```
dev branch
  └── feature/f17-something  ← branch off dev, work here
        └── test on Chrome (Load Unpacked) + Firefox (web-ext run)
        └── merge back → dev when done
              └── when ready to release:
                    merge dev → main
                    bump version in manifest.json
                    git tag vX.Y.Z
                    git push origin main --tags
                    └── GitHub Actions auto-deploys to AMO + GitHub Release
```

Rule: **nothing goes to `main` that hasn't been tested on both browsers.**

---

## Publishing Steps — Firefox AMO (Initial Submission)

1. Create account at addons.mozilla.org
2. Click "Submit a New Add-on" → "On this site" (listed/public)
3. Upload `ao3e-firefox-1.0.0.zip`
4. Fill in: name, summary, description, categories, screenshots
5. AMO reviews the extension (usually within a few days for new submissions)
6. Once approved, generate AMO API credentials (Key + Secret) from the Developer Hub
7. Add credentials as GitHub secrets → auto-deploy is now active for all future releases

---

## Out of Scope (Initial Launch)

- Options page for Firefox mobile settings
- Chrome Web Store auto-deploy (blocked by age/country — add later)
- Automated testing / CI test suite
