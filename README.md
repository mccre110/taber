<p align="center">
  <img src="images/icon-128.png" alt="Taber" width="96" height="96">
</p>

# Taber

Your tabs, grouped by task.

Taber is a Manifest V3 extension for Chrome and Firefox. It watches open tabs, scores which ones belong together, and files them into named tab groups while you work. Grouping runs on your machine: MiniLM title scoring for English titles, plus site and switching. No account, no Taber server.

[![Chrome Web Store](https://img.shields.io/badge/chrome%20web%20store-available-brightgreen)](https://chromewebstore.google.com/detail/taber/pcchmnanagcpncilcncnpphcpljiojii)
[![Firefox Add-ons](https://img.shields.io/badge/firefox%20add--ons-available-orange)](https://addons.mozilla.org/en-US/firefox/addon/taber-tabs/)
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

Drag a tab into or out of a group and Taber remembers that choice. It leaves the tab where you put it, including after a restart. Tabs you put together stay linked, so a later similar tab can join that group.

Settings can list sites that should stay out of grouping. Tabs on those hosts stay ungrouped. The list starts empty.

The popup lists the current window's tabs by group. From there you can search, focus or close a tab, drag a tab or a group to move it, rename a group, change a group's color, turn auto-grouping on or off, group now, ungroup Taber's groups, and open settings. Hover a tab to show a six-dot handle. The tab you are dragging fades until you drop it. Rename a group with the pencil, or double-click its title. Click the color dot to pick one of Chrome's tab-group colors; Taber keeps that color. Settings shows the installed version. **Ungroup all** removes the groups Taber made and leaves groups you made.

Keyboard shortcuts can pause or resume auto-grouping, and run **Group tabs now**. Taber ships with no default keys. Bind them on Chrome's `chrome://extensions/shortcuts` page, or on Firefox's Manage Extension Shortcuts page.

Taber also replaces the new tab page with search, most visited sites, open groups from every window, minimized groups, and recently closed tabs. You can move tabs and groups, rename a group, and change a group's color from that page too. The same hover handles, faded drag, and double-click rename work there. Settings on that page also shows the installed version.

## How grouping works

Each pair of tabs gets a weighted score:

| Signal | Weight | What it measures |
| --- | --- | --- |
| Title | 0.70 | MiniLM cosine similarity of the English title plus hostname |
| Site | 0.20 | Same host, shared URL path, or related subdomains |
| Switching | 0.10 | How often you flip between the two tabs |

When both tabs show which project they belong to, that decides half the score and the signals above share the other half. Taber finds projects in the titles and addresses of the tabs in one window, without a list of sites:

- An address and its title that both spell out `owner/name` show a repo.
- A ticket key such as `BIL-142` in both shows a ticket and its team.
- A repo and a team are one project if the repo's tabs mention that team's keys, or if the key is short for the repo's name.
- Other tabs, such as docs or a local server, join by naming the repo or a ticket.

Tickets that nothing links to a repo are only compared by title, site and switching, so they often get a group of their own.

Title vectors come from MiniLM L6 (`Xenova/all-MiniLM-L6-v2`), which runs in a hidden extension page on your device (Chrome `offscreen`, Firefox background iframe). The model reads **English titles**. Taber keeps one vector per title and hostname for the browser session, and drops a vector when no open tab still uses it. If the model cannot load, grouping falls back to keyword overlap.

Default match threshold is **0.325**. Higher values keep groups smaller and stricter. Settings let you pick a threshold from 0.3 to 0.6, a check interval from 30 to 300 seconds, and a list of sites to leave out of grouping. Defaults: auto-grouping on, interval 60 seconds, no skipped sites.

A group with tabs from several sites is named after their project if they show one. Other groups use title keywords shared by every tab in the group (up to three words). If those tabs only share a site name, the group is named after its project or else the site.

Everything stays local. See [Privacy](#privacy).

## Install

### Chrome

Add Taber from the **[Chrome Web Store](https://chromewebstore.google.com/detail/taber/pcchmnanagcpncilcncnpphcpljiojii)**, then pin it to the toolbar.

### Firefox

Add Taber from **[Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/taber-tabs/)**, then pin it from the extensions menu.

The listing currently serves **1.0.1**. GitHub releases can be newer.

To load a GitHub package, use the unsigned xpi as a temporary add-on:

1. Download `taber-firefox-<version>.xpi` from the newest [GitHub release](https://github.com/mccre110/taber/releases).
2. Open `about:debugging#/runtime/this-firefox`.
3. Choose **Load Temporary Add-on** and pick the xpi (or its `manifest.json`).

Firefox unloads a temporary add-on when you restart the browser.

### Try a prerelease in Chrome

New builds are released on GitHub first, so the store version can be older.

1. Download `taber-chrome-<version>.zip` from [GitHub releases](https://github.com/mccre110/taber/releases) and unzip it.
2. Open `chrome://extensions` and turn on Developer mode.
3. Choose **Load unpacked** and pick the unzipped folder (the one that contains `manifest.json`).
4. If you also have the store version, turn it off so only one copy groups your tabs.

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

## Chrome Web Store releases

Pushing a stable tag `vX.Y.Z` still builds the packages and attaches them to the GitHub release. After that, the Release workflow uploads the Chrome zip to the existing [Chrome Web Store item](https://chromewebstore.google.com/detail/taber/pcchmnanagcpncilcncnpphcpljiojii) and submits it for review. Google publishes the update after review passes. A stable tag `vX.Y.Z` publishes to the Chrome Web Store. Prerelease tags such as `v1.0.3-beta.1` stay on GitHub only.

The store job signs in with Workload Identity Federation. It does not use a stored service-account key. These repository variables must already be set: `CWS_PUBLISHER_ID`, `CWS_EXTENSION_ID`, `CWS_WIF_PROVIDER`, and `CWS_SERVICE_ACCOUNT`. If any is missing, the job skips with a message and the GitHub release still succeeds. The job reads the store status first and stops if the package version is not higher than the published version, or if a review is already pending.

The Chrome Web Store currently serves **1.0.3**. The next store version must be above 1.0.3.

The manual **Chrome Web Store status** workflow reads the listing without uploading.

Listing text, screenshots, and Privacy tab answers stay in the Developer Dashboard. The API only ships a new package.

## Firefox Add-ons releases

After the GitHub release, the Release workflow uploads `taber-firefox-<version>.xpi` to the existing [Firefox Add-ons listing](https://addons.mozilla.org/en-US/firefox/addon/taber-tabs/) (`taber-tabs`, GUID `taber@mccre110.github.io`) and submits it for review. A stable tag `vX.Y.Z` publishes to Firefox Add-ons. Prerelease tags stay on GitHub only.

The job signs in with the repository secret `FIREFOX_STORE_JWT`. Mozilla's API needs a JWT issuer and secret, so that one secret must contain both values as JSON `{"issuer":"...","secret":"..."}` or as two lines, issuer then secret. Store the long-lived AMO credentials: request tokens expire within five minutes. If the secret is missing, the job skips with a message and the GitHub release still succeeds. The job attaches a source zip because the Firefox package is bundled.

### Tests, lint, format

```bash
npm test
npm run lint
npm run format
```

End-to-end tests need a display and Playwright's Chromium and Firefox builds. See `package.json` for `test:e2e`, `test:e2e:chrome`, `test:e2e:firefox`, and `test:all`.

CI runs those Chrome and Firefox browser tests on every pull request and on `main`. The Release workflow runs the same suites before it packages a tagged build, so a tag cannot package or publish if Chrome or Firefox e2e fails.

`npm run bench` measures the speed and quality of the grouping. [bench/README.md](bench/README.md) explains how to compare a change with `main` and tune parameters.

`npm run tune` is meant to turn usage totals into proposed settings. Taber does not send any totals, so it only runs on made-up ones. See [tuning/README.md](tuning/README.md).

## Privacy

Taber runs in your browser. It reads tab titles, URLs, and activation history so it can group tabs. Settings, cluster state, and minimized groups stay in `chrome.storage.local` on this browser profile. Session maps, switch counts, and title vectors stay in `chrome.storage.session`. An optional setting, off by default, counts how often you correct Taber's groups. Those totals stay on this browser profile too. Developer mode, also off by default, keeps a log in `chrome.storage.session` that can include tab titles and addresses. Turning it off or closing the browser deletes the log.

The extension requests `tabs`, `tabGroups`, `storage`, `alarms`, and `offscreen` (Chrome only: a hidden page that runs the local title model so the service worker stays responsive). The new tab page also uses `search`, `sessions`, and `topSites`, and both the popup and the new tab page use `favicon`. Taber does not request host permissions.

Full policy: [PRIVACY.md](PRIVACY.md), and [privacy.html](https://mccre110.github.io/taber/privacy.html) on the landing site.

## License

Taber is open source under the [Apache License 2.0](LICENSE).
