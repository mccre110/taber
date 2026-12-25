// Tab groups that are closed but kept by Taber. The background worker owns the
// stored list; pages read it and send messages to change it.

export const SAVED_GROUPS_KEY = 'savedGroups';

export interface SavedTab {
  url: string;
  title: string;
}

export interface SavedGroup {
  id: string;
  title: string;
  color: chrome.tabGroups.ColorEnum;
  tabs: SavedTab[];
  savedAt: number;
  /** Kept because the group was closed in Chrome, not minimized in Taber. */
  auto?: boolean;
}

export type SavedGroupMessage =
  | { action: 'minimizeGroup'; groupId: number }
  | { action: 'restoreGroup'; id: string; windowId?: number }
  | { action: 'forgetSavedGroup'; id: string };

export async function readSavedGroups(): Promise<SavedGroup[]> {
  const result = await chrome.storage.local.get([SAVED_GROUPS_KEY]);
  return (result[SAVED_GROUPS_KEY] as SavedGroup[] | undefined) ?? [];
}

export async function sendGroupMessage(
  message: SavedGroupMessage
): Promise<void> {
  const response = await chrome.runtime.sendMessage(message);
  if (!response?.success) {
    throw new Error(response?.error || `${message.action} failed`);
  }
}
