/** CSS color for a Chrome tab group color. Values live in globals.css. */
export function groupColor(color: chrome.tabGroups.ColorEnum): string {
  return `var(--group-${color})`;
}
