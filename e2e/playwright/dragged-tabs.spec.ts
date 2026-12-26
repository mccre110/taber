// Tabs the user drags stay where they were put, even when the drag is what
// wakes the background worker (cross-browser)
import http from 'http';
import type { AddressInfo } from 'net';
import { test, expect } from './fixtures';
import {
  wait,
  sendMessageToExtension,
  clearExtensionState,
  stopWorker,
} from './setup';

type Page = Parameters<typeof sendMessageToExtension>[0];

const NONE = -1;
const BREAD = [
  'Sourdough bread recipe for beginners',
  'Best sourdough bread baking tips',
  'Sourdough bread scoring guide',
];
const TAXES = 'Quarterly tax filing deadline';

const placement = (page: Page, tabIds: number[]) =>
  page.evaluate(async (ids: number[]) => {
    const tabs = await Promise.all(ids.map((id) => chrome.tabs.get(id)));
    return tabs.map(({ groupId, windowId }) => ({ groupId, windowId }));
  }, tabIds);

const drag = (page: Page, tabId: number, groupId: number) =>
  page.evaluate(
    async ({ tabId, groupId }: { tabId: number; groupId: number }) => {
      if (groupId === chrome.tabGroups.TAB_GROUP_ID_NONE) {
        await chrome.tabs.ungroup(tabId);
        return;
      }
      // A tab dropped between two tabs of a group joins it. Firefox does not
      // let a page in a normal window group private tabs directly.
      const { index, windowId } = await chrome.tabs.get(tabId);
      const [, second] = await chrome.tabs.query({ groupId, windowId });
      await chrome.tabs.move(tabId, {
        index: index < second.index ? second.index - 1 : second.index,
      });
    },
    { tabId, groupId }
  );

/** What Taber remembers as moved by the user. */
const remembered = (page: Page) =>
  page.evaluate(async () => {
    const { taberSessionState } = (await chrome.storage.session.get(
      'taberSessionState'
    )) as any;
    return {
      added: taberSessionState.manualGroupAdditions,
      removed: taberSessionState.manualGroupRemovals,
    };
  });

const WHEN = {
  'while the worker is awake': async () => {},
  'while the worker is asleep': stopWorker,
  'just after the worker wakes': async (page: Page) => {
    await stopWorker(page);
    await page.evaluate(() => {
      void chrome.runtime.sendMessage({ action: 'getPauseState' });
    });
  },
};

