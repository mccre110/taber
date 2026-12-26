import { Builder, By, Key, WebDriver } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

const GECKO_ID = 'taber@mccre110.github.io';

export interface FirefoxSession {
  driver: WebDriver;
  page: SeleniumPage;
  profileDir: string;
  extensionId: string;
}

export class SeleniumPage {
  constructor(private readonly driver: WebDriver) {}

  async waitForSelector(selector: string): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < 15000) {
      const found = await this.driver.executeScript(
        'return Boolean(document.querySelector(arguments[0]))',
        selector
      );
      if (found) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`Selector ${selector} not found`);
  }

  async evaluate<T, A = undefined>(
    fn: ((arg: A) => T | Promise<T>) | (() => T | Promise<T>),
    arg?: A
  ): Promise<T> {
    const result = await this.driver.executeAsyncScript(
      `
      const fn = (${fn.toString()});
      const arg = arguments[0];
      const hasArg = arguments[1];
      const done = arguments[2];
      Promise.resolve()
        .then(() => (hasArg ? fn(arg) : fn()))
        .then((value) => done({ ok: true, value }))
        .catch((error) => done({ ok: false, error: String(error && error.message ? error.message : error) }));
      `,
      arg,
      arg !== undefined
    );

    const payload = result as { ok: boolean; value: T; error?: string };
    if (!payload?.ok) {
      throw new Error(payload?.error || 'Firefox evaluate failed');
    }
    return payload.value;
  }

  async goto(url: string): Promise<void> {
    await this.driver.get(url);
  }

  /** A real click, unlike element.click(), so that it may use the clipboard. */
  async click(name: string): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < 15000) {
      for (const element of await this.driver.findElements(
        By.css('button, [role="switch"]')
      )) {
        if (
          (await element.getAccessibleName()) === name &&
          (await element.isEnabled())
        ) {
          await element.click();
          return;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`No button or switch is named ${name}`);
  }

  async paste(): Promise<void> {
    await this.driver
      .switchTo()
      .activeElement()
      .sendKeys(Key.chord(Key.CONTROL, 'v'));
  }

  /** Reloads the add-on, turns it off and on, or installs it over itself. */
  async restartExtension(how: 'reload' | 'disable' | 'update'): Promise<void> {
    const url = await this.driver.getCurrentUrl();
    // Firefox closes the add-on's own pages.
    await this.driver.switchTo().newWindow('tab');
    if (how === 'update') {
      await (this.driver as firefox.Driver).installWebExtension(
        path.join(process.cwd(), 'dist/firefox'),
        { permanent: false }
      );
    } else {
      await this.driver.setContext(firefox.Context.CHROME);
      try {
        await this.driver.executeAsyncScript(
          `
          const [id, how, done] = arguments;
          const { AddonManager } = ChromeUtils.importESModule(
            'resource://gre/modules/AddonManager.sys.mjs'
          );
          AddonManager.getAddonByID(id)
            .then(async (addon) => {
              if (how === 'reload') return addon.reload();
              await addon.disable();
              await addon.enable();
            })
            .then(done, done);
          `,
          GECKO_ID,
          how
        );
      } finally {
        await this.driver.setContext(firefox.Context.CONTENT);
      }
    }
    await this.driver.get(url);
    await this.waitForSelector('#root');
  }

  /** Puts the background script to sleep, as Firefox does after a while idle. */
  async stopBackground(): Promise<void> {
    await this.driver.setContext(firefox.Context.CHROME);
    try {
      const state = await this.driver.executeAsyncScript(
        `
        const done = arguments[1];
        const { extension } = WebExtensionPolicy.getByID(arguments[0]);
        extension
          .terminateBackground()
          .then(() => done(extension.backgroundState), (error) => done(String(error)));
        `,
        GECKO_ID
      );
      if (state !== 'stopped') {
        throw new Error(`The background script is ${state}, not stopped`);
      }
    } finally {
      await this.driver.setContext(firefox.Context.CONTENT);
    }
  }
}

function firefoxBinary(): string {
  const playwrightFirefox = path.join(os.homedir(), '.cache/ms-playwright');
  if (fs.existsSync(playwrightFirefox)) {
    const match = fs
      .readdirSync(playwrightFirefox)
      .find((entry) => entry.startsWith('firefox-'));
    if (match) {
      const binary = path.join(playwrightFirefox, match, 'firefox', 'firefox');
      if (fs.existsSync(binary)) {
        return binary;
      }
    }
  }
  return 'firefox';
}

function readAddonUuid(profileDir: string, geckoId: string): string {
  const prefs = fs.readFileSync(path.join(profileDir, 'prefs.js'), 'utf8');
  const escaped = geckoId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = prefs.match(new RegExp(`${escaped}\\\\":\\\\"([0-9a-f-]{36})`));
  if (!match) {
    throw new Error(`Could not find Firefox UUID for ${geckoId}`);
  }
  return match[1];
}

export async function launchFirefoxSession(
  allowPrivateBrowsing = false,
  profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taber-firefox-'))
): Promise<FirefoxSession> {
  const extensionDir = path.join(process.cwd(), 'dist/firefox');
  if (!fs.existsSync(path.join(extensionDir, 'manifest.json'))) {
    throw new Error(
      'dist/firefox is missing. Run npm run build:firefox first.'
    );
  }

  const options = new firefox.Options();
  options.setBinary(firefoxBinary());
  options.addArguments('-profile', profileDir);
  options.setPreference('xpinstall.signatures.required', false);
  options.setPreference('extensions.autoDisableScopes', 0);
  // Closing Firefox uninstalls a temporary add-on. This keeps its
  // storage.local for the next session, as a normal install does.
  options.setPreference(
    'extensions.webextensions.keepStorageOnUninstall',
    true
  );
  options.setPreference('extensions.webextensions.keepUuidOnUninstall', true);

  // Firefox 153+ blocks WebDriver navigation to moz-extension:// pages unless
  // system access is enabled. Playwright 1.66 ships Firefox 162, which needs
  // this for the popup the rest of the suite drives.
  const driverEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) {
      driverEnv[key] = value;
    }
  }
  driverEnv.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS = '1';

  const service = new firefox.ServiceBuilder()
    .addArguments('--allow-system-access')
    .setEnvironment(driverEnv);

  const driver = await new Builder()
    .forBrowser('firefox')
    .setFirefoxOptions(options)
    .setFirefoxService(service)
    .build();

  await driver.installWebExtension(extensionDir, {
    permanent: false,
    allowPrivateBrowsing,
  });
  await new Promise((resolve) => setTimeout(resolve, 1000));

  const extensionId = readAddonUuid(profileDir, GECKO_ID);
  const manifest = JSON.parse(
    fs.readFileSync(path.join(extensionDir, 'manifest.json'), 'utf8')
  ) as { action?: { default_popup?: string } };
  const popupFile = manifest.action?.default_popup || 'popup.html';
  await driver.get(`moz-extension://${extensionId}/${popupFile}`);

  const page = new SeleniumPage(driver);
  await page.waitForSelector('#root');

  return { driver, page, profileDir, extensionId };
}

export async function closeFirefoxSession(
  session: FirefoxSession
): Promise<void> {
  await session.driver.quit();
  fs.rmSync(session.profileDir, { recursive: true, force: true });
}
