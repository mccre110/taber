// Browser actions behind the new tab page's links.
import { toAddress } from './model';

/**
 * Runs an action that takes the user to another tab, then closes this new tab,
 * as Chrome's own "Switch to this tab" does.
 */
async function leaveTo(action: () => Promise<unknown>): Promise<void> {
  const self = await chrome.tabs.getCurrent();
  await action();
  if (self?.id !== undefined) await chrome.tabs.remove(self.id);
}

export async function focusTab(tab: chrome.tabs.Tab): Promise<void> {
  await leaveTo(async () => {
    await chrome.tabs.update(tab.id!, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  });
}

export async function reopen(sessionId: string): Promise<void> {
  await leaveTo(() => chrome.sessions.restore(sessionId));
}

/** Opens an address, or searches with the browser's default search engine. */
export async function goOrSearch(text: string): Promise<void> {
  const address = toAddress(text);
  if (address) {
    window.location.assign(address);
  } else {
    await chrome.search.query({
      text: text.trim(),
      disposition: 'CURRENT_TAB',
    });
  }
}
