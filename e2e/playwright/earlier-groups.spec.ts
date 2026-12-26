// Taber continues with the groups it made before an update, a reload, being
// turned off and on, or a browser restart (cross-browser)
import type { BrowserContext, Page as ChromePage } from '@playwright/test';
import fs from 'fs';
import { launchChromiumWithExtension, test, expect } from './fixtures';
import {
  builtPopupPath,
  clearExtensionState,
  openWindow,
  sendMessageToExtension,
  startTitleServer,
  stopWorker,
  wait,
} from './setup';

type Page = Parameters<typeof sendMessageToExtension>[0];

const RELATED = [
  'Sourdough bread recipe for beginners',
  'Best sourdough bread baking tips',
  'Sourdough bread scoring guide',
];
const DRAGGED_OUT = RELATED[2];
const DRAGGED_IN = 'Quarterly tax filing deadline';
const MINE = ['Violin tuning lesson', 'Violin bow repair'];
const NEW = 'Sourdough bread hydration chart';

/** Which titles are in each group, and which are in none. */
const layout = (page: Page) =>
  page.evaluate(async () => {
    const groups = await chrome.tabGroups.query({});
    const tabs = (await chrome.tabs.query({})).filter(({ url }) =>
      url?.startsWith('http://')
    );
    const titlesIn = (groupId: number) =>
      tabs
        .filter((tab) => tab.groupId === groupId)
        .map((tab) => tab.title)
        .sort();
    return {
      groups: groups
        .map(({ id, title }) => ({ title, tabs: titlesIn(id) }))
        .filter(({ tabs }) => tabs.length > 0)
        .sort((a, b) => a.title!.localeCompare(b.title!)),
      loose: titlesIn(-1),
    };
  });

const popupUrl = (page: ChromePage) =>
  `chrome-extension://${new URL(page.url()).host}/${builtPopupPath('chrome')}`;

async function restartInChrome(
  page: ChromePage,
  how: 'reload' | 'disable'
): Promise<ChromePage> {
  const popup = popupUrl(page);
  const settings = await page.context().newPage();
  await settings.goto('chrome://extensions');
  await settings.evaluate(
    async ({ id, how }) => {
      const { developerPrivate, management } = chrome as any;
      await developerPrivate.updateProfileConfiguration({
        inDeveloperMode: true,
      });
      if (how === 'reload') {
        await developerPrivate.reload(id, { failQuietly: true });
      } else {
        await management.setEnabled(id, false);
        await management.setEnabled(id, true);
      }
      while (
        (await developerPrivate.getExtensionInfo(id)).state !== 'ENABLED'
      ) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    },
    { id: new URL(popup).host, how }
  );
  const next = await page.context().newPage();
  await next.goto(popup);
  await next.waitForSelector('#root');
  await settings.close();
  return next;
}

const restartTaber = async (
  page: Page,
  how: 'reload' | 'disable' | 'update'
): Promise<Page> => {
  if ('context' in page) {
    return restartInChrome(page, how === 'disable' ? how : 'reload');
  }
  await page.restartExtension(how);
  return page;
};

