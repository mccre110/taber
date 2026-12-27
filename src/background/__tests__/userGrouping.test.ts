import {
  addMustLink,
  clearDragOut,
  loadUserGrouping,
  mustLinkPairsForTabs,
  recordDragIn,
  recordDragOut,
  restoreDragDecisions,
  saveUserGrouping,
  USER_GROUPING_KEY,
} from '../userGrouping';

const mockStorage: { [key: string]: unknown } = {};

global.chrome = {
  storage: {
    local: {
      get: jest.fn((keys: string[]) => {
        const result: { [key: string]: unknown } = {};
        for (const key of keys) {
          if (mockStorage[key] !== undefined) result[key] = mockStorage[key];
        }
        return Promise.resolve(result);
      }),
      set: jest.fn((items: { [key: string]: unknown }) => {
        Object.assign(mockStorage, items);
        return Promise.resolve();
      }),
      remove: jest.fn((keys: string | string[]) => {
        for (const key of [keys].flat()) delete mockStorage[key];
        return Promise.resolve();
      }),
    },
  },
} as unknown as typeof chrome;

describe('user grouping choices', () => {
  beforeEach(() => {
    for (const key of Object.keys(mockStorage)) delete mockStorage[key];
  });

  it('saves only the addresses involved in a choice', async () => {
    let state = await loadUserGrouping();
    state = addMustLink(state, 'https://bread.example/', [
      'https://falcon.example/guide',
      'https://falcon.example/map',
    ]);
    state = recordDragIn(state, 'https://bread.example/', 'cluster-1');
    state = recordDragOut(state, 'https://notes.example/');
    await saveUserGrouping(state);

    expect(mockStorage[USER_GROUPING_KEY]).toEqual({
      mustLink: [
        ['https://bread.example/', 'https://falcon.example/guide'],
        ['https://bread.example/', 'https://falcon.example/map'],
      ],
      draggedIn: [{ url: 'https://bread.example/', clusterId: 'cluster-1' }],
      draggedOut: ['https://notes.example/'],
    });
  });

  it('matches stored address pairs to the tabs that are open now', () => {
    const pairs = mustLinkPairsForTabs(
      [
        { id: 11, url: 'https://falcon.example/guide', windowId: 1 },
        { id: 12, url: 'https://bread.example/', windowId: 1 },
        { id: 13, url: 'https://bread.example/', windowId: 2 },
      ],
      [['https://bread.example/', 'https://falcon.example/guide']]
    );
    expect(pairs).toEqual(new Set(['11-12']));
  });

  it('restores drag decisions by address after tab ids change', () => {
    const additions = new Map<number, number>();
    const removals = new Set<number>();
    restoreDragDecisions(
      [
        {
          id: 90,
          url: 'https://bread.example/',
          incognito: false,
        } as chrome.tabs.Tab,
        {
          id: 91,
          url: 'https://notes.example/',
          incognito: false,
        } as chrome.tabs.Tab,
        {
          id: 92,
          url: 'https://bread.example/',
          incognito: true,
        } as chrome.tabs.Tab,
      ],
      {
        mustLink: [],
        draggedIn: [{ url: 'https://bread.example/', clusterId: 'cluster-1' }],
        draggedOut: ['https://notes.example/'],
      },
      [{ clusterId: 'cluster-1', groupId: 7 }],
      additions,
      removals
    );
    expect(additions).toEqual(new Map([[90, 7]]));
    expect(removals).toEqual(new Set([91]));
  });

  it('drops dragged-out addresses when grouping now', () => {
    expect(
      clearDragOut({
        mustLink: [['https://a.example/', 'https://b.example/']],
        draggedIn: [],
        draggedOut: ['https://notes.example/'],
      }).draggedOut
    ).toEqual([]);
  });
});
