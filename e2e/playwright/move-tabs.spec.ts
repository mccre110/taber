// Tabs and groups can be moved from the popup and the new tab page, and Taber
// treats those moves like a drag in the browser (cross-browser)
import { test, expect } from './fixtures';
import {
  wait,
  sendMessageToExtension,
  clearExtensionState,
  builtPopupPath,
  startTitleServer,
} from './setup';

type Page = Parameters<typeof sendMessageToExtension>[0];

const NONE = -1;
const BREAD = [
  'Sourdough bread recipe for beginners',
  'Best sourdough bread baking tips',
  'Sourdough bread scoring guide',
];
const TAXES = [
  'Quarterly tax filing deadline',
  'Quarterly tax payment voucher',
];

const placement = (page: Page, tabIds: number[]) =>
  page.evaluate(async (ids: number[]) => {
    const tabs = await Promise.all(ids.map((id) => chrome.tabs.get(id)));
    return tabs.map(({ groupId, index }) => ({ groupId, index }));
  }, tabIds);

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

async function pressAlt(page: Page, title: string, key: string) {
  await page.evaluate(
    ({ title, key }) => {
      const button = [...document.querySelectorAll('button')].find((node) =>
        node.textContent?.includes(title)
      );
      if (!button) throw new Error(`No button for ${title}`);
      (button as HTMLButtonElement).focus();
      button.dispatchEvent(
        new KeyboardEvent('keydown', {
          key,
          altKey: true,
          bubbles: true,
        })
      );
    },
    { title, key }
  );
  await wait(400);
}

async function dragTitle(page: Page, from: string, to: string) {
  await page.evaluate(
    ({ from, to }) => {
      const find = (title: string) => {
        const node = [...document.querySelectorAll('button')].find(
          (candidate) =>
            candidate.textContent?.includes(title) &&
            !candidate.getAttribute('aria-label')
        );
        if (!node) throw new Error(`No target for ${title}`);
        return node;
      };
      const source = find(from);
      const target = find(to);
      const start = source.getBoundingClientRect();
      const end = target.getBoundingClientRect();
      const fire = (type: string, x: number, y: number, el: Element) =>
        el.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            clientX: x,
            clientY: y,
            button: 0,
            pointerId: 1,
          })
        );
      fire('pointerdown', start.left + 8, start.top + 8, source);
      fire('pointermove', end.left + 8, end.top + end.height / 2, target);
      fire('pointerup', end.left + 8, end.top + end.height / 2, target);
    },
    { from, to }
  );
  await wait(800);
}

