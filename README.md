# Taber

Taber is a Manifest V3 browser extension that groups open tabs into tasks. It watches tab titles, URLs, creation times, and switching patterns, then applies Chrome tab groups so related work stays together.

The packaged extension name, popup title, and npm package name are **Taber**.

Grouping runs in the background. The popup lists the window's tabs by group, with search, and has the regroup, pause, ungroup, and settings controls.

## What it does

On startup, and then on a timer, Taber:

1. Collects open tabs that have an id, URL, and title.
2. Scores every pair of tabs for similarity.
3. Clusters tabs whose scores meet the similarity threshold.
4. Creates or updates Chrome tab groups for clusters with two or more tabs.
5. Saves cluster state in `chrome.storage.local`.

Single-tab clusters stay ungrouped. Tabs the user manually adds to a group, or removes from a group, are respected until that tab is closed.

### Similarity

Each pair gets a weighted score from four signals:

| Signal | Default weight | What it measures |
| --- | --- | --- |
| Temporal | 0.00 | How close the tabs were created. Score is `exp(-gap / window)` with a 3-minute window. Kept for the score breakdown; MiniLM grouping does not weight it. |
| Domain | 0.20 | Same host, shared URL path, or related subdomains. |
| Title | 0.70 | MiniLM cosine similarity of the title plus hostname. English titles only. |
| Switch | 0.10 | How often the user switches between the two tabs. Five or more switches scores 1.0. |

Title vectors come from MiniLM L6, which runs inside the extension. Taber stores one vector per title and hostname for the browser session, and drops a vector when no open tab still uses it. If the model cannot load, grouping falls back to keyword overlap.

Default clustering threshold is **0.325**. Higher values keep groups smaller and stricter.

Group names use title keywords shared by every tab in the cluster (up to three words). If those tabs only share a site name, the group is named after the site. Colors are chosen from Chrome’s tab-group palette.

### Popup

Open the extension icon to:

- See the current window's tabs, listed under their tab groups
- Search tabs by title or URL, and press Enter to go to the first match
- Click a tab to focus it, or close it from the list
- **Auto-grouping** — turn automatic grouping on or off
- **Group tabs now** — cluster immediately, even while auto-grouping is off
- **Ungroup all** — remove the tab groups in every window, after a confirmation prompt
- **Settings** (gear icon) — set the match threshold (0.3–0.6) and how often Taber checks for new groups (30–300 seconds)

The popup follows the system's light or dark theme.

Defaults: auto-grouping on, threshold `0.325`, interval `60` seconds.

### New tab page

Taber replaces Chrome's new tab page with one that shows:

