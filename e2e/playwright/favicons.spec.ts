// Tab icons in a real browser: they show without contacting the tabs' sites
// (cross-browser)
import http from 'http';
import type { AddressInfo } from 'net';
import { test, expect } from './fixtures';
import { wait, createTab, clearExtensionState } from './setup';

const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="green"/></svg>';

test.describe('Favicons E2E', () => {
  let server: http.Server;
  let site: string;
  let requests: string[];

  test.beforeEach(async ({ page }) => {
    requests = [];
    server = http.createServer((request, response) => {
      requests.push(request.url ?? '');
      const isIcon = request.url === '/icon.svg';
      response.writeHead(200, {
        'content-type': isIcon ? 'image/svg+xml' : 'text/html',
        // A cached icon would hide a request made by Taber.
        'cache-control': 'no-store',
      });
      response.end(
        isIcon
          ? ICON
          : '<title>Trail maps</title><link rel="icon" type="image/svg+xml" href="/icon.svg">'
      );
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve)
    );
    site = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    await clearExtensionState(page);
  });

  test.afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  test('should show icons without requesting them from the site', async ({
    page,
  }) => {
    await createTab(page, site, true);
    await expect.poll(() => requests).toContain('/icon.svg');
    await wait(1000);
    requests.length = 0;

    for (const name of ['popup', 'newtab']) {
      await page.evaluate((target) => {
        const { action, chrome_url_overrides } = chrome.runtime.getManifest();
        const path =
          target === 'popup'
            ? action!.default_popup!
            : chrome_url_overrides!.newtab!;
        // Leave after this call returns, so the reply is not lost.
        setTimeout(() => location.assign(chrome.runtime.getURL(path)), 50);
      }, name);
      await wait(2500);

      const icons = await page.evaluate(
        (host) =>
          [...document.images]
            .filter(
              (image) =>
                image.closest('button')?.title.includes(host) &&
                image.naturalWidth > 0
            )
            .map((image) => new URL(image.src).protocol),
        site
      );
      expect(icons, `${name} icons`).toHaveLength(1);
      expect(icons[0]).toMatch(/^(chrome-extension|data):$/);
      expect(requests, `requests from ${name}`).toEqual([]);
    }
  });
});
