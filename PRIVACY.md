# Taber privacy policy

Last updated: 2026-12-27

Taber is a browser extension that groups open tabs into named tasks and replaces the new tab page. This policy describes what the extension reads, what it stores, and where that data stays.

## Summary

Taber runs entirely in your browser. It has no account and no Taber server. An optional setting, off by default, counts how often you correct Taber's groups. Those totals stay on your device. Developer mode, also off by default, keeps a log of what Taber does, so you can see why tabs were or were not grouped. The log stays on your device. Taber groups open tabs using titles, sites, and how you switch between them. Tab titles, URLs, and grouping state are used on the device. They are not sold, shared, or uploaded by Taber.

## What Taber reads

To group tabs, Taber uses the `tabs` permission to read, for open tabs:

- Tab id, window id, and pinned state
- Page title
- Page URL
- When a tab is created, activated, updated, or closed

Taber also uses:

- `tabGroups` to create, rename, color, and remove Chrome or Firefox tab groups
- `storage` to keep settings, grouping state, saved groups, optional usage totals, and the optional developer log in the browser profile
- `alarms` to run grouping on the interval you choose
- `offscreen` (Chrome) to run the local MiniLM title model in a hidden extension page. Nothing from that page is sent off the device; it only returns embedding vectors to Taber's own background script
- `search` so the new tab page can send a query to the browser's default search engine
- `sessions` to list recently closed tabs and windows on the new tab page
- `topSites` to list most visited sites on the new tab page
- `favicon` to show site icons in the popup and on the new tab page

Taber does not request host permissions. It does not inject scripts into web pages, and it does not read page contents beyond the title, URL, and favicon the browser already exposes for each tab.

A search from the new tab page is handled by the browser's default search engine, under that engine's own policy.

## What Taber stores

All stored data stays in the local browser profile.

### `chrome.storage.local` (kept until you clear it or uninstall)

