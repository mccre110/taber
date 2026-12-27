import {
  applyGroupDrop,
  applyTabDrop,
  keyboardGroupDrop,
  keyboardTabDrop,
  keyboardTabOut,
  moveIndex,
  slotsFromTabs,
} from '../move-tabs';

const NONE = -1;

interface FakeTab {
  id: number;
  index: number;
  windowId: number;
  groupId: number;
  pinned: boolean;
  incognito: boolean;
  title: string;
}

let tabs: FakeTab[];
let groups: { id: number; windowId: number; title: string }[];

const reindex = (windowId: number) => {
  tabs
    .filter((tab) => tab.windowId === windowId)
    .sort((a, b) => a.index - b.index)
    .forEach((tab, index) => {
      tab.index = index;
    });
};

const snapshot = () =>
  tabs
    .slice()
    .sort((a, b) => a.windowId - b.windowId || a.index - b.index)
    .map(({ id, groupId, windowId }) => ({ id, groupId, windowId }));

beforeEach(() => {
  tabs = [
    {
      id: 1,
      index: 0,
      windowId: 1,
      groupId: 10,
      pinned: false,
      incognito: false,
      title: 'A1',
    },
    {
      id: 2,
      index: 1,
      windowId: 1,
      groupId: 10,
      pinned: false,
      incognito: false,
      title: 'A2',
    },
    {
      id: 3,
      index: 2,
      windowId: 1,
      groupId: 20,
      pinned: false,
      incognito: false,
      title: 'B1',
    },
    {
      id: 4,
      index: 3,
      windowId: 1,
      groupId: 20,
      pinned: false,
      incognito: false,
      title: 'B2',
    },
    {
      id: 5,
      index: 4,
      windowId: 1,
      groupId: NONE,
      pinned: false,
      incognito: false,
      title: 'Loose',
    },
  ];
  groups = [
    { id: 10, windowId: 1, title: 'A' },
    { id: 20, windowId: 1, title: 'B' },
  ];

  (chrome.tabs.query as jest.Mock).mockImplementation(async () =>
    tabs.map((tab) => ({ ...tab }))
  );
  (chrome.tabs.get as jest.Mock).mockImplementation(async (id: number) => {
    const tab = tabs.find((candidate) => candidate.id === id);
    if (!tab) throw new Error('missing');
    return { ...tab };
  });
  (chrome.tabs.move as jest.Mock).mockImplementation(
    async (
      id: number,
      { index, windowId }: { index: number; windowId?: number }
    ) => {
      const tab = tabs.find((candidate) => candidate.id === id)!;
      const fromWindow = tab.windowId;
      if (windowId !== undefined) tab.windowId = windowId;
      const destWindow = tab.windowId;
      const others = tabs
        .filter(
          (candidate) =>
            candidate.windowId === destWindow && candidate.id !== id
        )
        .sort((a, b) => a.index - b.index);
      const clamped =
        index < 0 ? others.length : Math.min(index, others.length);
      others.splice(clamped, 0, tab);
      others.forEach((candidate, next) => {
        candidate.index = next;
      });
      if (fromWindow !== destWindow) reindex(fromWindow);
      return [{ ...tab }];
    }
  );
  (chrome.tabs.group as jest.Mock).mockImplementation(
    async ({ tabIds, groupId }: { tabIds: number; groupId: number }) => {
      const tab = tabs.find((candidate) => candidate.id === tabIds)!;
      tab.groupId = groupId;
      const members = tabs
        .filter((candidate) => candidate.groupId === groupId)
        .sort((a, b) => a.index - b.index);
      const last = members[members.length - 1];
      if (tab.index !== last.index) {
        await chrome.tabs.move(tab.id, {
          index: last.index > tab.index ? last.index : last.index,
        });
      }
      return groupId;
    }
  );
  (chrome.tabs.ungroup as jest.Mock).mockImplementation(async (id: number) => {
    const tab = tabs.find((candidate) => candidate.id === id)!;
    tab.groupId = NONE;
  });
  (chrome.tabGroups.get as jest.Mock).mockImplementation(async (id: number) => {
    const group = groups.find((candidate) => candidate.id === id);
    if (!group) throw new Error('missing group');
    return { ...group };
  });
  (chrome.tabGroups.move as jest.Mock).mockImplementation(
    async (id: number, { index }: { index: number }) => {
      const members = tabs
        .filter((tab) => tab.groupId === id)
        .sort((a, b) => a.index - b.index);
      const windowId = members[0].windowId;
      const others = tabs
        .filter((tab) => tab.windowId === windowId && tab.groupId !== id)
        .sort((a, b) => a.index - b.index);
      const clamped =
        index < 0 ? others.length : Math.min(index, others.length);
      others.splice(clamped, 0, ...members);
      others.forEach((tab, next) => {
        tab.index = next;
      });
      return { id, windowId };
    }
  );
});

describe('moveIndex', () => {
  it('adjusts a forward move in the same window', () => {
    expect(moveIndex(1, 4, true)).toBe(3);
    expect(moveIndex(4, 1, true)).toBe(1);
    expect(moveIndex(1, 4, false)).toBe(4);
  });
});

describe('applyTabDrop', () => {
  it('reorders a tab inside its group', async () => {
    await applyTabDrop(1, { kind: 'after-tab', tabId: 2 });
    expect(snapshot().map(({ id }) => id)).toEqual([2, 1, 3, 4, 5]);
    expect(tabs.find((tab) => tab.id === 1)?.groupId).toBe(10);
  });

  it('moves a tab into another group', async () => {
    await applyTabDrop(5, { kind: 'into-group', groupId: 10 });
    expect(tabs.find((tab) => tab.id === 5)?.groupId).toBe(10);
    expect(chrome.tabs.group).toHaveBeenCalled();
  });

  it('takes a tab out of its group', async () => {
    await applyTabDrop(2, { kind: 'out' });
    expect(tabs.find((tab) => tab.id === 2)?.groupId).toBe(NONE);
    expect(chrome.tabs.ungroup).toHaveBeenCalledWith(2);
  });
});

describe('applyGroupDrop', () => {
  it('moves a whole group after another group', async () => {
    await applyGroupDrop(10, { kind: 'after-group', groupId: 20 });
    expect(snapshot().map(({ id }) => id)).toEqual([3, 4, 1, 2, 5]);
    expect(chrome.tabGroups.move).toHaveBeenCalled();
  });
});

describe('keyboard drops', () => {
  const slots = () => slotsFromTabs(tabs as unknown as chrome.tabs.Tab[]);

  it('steps a tab onto the next neighbour', () => {
    expect(keyboardTabDrop(slots(), 2, 1)).toEqual({
      kind: 'after-tab',
      tabId: 3,
    });
    expect(keyboardTabDrop(slots(), 2, -1)).toEqual({
      kind: 'before-tab',
      tabId: 1,
    });
  });

  it('takes a grouped tab out with the out shortcut', () => {
    expect(keyboardTabOut(slots(), 1)).toEqual({ kind: 'out', windowId: 1 });
    expect(keyboardTabOut(slots(), 5)).toBeNull();
  });

  it('steps a group past its neighbour', () => {
    expect(keyboardGroupDrop(slots(), [10, 20], 10, 1)).toEqual({
      kind: 'after-group',
      groupId: 20,
    });
  });
});
