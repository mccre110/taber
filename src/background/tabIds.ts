// Chrome gives a tab a new id when it suspends it, and forgets the old one.
// Firefox keeps the id.

const newIds = new Map<number, number>();

export function recordNewTabId(oldId: number, newId: number): void {
  newIds.set(oldId, newId);
  newIds.delete(newId);
}

/** The id that a tab has now, given any id it had while this worker ran. */
export function currentTabId(tabId: number): number {
  let current = tabId;
  for (let next; (next = newIds.get(current)) !== undefined; ) current = next;
  return current;
}

/** Renames the keys of tabs that have a new id. */
export function followTabIds<T>(byTab: Map<number, T>): void {
  for (const [tabId, value] of [...byTab]) {
    const current = currentTabId(tabId);
    if (current === tabId) continue;
    byTab.delete(tabId);
    byTab.set(current, value);
  }
}

/** Calls the browser, and again if a tab got a new id during the call. */
export async function withCurrentTabIds<T>(
  tabIds: number[],
  call: (tabIds: [number, ...number[]]) => Promise<T>
): Promise<T> {
  const ids = () => tabIds.map(currentTabId) as [number, ...number[]];
  const used = ids();
  try {
    return await call(used);
  } catch (error) {
    if (ids().every((id, index) => id === used[index])) throw error;
    return withCurrentTabIds(tabIds, call);
  }
}
