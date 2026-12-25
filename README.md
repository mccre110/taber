<p align="center">
  <img src="images/icon-128.png" alt="Taber" width="96" height="96">
</p>

# Taber

Your tabs, grouped by task.

Taber is a Manifest V3 extension for Chrome and Firefox. It watches open tabs, scores which ones belong together, and files them into named tab groups while you work. Grouping runs on your machine: MiniLM title scoring for English titles, plus site and switching. No account, no Taber server.

[![CI](https://github.com/mccre110/taber/actions/workflows/ci.yml/badge.svg)](https://github.com/mccre110/taber/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/mccre110/taber)](LICENSE)
[![Release](https://img.shields.io/github/v/release/mccre110/taber?include_prereleases)](https://github.com/mccre110/taber/releases)

Landing page: [mccre110.github.io/taber](https://mccre110.github.io/taber/)

<table>
  <tr>
    <td width="33%" valign="top">
      <img src="site/public/media/tab-strip.webp" alt="Grouped tab strip">
      <br>
      <sub>Grouped tab strip</sub>
    </td>
    <td width="33%" valign="top">
      <img src="site/public/media/popup.webp" alt="Taber popup">
      <br>
      <sub>Popup</sub>
    </td>
    <td width="33%" valign="top">
      <img src="site/public/media/settings.webp" alt="Taber settings">
      <br>
      <sub>Settings</sub>
    </td>
  </tr>
</table>

## What it does

On startup, and then on a timer, Taber scores every pair of open tabs, clusters the ones that match well enough, and creates or updates tab groups for clusters with two or more tabs. A tab on its own stays ungrouped.

Drag a tab into or out of a group and Taber leaves that tab where you put it until you close it.

The popup lists the current window's tabs by group. From there you can search, focus or close a tab, turn auto-grouping on or off, group now, ungroup everything, and open settings.

Taber also replaces the new tab page with search, most visited sites, open groups from every window, minimized groups, and recently closed tabs.

## How grouping works

Each pair of tabs gets a weighted score:

| Signal | Weight | What it measures |
| --- | --- | --- |
| Title | 0.70 | MiniLM cosine similarity of the English title plus hostname |
| Site | 0.20 | Same host, shared URL path, or related subdomains |
| Switching | 0.10 | How often you flip between the two tabs |

Title vectors come from MiniLM L6 (`Xenova/all-MiniLM-L6-v2`), which runs in a hidden extension page on your device (Chrome `offscreen`, Firefox background iframe). The model reads **English titles**. Taber keeps one vector per title and hostname for the browser session, and drops a vector when no open tab still uses it. If the model cannot load, grouping falls back to keyword overlap.

Default match threshold is **0.325**. Higher values keep groups smaller and stricter. Settings let you pick a threshold from 0.3 to 0.6, and a check interval from 30 to 300 seconds. Defaults: auto-grouping on, interval 60 seconds.

Group names use title keywords shared by every tab in the cluster (up to three words). If those tabs only share a site name, the group is named after the site.

Everything stays local. See [Privacy](#privacy).

## Install

Grab the **v1.0.0-beta.1** prerelease packages:

**[github.com/mccre110/taber/releases/tag/v1.0.0-beta.1](https://github.com/mccre110/taber/releases/tag/v1.0.0-beta.1)**

- Chrome: [`taber-chrome-1.0.0-beta.1.zip`](https://github.com/mccre110/taber/releases/download/v1.0.0-beta.1/taber-chrome-1.0.0-beta.1.zip)
- Firefox: [`taber-firefox-1.0.0-beta.1.xpi`](https://github.com/mccre110/taber/releases/download/v1.0.0-beta.1/taber-firefox-1.0.0-beta.1.xpi)

### Chrome

1. Download the Chrome zip and unzip it.
2. Open `chrome://extensions` and turn on Developer mode.
3. Choose **Load unpacked** and pick the unzipped folder (the one that contains `manifest.json`).
4. Pin Taber to the toolbar.

### Firefox

The Firefox package is unsigned. Load it as a temporary add-on:

1. Download the Firefox xpi.
2. Open `about:debugging#/runtime/this-firefox`.
3. Choose **Load Temporary Add-on** and pick the xpi (or its `manifest.json`).

Firefox unloads a temporary add-on when you restart the browser.

## Build from source

You need Git, npm, and Node.js 22 or newer.

```bash
git clone https://github.com/mccre110/taber.git
cd taber
npm ci
npm run build
```

`npm ci` installs the extension, the landing page in `site/`, and the demo in `demo/`. Build the landing page with `npm run build --workspace=taber-site`.

The first build downloads the English MiniLM model and ONNX WASM runtime into `public/`. Chrome output lands in `dist/chrome`. Load that folder from `chrome://extensions` with Developer mode on.

Firefox production build:

```bash
npm run build:firefox
```

That writes `dist/firefox`.

Live reload while you hack:

```bash
npm run dev            # Chrome
npm run dev-firefox    # Firefox
```

Zip packages for sideloading:

```bash
npm run package
```

That writes `release-assets/taber-chrome-<version>.zip` and `release-assets/taber-firefox-<version>.xpi`.

### Tests, lint, format

```bash
npm test
npm run lint
npm run format
```

End-to-end tests need a display and Playwright's Chromium and Firefox builds. See `package.json` for `test:e2e`, `test:e2e:chrome`, `test:e2e:firefox`, and `test:all`.

`npm run bench` measures the speed and quality of the grouping. [bench/README.md](bench/README.md) explains how to compare a change with `main` and tune parameters.

`npm run tune` is meant to turn usage totals into proposed settings. Taber does not send any totals, so it only runs on made-up ones. See [tuning/README.md](tuning/README.md).

## Privacy

Taber runs in your browser. It reads tab titles, URLs, and activation history so it can group tabs. Settings, cluster state, and minimized groups stay in `chrome.storage.local` on this browser profile. Session maps, switch counts, and title vectors stay in `chrome.storage.session`. An optional setting, off by default, counts how often you correct Taber's groups. Those totals stay on this browser profile too.

The extension requests `tabs`, `tabGroups`, `storage`, `alarms`, and `offscreen` (Chrome only: a hidden page that runs the local title model so the service worker stays responsive). The new tab page also uses `search`, `sessions`, `topSites`, and `favicon`. Taber does not request host permissions.

Full policy: [PRIVACY.md](PRIVACY.md), and [privacy.html](https://mccre110.github.io/taber/privacy.html) on the landing site.

## License

Taber is open source under the [Apache License 2.0](LICENSE).
