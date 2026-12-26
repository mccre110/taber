// Tabs that the browser suspends keep their group and stay suspended. Chrome
// gives a suspended tab a new id, and Firefox keeps the id (cross-browser)
import { test, expect } from './fixtures';
import {
  activateTab,
  clearExtensionState,
  openWindow,
  sendMessageToExtension,
  startTitleServer,
  stopWorker,
  wait,
} from './setup';

type Page = Parameters<typeof sendMessageToExtension>[0];

const NONE = -1;
const BREAD = [
  'Sourdough bread recipe for beginners',
  'Best sourdough bread baking tips',
  'Sourdough bread scoring guide',
];
const TAXES = 'Quarterly tax filing deadline';

/** Suspends tabs as the browser does to save memory. Returns their ids now. */
const suspend = (page: Page, tabIds: number[]) =>
  page.evaluate(
    (ids: number[]) =>
      Promise.all(
        ids.map(async (id) => {
          const tab = await chrome.tabs.discard(id);
          return tab?.id ?? id;
        })
      ),
    tabIds
  );

/** Loads tabs in the background, so that the browser can suspend them again. */
const wake = (page: Page, tabIds: number[]) =>
  page.evaluate(async (ids: number[]) => {
    for (const id of ids) {
      await chrome.tabs.reload(id);
      let tab;
      do {
        await new Promise((resolve) => setTimeout(resolve, 100));
        tab = await chrome.tabs.get(id);
      } while (tab.discarded || tab.status !== 'complete');
    }
  }, tabIds);

const read = (page: Page, tabIds: number[]) =>
  page.evaluate(async (ids: number[]) => {
    const tabs = await Promise.all(ids.map((id) => chrome.tabs.get(id)));
    return tabs.map(({ groupId, windowId, discarded }) => ({
      groupId,
      windowId,
      discarded,
    }));
  }, tabIds);

const readGroup = (page: Page, groupId: number) =>
  page.evaluate(async (id: number) => {
    const { title, collapsed } = await chrome.tabGroups.get(id);
    return { title, collapsed };
  }, groupId);

/** What Taber saved about tabs, apart from the log and the usage totals. */
const saved = (page: Page) =>
  page.evaluate(async () => {
    const local: any = await chrome.storage.local.get();
    const session: any = await chrome.storage.session.get();
    const state = session.taberSessionState;
    return {
      added: state.manualGroupAdditions,
      removed: state.manualGroupRemovals,
      text: JSON.stringify([
        local.clusterState,
        session.openGroups,
        session.usageDataSession,
        { ...state, lastCycleFingerprint: undefined },
      ]),
    };
  });

/** Has Taber group again, even if nothing seems to have changed. */
const run = (page: Page) =>
  sendMessageToExtension(page, { action: 'runClustering' });

