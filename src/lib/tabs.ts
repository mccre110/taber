/** Host to show under a tab's title. Empty when the URL has none. */
export function tabHost(url: string | undefined): string {
  if (!url) return '';
  try {
    const { protocol, host } = new URL(url);
    if (protocol === 'http:' || protocol === 'https:') {
      return host.replace(/^www\./, '');
    }
    return host ? `${protocol}//${host}` : protocol;
  } catch {
    return '';
  }
}

export function matchesSearch(tab: chrome.tabs.Tab, query: string): boolean {
  const text = `${tab.title ?? ''} ${tab.url ?? ''}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export async function focusTab(tab: chrome.tabs.Tab): Promise<void> {
  if (tab.id === undefined) return;
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}

export async function closeTab(tab: chrome.tabs.Tab): Promise<void> {
  if (tab.id === undefined) return;
  await chrome.tabs.remove(tab.id);
}