- **Settings** (`clusteringSettings`): whether auto-grouping is on, the similarity threshold, the grouping interval, whether grouping is paused, and the sites left out of auto-grouping. The skip-sites list is empty until you add a host.
- **Cluster state** (`clusterState`): the current groups Taber is managing, except those in private windows. Each record includes a cluster id, the tab ids in the cluster, the group name (built from words in those tabs' titles), the group color, timestamps, the window id, and whether you renamed the group.
- **Saved groups** (`savedGroups`): groups you minimized, and recently closed groups of two or more tabs. Each saved group stores the group title, color, and each tab's title and URL so the group can be reopened.
- **Grouping choices** (`userGrouping`): address pairs of tabs you put in the same group, the addresses of tabs you moved into a Taber group together with that group's cluster id, and the addresses of tabs you took out of a group. Taber uses the pairs so later similar tabs can join the group you made, and uses the moved-tab addresses to keep those tabs where you put them after a restart. It stores only the addresses involved in those choices, not a copy of every open tab. Choices from private windows are not saved.
- **Usage totals** (`usageData`): kept only while **Count my corrections** is on. See [Usage data](#usage-data-off-by-default).
- **Developer mode** (`developerMode`): kept only while **Developer mode** is on. See [Developer mode](#developer-mode-off-by-default).

Cluster state does not store a separate copy of every tab URL. Group names can contain words taken from tab titles. Saved groups do store tab titles and URLs. Grouping choices store only the addresses of tabs you put together or moved.

### `chrome.storage.session` (kept for the current browser session)

- Tab creation times, keyed by tab id
- Which Chrome group belongs to which cluster
- The last group title and color Taber applied
- Tabs you manually added to or removed from a group, and tabs that Taber treats the same way when it finds its earlier groups
- Tab-id pairs from private windows that you put in the same group. These stay for the current browser session and are not written to `chrome.storage.local`
- When Taber finds groups it made before an update, a reload, being turned off, or a browser restart: the cluster ids of those groups, and the tab ids of tabs that were in no group. Taber deletes these the next time it groups your tabs. They never include tabs or groups in private windows
- Switch counts between pairs of tab ids, and the last active tab in each window
- Open groups (`openGroups`): the current title, color, tab ids, titles, and URLs of groups that are open, so Taber can save a group if it is closed
- Title vectors (`taberTitleEmbeddings`): one MiniLM vector per distinct English title and hostname, used to group tabs
- When Taber last grouped your tabs, and a short code computed from the open tabs, groups and settings at that time. Taber compares the code with the current one so it can skip grouping when nothing changed. The code does not contain titles or addresses
- Usage data ids (`usageDataSession`): the Taber group id of each tab, and the ids of groups you renamed. Kept only while **Count my corrections** is on.
- Developer log (`developerLog`): kept only while **Developer mode** is on. See [Developer mode](#developer-mode-off-by-default).

Taber computes title vectors locally for grouping. Those vectors are kept for the browser session. A vector is dropped when no open tab still uses that title and hostname. They are cleared when the session ends. They stay on the device and are not transmitted.

The in-memory event log can include tab titles and URLs while the background worker is running. That log is not written to `chrome.storage`. It is separate from the developer log. After a worker restart, Taber rebuilds grouping from live tabs plus the session and local records above.

## Usage data (off by default)

If you turn on **Count my corrections** under **Usage data** in Settings, Taber counts how often you move tabs in or out of its groups, rename or ungroup its groups, and use **Group tabs now** or **Ungroup all**. It also keeps:

- How many tabs and Taber groups you usually have open, and how many tabs Taber has grouped, including tabs already in its groups when the totals started
- The longest time title matching and grouping took, and whether title matching fell back to keywords
- Whether your match threshold is below, at, or above the default
- The Taber version, the grouping version, and when the totals started

Private windows are not counted.

The totals never contain tab titles, addresses, sites, group names, or title vectors. While the setting is on, Taber also keeps tab and group ids for the browser session so it can recognize a correction.

This version of Taber does not send the totals anywhere or use them to change grouping. The totals cover at most 7 days. After that, Taber replaces them the next time it starts or counts something. They also start over when Taber updates, or when your match threshold moves between below, at, and above the default. **Clear totals** resets them. Turning the setting off deletes the totals and the ids.

## Developer mode (off by default)

If you turn on **Developer mode** in Settings, Taber logs what it does and why: when it starts, each time it groups tabs, which tabs it considered or skipped, the groups it changed, title matching, and errors. The log can include tab titles, addresses, group names, and tab, window, and group ids. Addresses are logged without anything after `?` or `#`.

For private windows, the log has only ids, counts, and tab states such as pinned or suspended. It never has their tab titles, addresses, or group names.

The log holds at most the newest 1,000 entries, in `chrome.storage.session`. Turning Developer mode off, choosing **Clear**, or closing the browser deletes it. Taber does not send it anywhere. It leaves Taber only if you copy it, and a copy leaves out titles, addresses, and group names unless you choose to include them.

## What Taber does not do

- It does not send tab titles, URLs, title vectors, or grouping history to Taber or any other server
- It does not use cookies, advertising, or third-party trackers
- It does not require you to sign in
- It does not sell or share personal data

Network requests you see while using the browser are made by the pages you open, or by the browser search engine when you search from the new tab page, not by Taber collecting data.

## Limited Use

Taber's use of information received from Google APIs, including Chrome's extension APIs, will adhere to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies), including the [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use).

Taber reads tab titles and URLs to group, show, and reopen your tabs. This happens on your device. Taber does not send them to its developer or to third parties, sell them, or use them for advertising.

## How to delete the data

- Use **Ungroup all** in the popup to remove Taber's groups and delete grouping choices
- Drag a tab out of a group to drop the pairs that kept it with those tabs
- Reopen or delete a saved group from the new tab page
- Change or reset settings in the popup
- Turn off **Count my corrections** in Settings to delete usage totals, or use **Clear totals** to reset them
- Turn off **Developer mode** in Settings to delete the developer log, or use **Clear** in the developer menu
- Remove the extension to delete its `chrome.storage` data from that browser profile
- Closing the browser ends the session storage described above

## Children

Taber is a general-purpose browser tool. It does not knowingly collect personal information from children.

## Changes

If this policy changes, the updated text will be published in this repository and on the Taber landing page.

## Contact

Questions about this policy can be filed at [https://github.com/mccre110/taber/issues](https://github.com/mccre110/taber/issues).
