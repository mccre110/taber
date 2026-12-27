/** Asks the background to recolor a group and keep the color. */
export async function recolorGroup(
  groupId: number,
  color: chrome.tabGroups.ColorEnum
): Promise<void> {
  const response = await chrome.runtime.sendMessage({
    action: 'recolorGroup',
    groupId,
    color,
  });
  if (!response?.success) {
    throw new Error(response?.error || 'recolorGroup failed');
  }
}
