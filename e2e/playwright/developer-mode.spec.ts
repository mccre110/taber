// Developer mode in a real browser: what the log keeps, what never reaches it,
// and that Copy, Clear and turning it off work (cross-browser)
import {
  test,
  expect,
  launchChromiumWithExtension,
  waitForChromeWorker,
} from './fixtures';
import {
  clearExtensionState,
  createTab,
  openWindow,
  sendMessageToExtension,
  startTitleServer,
  stopWorker,
  wait,
} from './setup';
import { closeFirefoxSession, launchFirefoxSession } from './selenium-page';

type ExtensionPage = Parameters<typeof sendMessageToExtension>[0];

const NAMES = /falcon|harbor|localhost/i;
const PRIVATE_DATA = /quokka|zanzibar/i;

const stored = (page: ExtensionPage) =>
  page.evaluate(async () => ({
    local: await chrome.storage.local.get(),
    session: await chrome.storage.session.get(),
  }));

/** The log as saved, once its last entries have been written. */
const savedLog = async (page: ExtensionPage) => {
  await wait(500);
  const { session } = await stored(page);
  return JSON.stringify(session.developerLog ?? []);
};

const click = async (page: ExtensionPage, name: string) => {
  if (!('context' in page)) return page.click(name);
  await page
    .getByRole('button', { name, exact: true })
    .or(page.getByRole('switch', { name, exact: true }))
    .click();
};

const pageText = (page: ExtensionPage) =>
  page.evaluate(() => document.body.innerText);

const waitForText = (page: ExtensionPage, text: string | RegExp) =>
  expect.poll(() => pageText(page)).toMatch(text);

/** Pastes what is on the clipboard, as the user would into a chat. */
const paste = async (page: ExtensionPage): Promise<string> => {
  await page.evaluate(() => {
    const field = document.createElement('textarea');
    field.id = 'pasted';
    document.body.append(field);
    field.focus();
  });
  if ('context' in page) await page.keyboard.press('Control+V');
  else await page.paste();
  const value = () =>
    page.evaluate(
      () => document.querySelector<HTMLTextAreaElement>('#pasted')!.value
    );
  await expect.poll(value).not.toBe('');
  const text = await value();
  await page.evaluate(() => document.querySelector('#pasted')!.remove());
  return text;
};

const openDeveloperPage = async (page: ExtensionPage) => {
  const url = await page.evaluate(() =>
    chrome.runtime.getURL('pages/developer.html')
  );
  await page.goto(url);
  await page.waitForSelector('h1');
};

const turn = (page: ExtensionPage, enabled: boolean) =>
  sendMessageToExtension(page, { action: 'setDeveloperMode', enabled });

