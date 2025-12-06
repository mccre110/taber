// Copyright 2022 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// Use browser API if available (Firefox), otherwise use chrome API (Chrome)
const api = typeof browser !== "undefined" ? browser : chrome;

const tabs = await api.tabs.query({
  url: [
    "https://developer.chrome.com/docs/webstore/*",
    "https://developer.chrome.com/docs/extensions/*",
  ],
});

// https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/Collator
const collator = new Intl.Collator();
tabs.sort((a, b) => collator.compare(a.title, b.title));

const template = document.getElementById("li_template");
const elements = new Set();
for (const tab of tabs) {
  const element = template.content.firstElementChild.cloneNode(true);

  const title = tab.title.split("|")[0].trim();
  const pathname = new URL(tab.url).pathname.slice("/docs".length);

  element.querySelector(".title").textContent = title;
  element.querySelector(".pathname").textContent = pathname;
  element.querySelector("a").addEventListener("click", async () => {
    // need to focus window as well as the active tab
    await api.tabs.update(tab.id, { active: true });
    await api.windows.update(tab.windowId, { focused: true });
  });

  elements.add(element);
}
document.querySelector("ul").append(...elements);

const button = document.querySelector("button");

// Check if tabs are already grouped
async function updateButtonState() {
  const tabIds = tabs.map(({ id }) => id);
  if (tabIds.length === 0) {
    button.textContent = "No Tabs";
    button.disabled = true;
    return;
  }

  // Check if any of the tabs are in a group
  const firstTab = await api.tabs.get(tabIds[0]);
  // Use the correct constant for checking if tab is not in a group
  const TAB_GROUP_ID_NONE = api.tabGroups?.TAB_GROUP_ID_NONE ?? -1;
  const isGrouped =
    firstTab.groupId !== undefined &&
    firstTab.groupId !== TAB_GROUP_ID_NONE &&
    firstTab.groupId !== -1;

  button.textContent = isGrouped ? "Ungroup Tabs" : "Group Tabs";
  button.disabled = false;
}

// Initial button state
await updateButtonState();

button.addEventListener("click", async () => {
  const tabIds = tabs.map(({ id }) => id);
  if (tabIds.length === 0) return;

  // Check if tabs are grouped
  const firstTab = await api.tabs.get(tabIds[0]);
  const TAB_GROUP_ID_NONE = api.tabGroups?.TAB_GROUP_ID_NONE ?? -1;
  const isGrouped =
    firstTab.groupId !== undefined &&
    firstTab.groupId !== TAB_GROUP_ID_NONE &&
    firstTab.groupId !== -1;

  if (isGrouped) {
    // Ungroup tabs
    await api.tabs.ungroup(tabIds);
  } else {
    // Group tabs and give them a title
    const group = await api.tabs.group({ tabIds });
    await api.tabGroups.update(group, { title: "DOCS" });
  }

  // Update button state after action
  await updateButtonState();
});