test.describe('Move tabs E2E', () => {
  let server: Awaited<ReturnType<typeof startTitleServer>>;

  test.beforeAll(async () => {
    server = await startTitleServer();
  });

  test.afterAll(() => {
    server.close();
  });

  const openPopup = async (page: Page, extensionId: string) => {
    if (!('context' in page)) return;
    await page.goto(
      `chrome-extension://${extensionId}/${builtPopupPath('chrome')}`
    );
    await page.waitForSelector('#root');
  };

  const openTitled = (page: Page, titles: string[]) =>
    page.evaluate(
      async ({ site, titles }) => {
        const windowId = (await chrome.windows.getCurrent()).id!;
        const tabIds: number[] = [];
        for (const title of titles) {
          const { id } = await chrome.tabs.create({
            windowId,
            url: `${title.startsWith('Quarterly') ? site.replace('localhost', '127.0.0.1') : site}/${encodeURIComponent(title)}`,
            active: false,
          });
          while ((await chrome.tabs.get(id!)).title !== title) {
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
          tabIds.push(id!);
        }
        return tabIds;
      },
      { site: server.site, titles }
    );

  test('moves a tab from the popup and leaves it there', async ({
    page,
    extensionId,
  }) => {
    await clearExtensionState(page);
    await sendMessageToExtension(page, { action: 'pause' });
    const tabIds = await openTitled(page, [...BREAD, ...TAXES]);

    await sendMessageToExtension(page, { action: 'unpause' });
    await sendMessageToExtension(page, { action: 'regroup' });
    await wait(4000);

    const before = await placement(page, tabIds);
    const breadGroup = before[0].groupId;
    const taxGroup = before[3].groupId;
    expect(breadGroup).not.toBe(NONE);
    expect(taxGroup).not.toBe(NONE);
    expect(taxGroup).not.toBe(breadGroup);

    await openPopup(page, extensionId);

    await pressAlt(page, BREAD[0], 'ArrowLeft');
    expect((await placement(page, [tabIds[0]]))[0].groupId).toBe(NONE);
    expect(await remembered(page)).toMatchObject({
      removed: [tabIds[0]],
    });

    await pressAlt(page, TAXES[0], 'ArrowUp');
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(1000);
    expect((await placement(page, [tabIds[0]]))[0].groupId).toBe(NONE);
  });

  test('moves a tab from the new tab page into another group', async ({
    page,
    extensionId,
  }) => {
    await clearExtensionState(page);
    await sendMessageToExtension(page, { action: 'pause' });
    const tabIds = await openTitled(page, [...BREAD, ...TAXES]);
    await sendMessageToExtension(page, { action: 'unpause' });
    await sendMessageToExtension(page, { action: 'regroup' });
    await wait(4000);

    const newtab =
      'context' in page
        ? `chrome-extension://${extensionId}/chrome_url_overrides/newtab.html`
        : await page.evaluate(() => {
            const { host } = new URL(location.href);
            return `moz-extension://${host}/chrome_url_overrides/newtab.html`;
          });
    await page.goto(newtab);
    await page.waitForSelector('#root');
    await wait(500);

    await dragTitle(page, TAXES[0], BREAD[0]);
    const moved = await placement(page, [tabIds[3], tabIds[0]]);
    expect(moved[0].groupId).toBe(moved[1].groupId);
    expect(moved[0].groupId).not.toBe(NONE);
    expect(await remembered(page)).toMatchObject({
      added: { [tabIds[3]]: moved[0].groupId },
    });

    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(1000);
    expect((await placement(page, [tabIds[3]]))[0].groupId).toBe(
      moved[0].groupId
    );
  });

  test('drags a tab in the popup into another group', async ({
    page,
    extensionId,
  }) => {
    await clearExtensionState(page);
    await sendMessageToExtension(page, { action: 'pause' });
    const tabIds = await openTitled(page, [...BREAD, ...TAXES]);
    await sendMessageToExtension(page, { action: 'unpause' });
    await sendMessageToExtension(page, { action: 'regroup' });
    await wait(4000);

    await openPopup(page, extensionId);

    await dragTitle(page, TAXES[0], BREAD[0]);
    const moved = await placement(page, [tabIds[3], tabIds[0]]);
    expect(moved[0].groupId).toBe(moved[1].groupId);
    expect(moved[0].groupId).not.toBe(NONE);
    expect(await remembered(page)).toMatchObject({
      added: { [tabIds[3]]: moved[0].groupId },
    });
  });

  test('moves a whole group from the popup', async ({ page, extensionId }) => {
    await clearExtensionState(page);
    await sendMessageToExtension(page, { action: 'pause' });
    const tabIds = await openTitled(page, [...BREAD, ...TAXES]);
    await sendMessageToExtension(page, { action: 'unpause' });
    await sendMessageToExtension(page, { action: 'regroup' });
    await wait(4000);

    const before = await placement(page, tabIds);
    expect(before[0].index).toBeLessThan(before[3].index);

    await openPopup(page, extensionId);

    const groupTitle = await page.evaluate(async (id: number) => {
      const tab = await chrome.tabs.get(id);
      const group = await chrome.tabGroups.get(tab.groupId);
      return group.title || 'Unnamed group';
    }, tabIds[0]);

    await pressAlt(page, groupTitle, 'ArrowDown');
    const after = await placement(page, tabIds);
    expect(after[0].index).toBeGreaterThan(after[3].index);
    expect(after[0].groupId).toBe(before[0].groupId);
    expect(after[3].groupId).toBe(before[3].groupId);
  });
});