test.describe('Developer mode E2E', () => {
  let server: Awaited<ReturnType<typeof startTitleServer>>;
  let site: string;

  test.beforeAll(async () => {
    server = await startTitleServer();
    ({ site } = server);
  });
  test.afterAll(() => {
    server.close();
  });

  const openFalcons = async (page: ExtensionPage) => {
    for (const part of ['Guide', 'Map']) {
      const title = encodeURIComponent(`Falcon Harbor ${part}`);
      await createTab(page, `${site}/${title}?token=SECRET#SECRET`, false);
    }
    await wait(500);
  };

  test.describe('with normal windows', () => {
    test.beforeEach(async ({ page }) => {
      await clearExtensionState(page);
      await wait(500);
    });

    test('should log only while the switch in Settings is on', async ({
      page,
    }) => {
      await openFalcons(page);
      await sendMessageToExtension(page, { action: 'regroup' });
      expect(await savedLog(page)).toBe('[]');
      expect((await stored(page)).local).not.toHaveProperty('developerMode');

      await click(page, 'Settings');
      await waitForText(page, 'Developer mode');
      expect(await pageText(page)).not.toContain('Developer menu');
      await click(page, 'Developer mode');
      await waitForText(page, 'Developer menu');
      await sendMessageToExtension(page, { action: 'regroup' });
      const log = await savedLog(page);
      expect(log).toContain('Trigger: Group tabs now');
      expect(log).toContain('Falcon Harbor Guide');
      expect(log).not.toContain('SECRET');
      const { local } = await stored(page);
      expect(local.developerMode).toBe(true);
      expect(local).not.toHaveProperty('developerLog');

      await click(page, 'Developer menu');
      await waitForText(page, 'Finished the run in');

      await turn(page, false);
      await sendMessageToExtension(page, { action: 'regroup' });
      await wait(500);
      const after = await stored(page);
      expect(after.local).not.toHaveProperty('developerMode');
      expect(after.session).not.toHaveProperty('developerLog');
    });

    test('should copy, filter and clear the log', async ({ page }) => {
      await openFalcons(page);
      await turn(page, true);
      await sendMessageToExtension(page, { action: 'regroup' });
      await openDeveloperPage(page);
      await waitForText(page, 'Finished the run in');

      const copy = async (kind: string, names: string) => {
        const buttons = await page.evaluate(() =>
          [...document.querySelectorAll('button')].map((button) =>
            button.innerText.trim()
          )
        );
        const name = buttons.find((text) => text.startsWith(kind))!;
        await click(page, name);
        const count = name.match(/\d+/)![0];
        await waitForText(page, new RegExp(`Copied ${count} entr.*${names}`));
        return paste(page);
      };

      const plain = await copy('Copy all', 'left out');
      expect(plain).toContain('names are left out');
      expect(plain).toMatch(/Done: Create a group in window \d+ with 2 tabs/);
      expect(plain).not.toMatch(NAMES);

      await click(page, 'Copy titles and addresses too');
      await waitForText(page, 'Copies will include');
      const full = await copy('Copy all', 'including');
      expect(full).toContain('INCLUDES tab titles');
      expect(full).toContain('“Falcon Harbor Guide”');
      expect(full).toMatch(NAMES);
      expect(full).not.toContain('SECRET');

      await page.evaluate(() => {
        const select = document.querySelector<HTMLSelectElement>(
          'select[aria-label="Area"]'
        )!;
        select.value = 'groups';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      const filtered = await copy('Copy filtered', 'including');
      expect(filtered).toContain('[Groups]');
      expect(filtered).not.toContain('[Grouping runs]');

      await click(page, 'Clear');
      await waitForText(page, 'Clear the log?');
      await page.evaluate(() => {
        const dialog = document.querySelector('[role="alertdialog"]')!;
        [...dialog.querySelectorAll('button')]
          .find((button) => button.innerText.trim() === 'Clear')!
          .click();
      });
      await waitForText(page, 'Log cleared');
      expect(await savedLog(page)).not.toContain('Trigger: Group tabs now');
      expect((await stored(page)).local.developerMode).toBe(true);
    });

    test('should keep the log when the worker sleeps', async ({ page }) => {
      await openFalcons(page);
      await turn(page, true);
      await sendMessageToExtension(page, { action: 'regroup' });
      const before = JSON.parse(await savedLog(page));

      await stopWorker(page);
      await sendMessageToExtension(page, { action: 'regroup' });
      const after = JSON.parse(await savedLog(page));
      expect(after.slice(0, before.length)).toEqual(before);
      expect(after[before.length].message).toMatch(/^Taber woke up\. Cause: /);
    });

    test('should preview a run without changing anything', async ({ page }) => {
      await sendMessageToExtension(page, { action: 'pause' });
      await openFalcons(page);
      await openDeveloperPage(page);
      await turn(page, true);
      const groups = () => page.evaluate(() => chrome.tabGroups.query({}));

      await click(page, 'Preview');
      await waitForText(page, /Create a group “.+” in window \d+ with 2 tabs/);
      expect(await groups()).toHaveLength(0);
      await click(page, 'Run now');
      await waitForText(page, 'Done. The log has the details.');
      expect(await groups()).toHaveLength(1);
    });
  });

  test.describe('with private windows', () => {
    test.use({ allowPrivate: true });

    test('should never log private titles, addresses or group names', async ({
      page,
    }) => {
      await clearExtensionState(page);
      await turn(page, true);
      await openFalcons(page);
      const urls = ['Prices', 'Hours'].map(
        (part) =>
          `${site}/${encodeURIComponent(`Quokka Clinic Zanzibar ${part}`)}`
      );
      const { windowId, tabIds } = await openWindow(page, urls, true);
      await sendMessageToExtension(page, { action: 'regroup' });
      const [group] = await page.evaluate(
        async (id: number) => chrome.tabGroups.query({ windowId: id }),
        windowId
      );
      expect(group.title).toMatch(PRIVATE_DATA);

      await stopWorker(page);
      await page.evaluate(async (id: number) => {
        await chrome.tabs.remove(id);
      }, tabIds[0]);
      await wait(500);
      await sendMessageToExtension(page, { action: 'regroup' });

      const log = await savedLog(page);
      expect(log).toContain(`Private window ${windowId} has`);
      expect(log).toContain('Falcon Harbor');
      expect(log).not.toMatch(PRIVATE_DATA);

      const { result } = await sendMessageToExtension(page, {
        action: 'getDiagnostics',
      });
      expect(result).toContain(`Private window ${windowId}`);
      expect(result).not.toMatch(PRIVATE_DATA);
      expect(result).not.toMatch(NAMES);

      await openDeveloperPage(page);
      await waitForText(page, 'Finished the run in');
      expect(await pageText(page)).not.toMatch(PRIVATE_DATA);
      expect(await page.evaluate(() => document.body.textContent)).not.toMatch(
        PRIVATE_DATA
      );
    });
  });

  // Uses its own profile, because the browser is closed and opened again.
  // eslint-disable-next-line no-empty-pattern
  test('should delete the log when the browser closes', async ({}, testInfo) => {
    test.setTimeout(120000);
    const fill = async (page: ExtensionPage) => {
      await turn(page, true);
      await sendMessageToExtension(page, { action: 'regroup' });
      expect(await savedLog(page)).toContain('Developer mode was turned on');
    };
    const check = async (page: ExtensionPage) => {
      await sendMessageToExtension(page, { action: 'regroup' });
      const log = await savedLog(page);
      expect(log).toContain('Taber started for the first time');
      expect(log).not.toContain('Developer mode was turned on');
      expect((await stored(page)).local.developerMode).toBe(true);
    };

    if (testInfo.project.name === 'firefox') {
      const first = await launchFirefoxSession();
      await fill(first.page);
      await first.driver.quit();
      const second = await launchFirefoxSession(false, first.profileDir);
      await check(second.page);
      await closeFirefoxSession(second);
      return;
    }

    const open = async (userDataDir?: string) => {
      const launched = await launchChromiumWithExtension(userDataDir);
      const worker = await waitForChromeWorker(launched.context);
      const page = await launched.context.newPage();
      await page.goto(new URL('/pages/developer.html', worker.url()).href);
      return { ...launched, page };
    };
    const first = await open();
    await fill(first.page);
    await first.context.close();
    const second = await open(first.userDataDir);
    await check(second.page);
    await second.context.close();
  });
});