test.describe('Suspended tabs E2E', () => {
  let server: Awaited<ReturnType<typeof startTitleServer>>;

  test.beforeAll(async () => {
    server = await startTitleServer();
  });

  test.afterAll(() => {
    server.close();
  });

  /** Opens a window with a group that the user renamed and collapsed. */
  async function openGroupedWindow(page: Page, incognito = false) {
    await clearExtensionState(page);
    await sendMessageToExtension(page, { action: 'pause' });
    const { windowId, tabIds } = await openWindow(
      page,
      [...BREAD, TAXES].map(
        (title) =>
          `${title === TAXES ? server.site.replace('localhost', '127.0.0.1') : server.site}/${encodeURIComponent(title)}`
      ),
      incognito
    );
    await sendMessageToExtension(page, { action: 'unpause' });
    await sendMessageToExtension(page, { action: 'regroup' });
    await wait(1000);
    const [{ groupId }] = await read(page, tabIds);
    expect(groupId).not.toBe(NONE);
    await page.evaluate(
      async ({ id, tabId }: { id: number; tabId: number }) => {
        // The browser neither suspends an active tab nor hides it in a group.
        await chrome.tabs.update(tabId, { active: true });
        await chrome.tabGroups.update(id, { title: 'My trip' });
        await chrome.tabGroups.update(id, { collapsed: true });
      },
      { id: groupId, tabId: tabIds[3] }
    );
    await wait(2500);
    server.loaded.length = 0;
    return { windowId, bread: tabIds.slice(0, 3), taxes: tabIds[3], groupId };
  }

  async function expectSuspendedInGroup(
    page: Page,
    tabIds: number[],
    place: { groupId: number; windowId: number }
  ) {
    expect(await read(page, tabIds)).toEqual(
      tabIds.map(() => ({ ...place, discarded: true }))
    );
    expect(await readGroup(page, place.groupId)).toEqual({
      title: 'My trip',
      collapsed: true,
    });
    expect(server.loaded).toEqual([]);
  }

  /** Chrome gives new ids, and then the old ones must be gone. */
  async function expectIdsFollowed(
    page: Page,
    browserName: string,
    before: number[],
    after: number[]
  ) {
    if (browserName === 'firefox') {
      expect(after).toEqual(before);
      return;
    }
    const { text } = await saved(page);
    for (const [index, id] of before.entries()) {
      expect(after[index]).not.toBe(id);
      expect(text).not.toMatch(new RegExp(`\\b${id}\\b`));
    }
  }

  for (const kind of ['normal', 'private']) {
    test.describe(`in a ${kind} window`, () => {
      test.use({ allowPrivate: kind === 'private' });

      for (const [when, prepare] of [
        ['awake', async () => {}],
        ['asleep', stopWorker],
      ] as const) {
        test(`should keep their group while the worker is ${when}`, async ({
          page,
        }, { project }) => {
          const { windowId, bread, groupId } = await openGroupedWindow(
            page,
            kind === 'private'
          );
          await prepare(page);
          const suspended = await suspend(page, bread);
          await wait(1000);
          await run(page);

          const place = { groupId, windowId };
          await expectSuspendedInGroup(page, suspended, place);
          await expectIdsFollowed(page, project.name, bread, suspended);
          const { added, removed } = await saved(page);
          expect({ added, removed }).toEqual({ added: {}, removed: [] });

          // Waking one tab loads only that tab, and it stays in its group.
          await activateTab(page, suspended[0]);
          await expect.poll(() => server.loaded).toEqual([BREAD[0]]);
          await run(page);
          const woken = await read(page, suspended);
          expect(woken).toEqual(
            [false, true, true].map((discarded) => ({ ...place, discarded }))
          );
          expect(server.loaded).toEqual([BREAD[0]]);
        });
      }
    });
  }

  test('should keep their group when suspended during a run', async ({
    page,
  }) => {
    const { windowId, bread, groupId } = await openGroupedWindow(page);
    let tabIds = bread;
    for (const delay of [0, 2, 5, 10, 20, 40]) {
      await wake(page, tabIds);
      server.loaded.length = 0;
      const running = run(page);
      await wait(delay);
      tabIds = await suspend(page, tabIds);
      await running;
    }
    await run(page);
    await expectSuspendedInGroup(page, tabIds, { groupId, windowId });
  });

  test('should be grouped when suspended during the first run', async ({
    page,
  }) => {
    for (const delay of [0, 5, 10, 20, 40]) {
      const { windowId, bread } = await openGroupedWindow(page);
      await sendMessageToExtension(page, { action: 'ungroupAll' });
      const running = run(page);
      await wait(delay);
      const tabIds = await suspend(page, bread);
      await running;
      await run(page);
      const tabs = await read(page, tabIds);
      expect(tabs[0].groupId).not.toBe(NONE);
      expect(tabs).toEqual(
        tabs.map(() => ({
          groupId: tabs[0].groupId,
          windowId,
          discarded: true,
        }))
      );
      expect(server.loaded).toEqual([]);
      await page.evaluate((id: number) => chrome.windows.remove(id), windowId);
    }
  });

  test('should stay where the user put them, and count only that', async ({
    page,
  }, { project }) => {
    const { bread, groupId } = await openGroupedWindow(page);
    await sendMessageToExtension(page, {
      action: 'setUsageData',
      enabled: true,
    });
    const suspended = await suspend(page, bread);
    await wait(1500);
    await page.evaluate((id: number) => chrome.tabs.ungroup(id), suspended[0]);
    await wait(1500);
    await wake(page, suspended);
    server.loaded.length = 0;
    const again = await suspend(page, suspended);
    await wait(1500);
    await run(page);

    expect((await read(page, again)).map((tab) => tab.groupId)).toEqual([
      NONE,
      groupId,
      groupId,
    ]);
    expect(server.loaded).toEqual([]);
    const { added, removed } = await saved(page);
    expect({ added, removed }).toEqual({ added: {}, removed: [again[0]] });
    await expectIdsFollowed(page, project.name, suspended, again);
    const { usageData } = await page.evaluate(
      () => chrome.storage.local.get('usageData') as Promise<any>
    );
    expect(usageData).toMatchObject({
      tabsMovedOut: 1,
      tabsMovedIn: 0,
      groupsUngrouped: 0,
      groupsRenamed: 0,
    });
  });

  test('should not save a suspended group that the user ungroups', async ({
    page,
  }) => {
    const { bread } = await openGroupedWindow(page);
    const suspended = await suspend(page, bread);
    await wait(1000);
    await page.evaluate(
      (ids: number[]) => chrome.tabs.ungroup(ids as [number, ...number[]]),
      suspended
    );
    await wait(1500);
    const { savedGroups = [] } = await page.evaluate(
      () => chrome.storage.local.get('savedGroups') as Promise<any>
    );
    expect(savedGroups).toEqual([]);
  });
});

test.describe('Suspended tabs in the developer log', () => {
  test.use({ allowPrivate: true });

  test('should log a new id without the title of a private tab', async ({
    page,
  }, { project }) => {
    const server = await startTitleServer();
    await clearExtensionState(page);
    await sendMessageToExtension(page, {
      action: 'setDeveloperMode',
      enabled: true,
    });
    const ids: number[] = [];
    for (const [title, incognito] of [
      ['Falcon Guide', false],
      ['Quokka Clinic', true],
    ] as const) {
      const { tabIds } = await openWindow(
        page,
        [title, 'Other'].map(
          (name) => `${server.site}/${encodeURIComponent(name)}`
        ),
        incognito
      );
      ids.push(tabIds[0]);
    }
    await wait(1000);
    const suspended = await suspend(page, ids);
    await wait(1000);
    const { developerLog } = await page.evaluate(
      () => chrome.storage.session.get('developerLog') as Promise<any>
    );
    server.close();
    const entries = developerLog.filter((entry: { message: string }) =>
      entry.message.includes('new id')
    );
    if (project.name === 'firefox') {
      expect(entries).toEqual([]);
      return;
    }
    expect(entries.map((entry: { message: string }) => entry.message)).toEqual(
      ids.map(
        (id, index) =>
          `The browser gave tab ${id} a new id: it is now tab ${suspended[index]}`
      )
    );
    expect(JSON.stringify(entries[0])).toContain('Falcon Guide');
    expect(entries[1].tabs[0].private).toBe(true);
    expect(JSON.stringify(entries)).not.toMatch(/quokka/i);
  });
});
