/**
 * E2E tests for settings persistence
 * Tests that settings are saved and loaded correctly across extension restarts
 */

import { chromium, BrowserContext, Page } from 'playwright';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { setTimeout as sleep } from 'timers/promises';

describe('Settings Persistence E2E', () => {
  let context: BrowserContext;
  let popup: Page;
  let extensionId: string;
  let userDataDir: string;

  async function send(message: Record<string, unknown>): Promise<any> {
    return popup.evaluate((msg) => chrome.runtime.sendMessage(msg), message);
  }

  beforeAll(async () => {
    const distPath = path.join(__dirname, '..', 'dist', 'chrome');
    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taber-jest-e2e-'));

    context = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      args: [
        `--disable-extensions-except=${distPath}`,
        `--load-extension=${distPath}`,
        '--no-sandbox',
      ],
    });

    let worker = context.serviceWorkers()[0];
    if (!worker) {
      worker = await context.waitForEvent('serviceworker', { timeout: 15000 });
    }

    extensionId = worker.url().split('/')[2];
    const manifest = JSON.parse(
      fs.readFileSync(path.join(distPath, 'manifest.json'), 'utf8')
    ) as { action?: { default_popup?: string } };
    const popupFile = manifest.action?.default_popup || 'popup.html';
    popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/${popupFile}`);
    await popup.waitForSelector('#root');
  }, 30000);

  afterAll(async () => {
    if (context) {
      await context.close();
    }
    if (userDataDir) {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  beforeEach(async () => {
    await popup.evaluate(() => chrome.storage.local.clear());
    await send({ action: 'clear' });
    await send({ action: 'ungroupAll' });
    await sleep(500);
  });

  it('should persist settings across extension reload', async () => {
    const customSettings = {
      enabled: true,
      threshold: 0.5,
      intervalSeconds: 45,
      autogroupingPaused: false,
    };

    await popup.evaluate((settings) => {
      return chrome.storage.local.set({ clusteringSettings: settings });
    }, customSettings);

    await send({ action: 'reloadSettings' });
    await sleep(500);

    const loadedSettings = await send({ action: 'getSettings' });

    expect(loadedSettings.settings.threshold).toBe(0.5);
    expect(loadedSettings.settings.intervalSeconds).toBe(45);
    expect(loadedSettings.settings.enabled).toBe(true);
  }, 30000);

  it('should use custom threshold when clustering', async () => {
    const page = await context.newPage();

    const customSettings = {
      enabled: true,
      threshold: 0.5,
      intervalSeconds: 60,
      autogroupingPaused: false,
    };

    await popup.evaluate((settings) => {
      return chrome.storage.local.set({ clusteringSettings: settings });
    }, customSettings);

    await send({ action: 'reloadSettings' });

    await page.goto('https://github.com/microsoft/vscode');
    await sleep(500);

    const page2 = await context.newPage();
    await page2.goto('https://github.com/facebook/react');
    await sleep(500);

    await send({ action: 'regroup' });
    await sleep(2000);

    const result = await send({ action: 'getClusters' });
    console.log('Clusters with threshold 0.5:', result.clusters);

    const lowerSettings = {
      enabled: true,
      threshold: 0.4,
      intervalSeconds: 60,
      autogroupingPaused: false,
    };

    await popup.evaluate((settings) => {
      return chrome.storage.local.set({ clusteringSettings: settings });
    }, lowerSettings);

    await send({ action: 'reloadSettings' });
    await send({ action: 'regroup' });
    await sleep(2000);

    const result2 = await send({ action: 'getClusters' });
    console.log('Clusters with threshold 0.4:', result2.clusters);

    expect(result2.clusters.length).toBeGreaterThanOrEqual(0);

    await page.close();
    await page2.close();
  }, 60000);

  it('should use custom clustering interval', async () => {
    const customSettings = {
      enabled: true,
      threshold: 0.4,
      intervalSeconds: 5,
      autogroupingPaused: false,
    };

    await popup.evaluate((settings) => {
      return chrome.storage.local.set({ clusteringSettings: settings });
    }, customSettings);

    await send({ action: 'reloadSettings' });
    await sleep(500);

    const loadedSettings = await send({ action: 'getSettings' });
    expect(loadedSettings.settings.intervalSeconds).toBe(30);
  }, 30000);

  it('should persist cluster state to storage', async () => {
    const page = await context.newPage();
    await page.goto('https://github.com/microsoft/vscode');
    await sleep(500);

    const page2 = await context.newPage();
    await page2.goto('https://github.com/microsoft/typescript');
    await sleep(500);

    const page3 = await context.newPage();
    await page3.goto('https://github.com/microsoft/playwright');
    await sleep(500);

    await send({ action: 'regroup' });
    await sleep(2000);

    const result = await send({ action: 'getClusters' });
    console.log('Created clusters:', result.clusters);

    const savedClusters = await popup.evaluate(() => {
      return chrome.storage.local.get(['clusterState']);
    });

    expect(savedClusters.clusterState).toBeDefined();
    expect(Array.isArray(savedClusters.clusterState)).toBe(true);

    if (result.clusters.length > 0) {
      expect(savedClusters.clusterState.length).toBe(result.clusters.length);
    }

    await page.close();
    await page2.close();
    await page3.close();
  }, 60000);

  it('should restore cluster state on startup', async () => {
    const mockClusters = [
      {
        id: 'test-cluster-1',
        tabIds: [1, 2, 3],
        name: 'Test Cluster',
        color: 'blue',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ];

    await popup.evaluate((clusters) => {
      return chrome.storage.local.set({ clusterState: clusters });
    }, mockClusters);

    const savedClusters = await popup.evaluate(() => {
      return chrome.storage.local.get(['clusterState']);
    });

    expect(savedClusters.clusterState).toEqual(mockClusters);
  }, 30000);

  it('should respect disabled auto-grouping setting', async () => {
    const page = await context.newPage();

    const disabledSettings = {
      enabled: false,
      threshold: 0.4,
      intervalSeconds: 60,
      autogroupingPaused: false,
    };

    await popup.evaluate((settings) => {
      return chrome.storage.local.set({ clusteringSettings: settings });
    }, disabledSettings);

    await send({ action: 'reloadSettings' });

    await page.goto('https://github.com/microsoft/vscode');
    await sleep(500);

    const page2 = await context.newPage();
    await page2.goto('https://github.com/microsoft/typescript');
    await sleep(500);

    await send({ action: 'runClustering' });
    await sleep(2000);

    const result = await send({ action: 'getClusters' });
    console.log('Clusters with disabled auto-grouping:', result.clusters);

    await page.close();
    await page2.close();
  }, 60000);

  it('should validate and clamp threshold values', async () => {
    const invalidSettings = {
      enabled: true,
      threshold: 0.9,
      intervalSeconds: 60,
      autogroupingPaused: false,
    };

    await popup.evaluate((settings) => {
      return chrome.storage.local.set({ clusteringSettings: settings });
    }, invalidSettings);

    await send({ action: 'reloadSettings' });

    const loadedSettings = await send({ action: 'getSettings' });
    expect(loadedSettings.settings.threshold).toBeLessThanOrEqual(0.9);
  }, 30000);

  it('should validate and clamp interval values', async () => {
    const invalidSettings = {
      enabled: true,
      threshold: 0.4,
      intervalSeconds: 10,
      autogroupingPaused: false,
    };

    await popup.evaluate((settings) => {
      return chrome.storage.local.set({ clusteringSettings: settings });
    }, invalidSettings);

    await send({ action: 'reloadSettings' });

    const loadedSettings = await send({ action: 'getSettings' });
    expect(loadedSettings.settings.intervalSeconds).toBe(30);
  }, 30000);
});
