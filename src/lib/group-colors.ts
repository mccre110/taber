/** Chrome tab-group colors, in the browser's usual order. */
export const GROUP_COLORS: chrome.tabGroups.ColorEnum[] = [
  'grey',
  'blue',
  'red',
  'yellow',
  'green',
  'pink',
  'purple',
  'cyan',
  'orange',
];

export function isGroupColor(
  value: unknown
): value is chrome.tabGroups.ColorEnum {
  return (
    typeof value === 'string' &&
    GROUP_COLORS.includes(value as chrome.tabGroups.ColorEnum)
  );
}

/** CSS color for a Chrome tab group color. Values live in globals.css. */
export function groupColor(color: chrome.tabGroups.ColorEnum): string {
  return `var(--group-${color})`;
}
