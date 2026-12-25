import { isNewTabUrl } from '@/lib/tabs';
import { matchTabs, splitTabs, toAddress, toClosedItems } from '../model';

const tab = (id: number, over: Partial<chrome.tabs.Tab> = {}) =>
  ({
    id,
    windowId: 1,
    groupId: -1,
    title: `Tab ${id}`,
    url: `https://site${id}.com/`,
    lastAccessed: id,
    ...over,
  }) as chrome.tabs.Tab;

const group = (id: number, title: string) =>
  ({ id, title, color: 'blue', windowId: 1 }) as chrome.tabGroups.TabGroup;

const ids = (tabs: chrome.tabs.Tab[]) => tabs.map(({ id }) => id);

describe('isNewTabUrl', () => {
  it.each([
    'chrome://newtab/',
    'chrome-extension://abc/chrome_url_overrides/newtab.html',
    'moz-extension://abc/newtab.html',
    undefined,
  ])('treats %s as a new tab', (url) => {
    expect(isNewTabUrl(url)).toBe(true);
  });

  it('keeps real pages, including ones about new tabs', () => {
    expect(isNewTabUrl('https://example.com/newtab.html')).toBe(false);
    expect(isNewTabUrl('chrome://settings/')).toBe(false);
  });
});

describe('splitTabs', () => {
  it('orders groups and tabs by last use and leaves new tabs out', () => {
    const { tasks, loose } = splitTabs(
      [
        tab(1, { groupId: 10 }),
        tab(2, { groupId: 20 }),
        tab(3, { groupId: 10 }),
        tab(4),
        tab(5),
        tab(6, { url: 'chrome://newtab/' }),
      ],
      [group(20, 'Older'), group(10, 'Newer')]
    );
    expect(tasks.map(({ title }) => title)).toEqual(['Newer', 'Older']);
    expect(ids(tasks[0].tabs)).toEqual([3, 1]);
    expect(ids(loose)).toEqual([5, 4]);
  });

  it('names untitled groups and drops groups with nothing to show', () => {
    const { tasks } = splitTabs(
      [
        tab(1, { groupId: 10 }),
        tab(2, { groupId: 20, url: 'chrome://newtab/' }),
      ],
      [group(10, ''), group(20, 'Only a new tab')]
    );
    expect(tasks.map(({ title }) => title)).toEqual(['Unnamed group']);
  });
});

describe('toClosedItems', () => {
  it('lists tabs and windows, skips new tabs, and applies the limit last', () => {
    const sessions = [
      { tab: tab(1, { sessionId: 'a', url: 'chrome://newtab/' }) },
      { tab: tab(2, { sessionId: 'b' }) },
      { window: { sessionId: 'c', tabs: [tab(3), tab(4), tab(5)] } },
      { window: { sessionId: 'd', tabs: [] } },
      { tab: tab(6, { sessionId: 'e' }) },
    ] as unknown as chrome.sessions.Session[];

    expect(
      toClosedItems(sessions, 2).map(({ sessionId, title }) => [
        sessionId,
        title,
      ])
    ).toEqual([
      ['b', 'Tab 2'],
      ['c', 'Tab 3 and 2 more'],
    ]);
  });
});

it('leaves out closed tabs that belong to a saved group', () => {
  const sessions = [
    { tab: tab(1, { sessionId: 'a' }) },
    { tab: tab(2, { sessionId: 'b' }) },
  ] as unknown as chrome.sessions.Session[];
  const items = toClosedItems(sessions, 5, new Set(['https://site1.com/']));
  expect(items.map(({ sessionId }) => sessionId)).toEqual(['b']);
});

describe('matchTabs', () => {
  const { tasks, loose } = splitTabs(
    [tab(1, { groupId: 10, title: 'Flights' }), tab(2, { title: 'Hotels' })],
    [group(10, 'Lisbon trip')]
  );

  it('matches titles, addresses and group names', () => {
    const find = (query: string) =>
      matchTabs(query, tasks, loose, 5).map((match) => match.tab.id);
    expect(find('hotels')).toEqual([2]);
    expect(find('site1')).toEqual([1]);
    expect(find('LISBON fli')).toEqual([1]);
    expect(find('lisbon hotels')).toEqual([]);
    expect(find('  ')).toEqual([]);
  });
});

describe('toAddress', () => {
  it.each([
    ['example.com', 'https://example.com'],
    ['example.com/a?b=1', 'https://example.com/a?b=1'],
    ['http://example.com', 'http://example.com'],
    ['localhost:3000/x', 'http://localhost:3000/x'],
  ])('opens %s', (text, address) => {
    expect(toAddress(text)).toBe(address);
  });

  it.each(['weather', 'what is example.com', '3.14', 'javascript:alert(1)'])(
    'searches for %s',
    (text) => {
      expect(toAddress(text)).toBeNull();
    }
  );
});
