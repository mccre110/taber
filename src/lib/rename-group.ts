/** Asks the background to rename a group and keep the name. */
export async function renameGroup(
  groupId: number,
  title: string
): Promise<void> {
  const response = await chrome.runtime.sendMessage({
    action: 'renameGroup',
    groupId,
    title,
  });
  if (!response?.success) {
    throw new Error(response?.error || 'renameGroup failed');
  }
}