test.describe('Dragged tabs E2E', () => {
  let server: http.Server;
  let port: number;

  test.beforeAll(async () => {
    server = http.createServer((request, response) => {
      const title = decodeURIComponent(request.url!.slice(1));
      response.setHeader('Content-Type', 'text/html');
      response.end(`<title>${title}</title>`);
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    port = (server.address() as AddressInfo).port;
  });

  test.afterAll(() => {
    server.close();
  });

  const openTabs = (page: Page, windowId: number, titles: string[]) =>
    page.evaluate(
      async ({ port, taxes, windowId, titles }) => {
        const tabIds: number[] = [];
        for (const title of titles) {
          const { id } = await chrome.tabs.create({
            windowId,
            url: `http://${title === taxes ? '127.0.0.1' : 'localhost'}:${port}/${encodeURIComponent(title)}`,
            active: false,
          });
          while ((await chrome.tabs.get(id!)).title !== title) {
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
          tabIds.push(id!);
        }
        return tabIds;
      },
      { port, taxes: TAXES, windowId, titles }
    );

  /** Opens a window whose bread tabs Taber grouped, and a tab it left alone. */
  async function openGroupedWindow(page: Page, incognito: boolean) {
    await clearExtensionState(page);
    await sendMessageToExtension(page, { action: 'pause' });
    const windowId = await page.evaluate(
      async (incognito: boolean) =>
        (await chrome.windows.create({ incognito }))!.id!,
      incognito
    );
    const tabIds = await openTabs(page, windowId, [...BREAD, TAXES]);
    await sendMessageToExtension(page, { action: 'unpause' });
    await sendMessageToExtension(page, { action: 'regroup' });
    await wait(4000);

    const [{ groupId }] = await placement(page, tabIds);
    expect(groupId).not.toBe(NONE);
    expect(await placement(page, tabIds)).toEqual(
      [groupId, groupId, groupId, NONE].map((groupId) => ({
        groupId,
        windowId,
      }))
    );
    expect(await remembered(page)).toEqual({ added: {}, removed: [] });
    return { windowId, tabIds, groupId };
  }

  /** Opens another tab and waits until Taber has grouped again. */
  async function waitForNextGrouping(
    page: Page,
    windowId: number,
    title = 'Sourdough bread hydration chart'
  ) {
    const [tabId] = await openTabs(page, windowId, [title]);
    const openedAt = Date.now();
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const { taberSessionState } = (await chrome.storage.session.get(
              'taberSessionState'
            )) as any;
            return taberSessionState.lastCycleCompletedAt;
          }),
        { timeout: 20000 }
      )
      .toBeGreaterThan(openedAt);
    return tabId;
  }

  /** Drags a tab out, then opens tabs that are most like that tab. */
  async function expectNewTabsToJoin(page: Page, incognito = false) {
    const { windowId, tabIds, groupId } = await openGroupedWindow(
      page,
      incognito
    );
    const [out, ...rest] = tabIds;
    await drag(page, out, NONE);
    const joined = [];
    for (const kind of ['complete', 'absolute', 'total']) {
      joined.push(
        await waitForNextGrouping(
          page,
          windowId,
          `Sourdough bread recipe for ${kind} beginners`
        )
      );
      const expected = [NONE, groupId, groupId, NONE];
      expect(await placement(page, [out, ...rest, ...joined])).toEqual(
        [...expected, ...joined.map(() => groupId)].map((groupId) => ({
          groupId,
          windowId,
        }))
      );
    }
    return { windowId, groupId, out, joined };
  }

  test('should add new tabs to a group that a similar tab was dragged out of', async ({
    page,
  }) => {
    const { windowId, groupId, out } = await expectNewTabsToJoin(page);
    await sendMessageToExtension(page, { action: 'regroup' });
    expect(await placement(page, [out])).toEqual([{ groupId, windowId }]);
  });

  for (const [when, prepare] of Object.entries(WHEN)) {
    test(`should leave tabs dragged ${when} in place`, async ({ page }) => {
      const { windowId, tabIds, groupId } = await openGroupedWindow(
        page,
        false
      );
      await sendMessageToExtension(page, {
        action: 'setUsageData',
        enabled: true,
      });
      const [out, , , into] = tabIds;

      await prepare(page);
      await drag(page, out, NONE);
      await drag(page, into, groupId);
      await waitForNextGrouping(page, windowId);

      expect(await placement(page, tabIds)).toEqual(
        [NONE, groupId, groupId, groupId].map((groupId) => ({
          groupId,
          windowId,
        }))
      );
      expect(await remembered(page)).toEqual({
        added: { [into]: groupId },
        removed: [out],
      });
      const { usageData } = await page.evaluate(
        () => chrome.storage.local.get('usageData') as Promise<any>
      );
      expect(usageData).toMatchObject({ tabsMovedOut: 1, tabsMovedIn: 1 });
    });
  }

  test('should leave a tab dragged out and straight back in its group', async ({
    page,
  }) => {
    const { windowId, tabIds, groupId } = await openGroupedWindow(page, false);
    await stopWorker(page);
    await drag(page, tabIds[0], NONE);
    await drag(page, tabIds[0], groupId);
    expect((await placement(page, tabIds))[0]).toEqual({ groupId, windowId });
    await waitForNextGrouping(page, windowId);
    expect((await placement(page, tabIds))[0]).toEqual({ groupId, windowId });
  });

  test.describe('in private windows', () => {
    test.use({ allowPrivate: true });

    test('should add new tabs to a group that a similar tab was dragged out of', async ({
      page,
    }) => {
      await expectNewTabsToJoin(page, true);
    });

    test('should leave tabs dragged while the worker is asleep in place', async ({
      page,
    }) => {
      const { windowId, tabIds, groupId } = await openGroupedWindow(page, true);
      const [out, , , into] = tabIds;
      await stopWorker(page);
      await drag(page, out, NONE);
      await drag(page, into, groupId);
      await waitForNextGrouping(page, windowId);

      expect(await placement(page, tabIds)).toEqual(
        [NONE, groupId, groupId, groupId].map((groupId) => ({
          groupId,
          windowId,
        }))
      );
      const stored: any = await page.evaluate(() => chrome.storage.local.get());
      expect(JSON.stringify(stored)).not.toMatch(/sourdough|quarterly/i);
      const storedTabIds = stored.clusterState.flatMap(
        (cluster: { tabIds: number[] }) => cluster.tabIds
      );
      for (const tabId of tabIds) expect(storedTabIds).not.toContain(tabId);
    });
  });
});
