# Taber privacy policy

Last updated: 2026-12-27

Taber is a browser extension that groups open tabs into named tasks and replaces the new tab page. This policy describes what the extension reads, what it stores, and where that data stays.

## Summary

Taber runs locally in your browser. It has no account and no Taber server. Tab titles and URLs are used on the device. They are not uploaded by Taber, sold, or shared.

**Count my corrections** and **Developer mode** are optional and off by default. If you turn on Count my corrections, Taber keeps totals of how often you correct its groups. If you turn on Developer mode, Taber keeps a log of what it does so you can see why tabs were or were not grouped. Those totals and that log stay on your device.

## What Taber reads

To group and show tabs, Taber reads:

- Page titles
- Page URLs
- Related tab state needed to group and show tabs, such as which window a tab is in, whether it is pinned, and when tabs are opened, switched, updated, or closed

Taber also uses related browser features to create and manage tab groups, keep local data, run grouping on a schedule, list recently closed tabs and most visited sites on the new tab page, show site icons, and send a search from the new tab page to the browser's default search engine. On Chrome, a hidden extension page runs a local title model. Nothing from that page is sent off the device.

Taber does not request host permissions. It does not inject scripts into web pages, and it does not read page contents beyond the title, URL, and favicon the browser already exposes for each tab.

A search from the new tab page is handled by the browser's default search engine, under that engine's own policy.

## What Taber stores

All stored data stays in the local browser profile. Taber keeps these kinds of data:

- **Settings**, such as grouping preferences and other choices you make in Taber
- **Grouping state**, such as the groups Taber is managing, their names, and which tabs belong to them. Group names can contain words taken from tab titles and addresses
- **Saved groups**, including each tab's title and URL, so a group can be reopened
- **Choices you make about groups**, such as putting tabs together, moving a tab into a group, or taking a tab out. These choices can include the addresses of the tabs involved
- **Working data for the current browser session**, such as title vectors used to group tabs, and the titles and URLs of groups that are open so Taber can save a group if it is closed
- **Optional usage totals**, kept only while **Count my corrections** is on
- **Optional developer logs**, kept only while **Developer mode** is on

Some of this data is kept until you clear it or uninstall Taber. Other working data lasts only for the current browser session.

Private-window data is not kept in local storage. Taber may still use private-window tabs while that window is open, including grouping choices for that session.

Title vectors are computed locally. They stay on the device and are not transmitted.

While Taber is running, it may also keep tab titles and URLs in memory. That working memory is separate from the optional developer log.

## Usage data (off by default)

**Count my corrections** is off by default. If you turn it on, Taber counts how often you correct its groups and keeps related totals on your device. The totals do not include tab titles or URLs. Private windows are not counted. Taber does not send the totals anywhere. Turning the setting off deletes the totals.

## Developer mode (off by default)

**Developer mode** is off by default. If you turn it on, Taber keeps a log of what it does and why, so you can see why tabs were or were not grouped. The log can include tab titles, URLs, and group names. For private windows, the log does not include tab titles, URLs, or group names. The log stays on your device. Taber does not send it anywhere. Turning Developer mode off, clearing the log, or closing the browser deletes it.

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

- Change or reset settings in Taber
- Reopen or delete saved groups
- Undo a grouping choice, or ungroup tabs to remove Taber's groups
- Turn off **Count my corrections** to delete usage totals
- Turn off **Developer mode**, or clear the developer log
- Remove the extension to delete its stored data from that browser profile
- Close the browser to end session storage

## Children

Taber is a general-purpose browser tool. It does not knowingly collect personal information from children.

## Changes

If this policy changes, the updated text will be published in this repository and on the Taber landing page.

## Contact

Questions about this policy can be filed at [https://github.com/mccre110/taber/issues](https://github.com/mccre110/taber/issues).
