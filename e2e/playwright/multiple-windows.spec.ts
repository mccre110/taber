// Several windows in a real browser: Taber groups tabs in the window they are
// in, even when another window has the focus (cross-browser)
import http from 'http';
import type { AddressInfo } from 'net';
import { test, expect } from './fixtures';
import { wait, sendMessageToExtension, clearExtensionState } from './setup';

type Page = Parameters<typeof sendMessageToExtension>[0];

const FALCON = ['Falcon Migration Guide', 'Falcon Migration Map'];
const MORE_FALCON = ['Falcon Migration Notes', 'Falcon Migration Plan'];
const QUOKKA = ['Quokka Clinic Zanzibar', 'Quokka Clinic Zanzibar Prices'];
const RECIPE = 'Sourdough Bread Recipe';
const VIOLIN = 'Violin Tuning Lesson';

// Automatic runs start 3 seconds after the last tab event.
const AUTOMATIC_RUN_MS = 7000;

interface Window {
  id: number;
  tabIds: number[];
}

let server: http.Server;
let site: string;

test.beforeAll(async () => {
  server = http.createServer((request, response) => {
    const title = decodeURIComponent(request.url!.slice(1));
    response.setHeader('Content-Type', 'text/html');
    response.end(`<title>${title}</title>`);
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  site = `http://localhost:${(server.address() as AddressInfo).port}`;
});

test.afterAll(() => {
  server.close();
});

/** Opens tabs in this window, or in a new one that takes the focus. */
const openTabs = (
  page: Page,
  titles: string[],
  where: 'here' | 'new' | 'private'
): Promise<Window> =>
  page.evaluate(
    async ({ site, titles, where }) => {
      const urls = titles.map(
        (title) => `${site}/${encodeURIComponent(title)}`
      );
      const id =
        where === 'here'
          ? (await chrome.windows.getCurrent()).id!
          : (await chrome.windows.create({ incognito: where === 'private' }))!
              .id!;
      const [blank] = await chrome.tabs.query({ windowId: id });
      const tabIds: number[] = [];
      for (const url of urls) {
        const tab = await chrome.tabs.create({
          windowId: id,
          url,
          active: false,
        });
        tabIds.push(tab.id!);
      }
      if (where !== 'here') {
        await chrome.tabs.update(tabIds[0], { active: true });
        await chrome.tabs.remove(blank.id!);
      }
      // Firefox can report a tab as complete while its title is still the URL.
      for (const [index, tabId] of tabIds.entries()) {
        while ((await chrome.tabs.get(tabId)).title !== titles[index]) {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
      return { id, tabIds };
    },
    { site, titles, where }
  );

const focusThisWindow = (page: Page) =>
  page.evaluate(async () => {
    const id = (await chrome.windows.getCurrent()).id!;
    await chrome.windows.update(id, { focused: true });
    while ((await chrome.windows.getLastFocused()).id !== id) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  });

/** Window and group of each tab. A group id of -1 means none. */
const placesOf = (page: Page, { tabIds }: Window) =>
  page.evaluate(
    async (ids: number[]) =>
      Promise.all(
        ids.map(async (id) => {
          const { windowId, groupId } = await chrome.tabs.get(id);
          return { windowId, groupId };
        })
      ),
    tabIds
  );

async function expectInOwnWindow(page: Page, window: Window) {
  const places = await placesOf(page, window);
  expect(places.map(({ windowId }) => windowId)).toEqual(
    window.tabIds.map(() => window.id)
  );
  return places.map(({ groupId }) => groupId);
}

/** The first two tabs must share a group in the window they were opened in. */
async function expectPairGrouped(page: Page, window: Window) {
  const [first, second] = await expectInOwnWindow(page, window);
  expect(first).toBeGreaterThan(-1);
  expect(second).toBe(first);
}

const triggers = {
  'an automatic run': async (page: Page) => {
    await sendMessageToExtension(page, { action: 'unpause' });
    await openTabs(page, ['Glacier Hiking Weather'], 'here');
    await wait(AUTOMATIC_RUN_MS);
  },
  '"Group tabs now"': async (page: Page) => {
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('button')].find((element) =>
        element.textContent?.includes('Group tabs now')
      );
      button!.click();
    });
    await wait(3000);
  },
};

const layouts = [
  { name: 'only in the other window', here: [RECIPE], other: FALCON },
  { name: 'in each window', here: QUOKKA, other: FALCON },
  { name: 'on one topic in each window', here: MORE_FALCON, other: FALCON },
];

test.describe('Multiple windows E2E', () => {
  test.beforeEach(async ({ page }) => {
    await clearExtensionState(page);
    await sendMessageToExtension(page, { action: 'pause' });
    await wait(500);
  });

  for (const [trigger, run] of Object.entries(triggers)) {
    for (const { name, here, other } of layouts) {
      test(`${trigger} should group in place related tabs ${name}`, async ({
        page,
      }) => {
        const first = await openTabs(page, here, 'here');
        const second = await openTabs(page, [...other, VIOLIN], 'new');
        await focusThisWindow(page);
        await run(page);

        await expectPairGrouped(page, second);
        if (here.length > 1) await expectPairGrouped(page, first);
      });
    }

    test(`${trigger} should not close a window that holds only one group`, async ({
      page,
    }) => {
      await openTabs(page, [RECIPE], 'here');
      const second = await openTabs(page, FALCON, 'new');
      await focusThisWindow(page);
      await run(page);
      await expectPairGrouped(page, second);
    });

    test(`${trigger} should leave related tabs split across windows apart`, async ({
      page,
    }) => {
      const first = await openTabs(page, [FALCON[0], RECIPE], 'here');
      const second = await openTabs(page, [FALCON[1], VIOLIN], 'new');
      await focusThisWindow(page);
      await run(page);
      await expectInOwnWindow(page, first);
      await expectInOwnWindow(page, second);
    });
  }

  test('should group in place when the user switches windows a second later', async ({
    page,
  }) => {
    await sendMessageToExtension(page, { action: 'unpause' });
    const second = await openTabs(page, [...FALCON, VIOLIN], 'new');
    await wait(1000);
    await focusThisWindow(page);
    await wait(AUTOMATIC_RUN_MS);
    await expectPairGrouped(page, second);
  });

  test('should reopen a saved group in the window that asked for it', async ({
    page,
  }) => {
    const here = await openTabs(page, FALCON, 'here');
    await sendMessageToExtension(page, { action: 'regroup' });
    const [{ groupId }] = await placesOf(page, here);
    await sendMessageToExtension(page, { action: 'minimizeGroup', groupId });

    await openTabs(page, [VIOLIN], 'new');
    const reopened = await page.evaluate(async (windowId: number) => {
      const { savedGroups } = await chrome.storage.local.get('savedGroups');
      await chrome.runtime.sendMessage({
        action: 'restoreGroup',
        id: savedGroups[0].id,
        windowId,
      });
      const [group] = await chrome.tabGroups.query({});
      const tabs = await chrome.tabs.query({ groupId: group.id });
      return { id: windowId, tabIds: tabs.map((tab) => tab.id!) };
    }, here.id);
    expect(reopened.tabIds).toHaveLength(2);
    await expectPairGrouped(page, reopened);
  });
});

test.describe('A normal and a private window E2E', () => {
  test.use({ allowPrivate: true });

  for (const [trigger, run] of Object.entries(triggers)) {
    test(`${trigger} should group both`, async ({ page }) => {
      await clearExtensionState(page);
      await sendMessageToExtension(page, { action: 'pause' });
      await wait(500);
      const normal = await openTabs(page, FALCON, 'here');
      const secret = await openTabs(page, [...QUOKKA, VIOLIN], 'private');
      await focusThisWindow(page);
      await run(page);
      await expectPairGrouped(page, normal);
      await expectPairGrouped(page, secret);
    });
  }
});