- A search box for the web (using the browser's default search engine) and open tabs. Press `/` to focus it once the page has focus.
- Your most visited sites
- Tab groups and other open tabs from every window, most recently used first
- Minimized groups, which stay saved until you reopen or delete them
- Recently closed tabs and windows

Each open group has two controls. The arrow collapses it, both here and in the tab strip. The minus button minimizes it: its tabs close and Taber keeps the group so you can reopen it later. A group of two or more tabs that you close in Chrome is kept too, up to the 20 most recent. Chrome's own saved groups can't be read by extensions, so groups closed before Taber was watching don't appear. Reopening loads each page again, so unsaved input is lost.

Choosing an open or recently closed tab closes the new tab page you came from.

### Permissions and data

The extension requests `tabs`, `tabGroups`, `storage`, and `alarms`. The new tab page adds `search`, `sessions` (recently closed tabs), `topSites` (most visited sites), and `favicon`. It does not request host permissions. Grouping uses tab titles, URLs, and activation history. Settings, cluster state, and minimized groups stay in `chrome.storage.local` on the local browser profile. Session maps and switch counts stay in `chrome.storage.session`. See [PRIVACY.md](PRIVACY.md).

## Requirements

- Node.js 18 or newer (the devcontainer uses Node 22)
- npm
- Chrome or Chromium for the default build
- For end-to-end tests: a display (headed browser) and Playwright’s Chromium and Firefox builds

## Install

```bash
git clone https://github.com/mccre110/taber.git
cd taber
npm ci
```

`npm install` also works if you are changing dependencies.

## Develop

Start a Chrome session with the extension loaded:

```bash
npm run dev
```

Firefox development build:

```bash
npm run dev-firefox
```

`npm start` is an alias for the Extension.js start command.

## Build

```bash
npm run build
```

This writes an unpacked Chrome extension to `dist/chrome`. The first build downloads the English MiniLM model and ONNX WASM runtime into `public/`. Load that folder from `chrome://extensions` with Developer mode enabled (**Load unpacked**).

A Firefox production build writes to `dist/firefox`:

```bash
npm run build:firefox
```

Zip packages for sideloading:

```bash
npm run package
```

That writes `release-assets/taber-chrome-<version>.zip` and `release-assets/taber-firefox-<version>.xpi`.

## Release

`.github/workflows/release.yml` builds those packages and attaches them to a GitHub release. It does not publish to the Chrome Web Store or Firefox Add-ons.

Cut a release in either way:

1. Push a version tag: `git tag v1.0.0 && git push origin v1.0.0`
2. Or publish a GitHub release for an existing version tag

The workflow checks out that tag, runs unit tests, stamps the tag version into the built manifests, packages Chrome and Firefox, and uploads:

- `taber-chrome-<version>.zip`
- `taber-firefox-<version>.xpi`

If the tag was pushed without a GitHub release, the workflow creates one. Tags with a hyphen (`v1.0.0-rc.1`) are marked as prereleases.

## Tests

Unit tests use Jest and jsdom. They cover the background observer, similarity, clustering, group manager, storage, message handlers, and popup controls.

```bash
npm test
npm run test:watch
npm run test:coverage
```

End-to-end tests build the extension first, then launch a headed browser:

```bash
npx playwright install chromium firefox

npm run test:e2e              # Jest e2e (settings persistence)
npm run test:e2e:chrome       # Playwright, Chromium
npm run test:e2e:firefox      # Playwright, Firefox
npm run test:e2e:playwright   # Playwright, both browsers
npm run test:e2e:all          # Jest e2e, then Playwright
npm run test:all              # unit tests, then all e2e
```

Playwright specs live in `e2e/playwright`. The Jest e2e file is `e2e/settings-persistence.e2e.test.ts`.

## Lint and format

```bash
npm run lint
npm run lint:fix
npm run format
npm run format:check
```

## Project layout

```
manifest.json              Extension manifest
popup.html                 Popup document
src/popup.tsx              React popup entry
src/App.tsx                Popup UI
newtab.html                New tab document
src/newtab.tsx             New tab entry
src/newtab/                New tab UI
src/components/            Controls, settings, tab list
src/components/ui/         shadcn/ui components
globals.css                shadcn/ui theme shared by extension pages
src/background/index.ts    Background worker, timer, messages
src/background/observer.ts Tab event log and switch history
src/background/similarity.ts
src/background/clustering.ts
src/background/groupManager.ts
src/background/storage.ts
e2e/                       End-to-end tests
site/                      Landing page
demo/                      Demo video and screenshot capture
```

`milestone1.md` describes the original MVP. `milestone2.md` describes planned later work.

## License and privacy

Taber is licensed under the [Apache License 2.0](LICENSE). The privacy policy is in [PRIVACY.md](PRIVACY.md). After the landing page is published, the same policy is at `privacy.html` on the GitHub Pages site.

## Landing page

`site` holds the landing page, a separate Vite app built with React, Tailwind, and shadcn/ui. Its live demo imports the grouping code from `src/background` and scores titles with vectors saved from the extension, so the page never loads the model.

```bash
cd site
npm ci
npm run dev
```

Links, the demo video, and screenshots are set in `site/src/site.ts`, and the media files are in `site/public/media`. [`demo/README.md`](demo/README.md) explains how to render the video and capture the screenshots again. The privacy policy page is `site/public/privacy.html`.

`.github/workflows/pages.yml` publishes the page when changes to it reach `main`. In the repository settings, set **Pages > Source** to **GitHub Actions** first.

## Dev container

`.devcontainer` provides Node 22, Chromium, Firefox, and a headed XFCE desktop over noVNC. See [`.devcontainer/README.md`](.devcontainer/README.md).