test.describe('Earlier groups E2E', () => {
  let server: Awaited<ReturnType<typeof startTitleServer>>;

  test.beforeAll(async () => {
    server = await startTitleServer();
  });

  test.afterAll(() => {
    server.close();
  });

  // On another site, or it can match the related tabs by its address.
  const address = (title: string) =>
    `${title === DRAGGED_IN ? server.site.replace('localhost', '127.0.0.1') : server.site}/${encodeURIComponent(title)}`;

  /** Two groups, one of them the user's, and two tabs the user dragged. */
  async function setUp(page: Page): Promise<string> {
    await clearExtensionState(page);
    await sendMessageToExtension(page, {
      action: 'setDeveloperMode',
      enabled: true,
    });
    await sendMessageToExtension(page, { action: 'pause' });
    const { tabIds } = await openWindow(
      page,
      [...RELATED, DRAGGED_IN, ...MINE].map(address),
      false
    );
    await page.evaluate(async (ids: number[]) => {
      const groupId = await chrome.tabs.group({
        tabIds: ids as [number, ...number[]],
        createProperties: {
          windowId: (await chrome.tabs.get(ids[0])).windowId,
        },
      });
      await chrome.tabGroups.update(groupId, {
        title: 'A user group',
        color: 'red',
      });
    }, tabIds.slice(4));
    await sendMessageToExtension(page, { action: 'unpause' });
    await sendMessageToExtension(page, { action: 'regroup' });
    expect((await layout(page)).loose).toEqual([DRAGGED_IN]);

    await page.evaluate(
      async ([out, into, related]: number[]) => {
        const { groupId } = await chrome.tabs.get(related);
        await chrome.tabs.ungroup(out);
        await chrome.tabs.group({ groupId, tabIds: into });
      },
      [tabIds[2], tabIds[3], tabIds[0]]
    );
    await wait(500);
    await sendMessageToExtension(page, { action: 'runClustering' });

    const { groups, loose } = await layout(page);
    expect(groups.map(({ tabs }) => tabs)).toEqual([
      [...MINE].sort(),
      [RELATED[0], RELATED[1], DRAGGED_IN].sort(),
    ]);
    expect(loose).toEqual([DRAGGED_OUT]);
    return groups[1].title!;
  }

  async function expectOneGroup(page: Page, title: string): Promise<void> {
    await page.evaluate(async (url: string) => {
      const [{ windowId }] = await chrome.tabs.query({ title: 'Violin*' });
      const { id } = await chrome.tabs.create({ windowId, url, active: false });
      while (!(await chrome.tabs.get(id!)).title?.startsWith('Sourdough')) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }, address(NEW));
    await sendMessageToExtension(page, { action: 'runClustering' });
    await sendMessageToExtension(page, { action: 'runClustering' });

    expect(await layout(page)).toEqual({
      groups: [
        { title: 'A user group', tabs: [...MINE].sort() },
        {
          title,
          tabs: [RELATED[0], RELATED[1], DRAGGED_IN, NEW].sort(),
        },
      ],
      loose: [DRAGGED_OUT],
    });
    const { developerLog } = (await page.evaluate(() =>
      chrome.storage.session.get('developerLog')
    )) as any;
    const recognized = developerLog.filter(({ message }: any) =>
      message.startsWith('Recognized group')
    );
    expect(recognized).toHaveLength(1);
  }

  /** Chrome gives a tab a new id when it suspends it. */
  async function suspendRelated(page: Page): Promise<void> {
    await page.evaluate(async () => {
      const tabs = await chrome.tabs.query({ title: '*bread*' });
      await Promise.all(tabs.map(({ id }) => chrome.tabs.discard(id)));
    });
    await wait(1000);
  }

  for (const how of ['reload', 'disable', 'update'] as const) {
    test(`should continue with its groups after Taber's ${how}`, async ({
      page,
    }, { project }) => {
      test.skip(
        how === 'update' && project.name === 'chromium',
        'Chrome only updates packed extensions. It clears the same data.'
      );
      const title = await setUp(page);
      await expectOneGroup(await restartTaber(page, how), title);
    });
  }

  test('should remember its groups when paused and asleep', async ({
    page,
  }) => {
    const title = await setUp(page);
    await sendMessageToExtension(page, { action: 'pause' });
    const next = await restartTaber(page, 'reload');
    await sendMessageToExtension(next, { action: 'getPauseState' });
    await wait(1000);
    await stopWorker(next);
    await sendMessageToExtension(next, { action: 'unpause' });
    await expectOneGroup(next, title);
  });

  test('should continue with a group that was suspended before', async ({
    page,
  }) => {
    const title = await setUp(page);
    await suspendRelated(page);
    await expectOneGroup(await restartTaber(page, 'reload'), title);
  });

  test('should follow tabs that are suspended before the first run', async ({
    page,
  }) => {
    const title = await setUp(page);
    await sendMessageToExtension(page, { action: 'pause' });
    const next = await restartTaber(page, 'reload');
    await sendMessageToExtension(next, { action: 'getPauseState' });
    await wait(1000);
    await suspendRelated(next);
    await sendMessageToExtension(next, { action: 'unpause' });
    await expectOneGroup(next, title);
  });

  test('should continue with its groups after a browser restart', async ({
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    browserName,
  }, { project }) => {
    test.skip(
      project.name === 'firefox',
      'Firefox only keeps signed add-ons when it restarts.'
    );
    const openPopup = async (context: BrowserContext) => {
      const worker =
        context.serviceWorkers()[0] ??
        (await context.waitForEvent('serviceworker'));
      const page = await context.newPage();
      await page.goto(
        `chrome-extension://${new URL(worker.url()).host}/${builtPopupPath('chrome')}`
      );
      await page.waitForSelector('#root');
      return page;
    };
    const { context, userDataDir } = await launchChromiumWithExtension();
    const page = await openPopup(context);
    const title = await setUp(page);
    await suspendRelated(page);
    const cdp = await context.browser()!.newBrowserCDPSession();
    const closed = context.waitForEvent('close');
    await cdp.send('Browser.close').catch(() => {});
    await closed;

    const again = await launchChromiumWithExtension(userDataDir, [
      '--restore-last-session',
    ]);
    try {
      await expectOneGroup(await openPopup(again.context), title);
    } finally {
      await again.context.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });
});
