// Starts Chromium with the built extension on its own X display, and drives it
// with a real mouse and keyboard so native tab strip menus work too.
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { renderPage, PAGES } from './pages.mjs';

/** Device pixels per CSS pixel. Zooming in the edit stays sharp up to this. */
export const SCALE = 2;

const EXTENSION = path.resolve(import.meta.dirname, '../../dist/chrome');
const HTTPS_PORT = 8443;
const DEBUG_PORT = 9333;

/** Taber's toolbar button in a 1280 pixel wide window. */
export const TOOLBAR_ICON = [1128, 63];

/** Where the mouse waits, away from every control. */
export const REST = [560, 560];

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Chrome derives an unpacked extension's id from its path. */
const extensionId = [
  ...crypto.createHash('sha256').update(EXTENSION).digest('hex').slice(0, 32),
]
  .map((digit) => String.fromCharCode(97 + parseInt(digit, 16)))
  .join('');

function servePages(dir) {
  const key = path.join(dir, 'key.pem');
  const cert = path.join(dir, 'cert.pem');
  execFileSync(
    'openssl',
    // prettier-ignore
    ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
     '-subj', '/CN=example', '-addext', 'subjectAltName=DNS:*.example',
     '-keyout', key, '-out', cert],
    { stdio: 'ignore' }
  );
  const publicKey = new crypto.X509Certificate(
    fs.readFileSync(cert)
  ).publicKey.export({ type: 'spki', format: 'der' });

  const server = https.createServer(
    { key: fs.readFileSync(key), cert: fs.readFileSync(cert) },
    (request, response) => {
      const url = `https://${request.headers.host}${request.url}`;
      const page = PAGES.find((candidate) => candidate.url === url);
      response.writeHead(page ? 200 : 404, { 'content-type': 'text/html' });
      response.end(page ? renderPage(page) : '');
    }
  );
  server.listen(HTTPS_PORT, '127.0.0.1');
  const spki = crypto.createHash('sha256').update(publicKey).digest('base64');
  return { server, spki };
}

/** Evaluates in the open popup. Playwright does not list popups as pages. */
async function inPopup(expression) {
  const targets = await (
    await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)
  ).json();
  const popup = targets.find((target) => target.url.includes('popup.html'));
  if (!popup) throw new Error('The popup is not open.');
  const socket = new WebSocket(popup.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  const reply = new Promise((resolve) => {
    socket.onmessage = (event) => resolve(JSON.parse(event.data));
  });
  socket.send(
    JSON.stringify({
      id: 1,
      method: 'Runtime.evaluate',
      params: { expression, returnByValue: true, awaitPromise: true },
    })
  );
  const { result } = await reply;
  socket.close();
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception.description);
  }
  return result.result.value;
}

/**
 * Center of a popup control, in window coordinates. When several match, the last
 * one wins, which is the confirm button when a dialog is open.
 */
export const popupControl = (selector, text = '') =>
  inPopup(`(() => {
    const match = [...document.querySelectorAll(${JSON.stringify(selector)})]
      .filter((el) => el.textContent.trim().startsWith(${JSON.stringify(text)}))
      .at(-1);
    const box = match.getBoundingClientRect();
    const inset = (outerWidth - innerWidth) / 2;
    return [
      screenX + inset + box.x + box.width / 2,
      screenY + inset + box.y + box.height / 2,
    ];
  })()`);

export async function startBrowser({ display, width, height }) {
  if (!fs.existsSync(path.join(EXTENSION, 'manifest.json'))) {
    throw new Error('dist/chrome is missing. Run npm run build in the root.');
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'taber-demo-'));
  const size = `${width * SCALE}x${height * SCALE}`;
  const env = { ...process.env, DISPLAY: display };
  const run = (command, args) => spawn(command, args, { env, stdio: 'ignore' });

  const xvfb = run('Xvfb', [display, '-screen', '0', `${size}x24`]);
  await wait(1000);
  const windowManager = run('xfwm4', ['--compositor=on']);
  await wait(1000);

  const { server, spki } = servePages(dir);
  const profile = path.join(dir, 'profile');
  fs.mkdirSync(path.join(profile, 'Default'), { recursive: true });
  fs.writeFileSync(
    path.join(profile, 'Default/Preferences'),
    JSON.stringify({ extensions: { pinned_extensions: [extensionId] } })
  );

  const context = await chromium.launchPersistentContext(profile, {
    headless: false,
    viewport: null,
    env,
    ignoreDefaultArgs: ['--enable-automation', '--disable-extensions'],
    args: [
      `--disable-extensions-except=${EXTENSION}`,
      `--load-extension=${EXTENSION}`,
      '--no-sandbox',
      '--test-type',
      `--force-device-scale-factor=${SCALE}`,
      '--window-position=0,0',
      `--window-size=${width},${height}`,
      `--ignore-certificate-errors-spki-list=${spki}`,
      `--host-resolver-rules=MAP *.example 127.0.0.1:${HTTPS_PORT}`,
      `--remote-debugging-port=${DEBUG_PORT}`,
    ],
  });
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent('serviceworker'));

  // Auto-grouping stays off while the tabs open, so the take starts messy. An
  // extension page has to ask, because the worker cannot message itself.
  const setup = context.pages()[0];
  await setup.goto(
    `chrome-extension://${extensionId}/action/default_popup.html`
  );
  await setup.evaluate(() => chrome.runtime.sendMessage({ action: 'pause' }));
  for (const { url } of PAGES) {
    const page = await context.newPage();
    await page.goto(url);
  }
  await context.pages()[1].bringToFront();
  await setup.close();

  const pointer = spawn('xdotool', ['-'], {
    env,
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  const xdo = (line) => pointer.stdin.write(`${line}\n`);

  // Tab events group the tabs a few seconds later when auto-grouping is on. Let
  // those pass, then turn it on from the popup, which is not a tab.
  await wait(5000);
  xdo(
    `mousemove ${TOOLBAR_ICON.map((value) => value * SCALE).join(' ')} click 1`
  );
  await wait(1500);
  await inPopup(`chrome.runtime.sendMessage({ action: 'unpause' })`);
  xdo('key Escape');
  xdo(`mousemove ${REST.map((value) => value * SCALE).join(' ')}`);
  await wait(1000);

  return {
    context,
    worker,
    extensionId,
    display,
    size,
    xdo,
    groups: () =>
      worker.evaluate(async () => {
        const tabs = await chrome.tabs.query({ currentWindow: true });
        const groups = await chrome.tabGroups.query({});
        return Object.fromEntries(
          groups.map((group) => [
            group.title,
            tabs
              .filter((tab) => tab.groupId === group.id)
              .map((tab) => tab.title),
          ])
        );
      }),
    screenshot: (file, crop) =>
      execFileSync('ffmpeg', [
        ...['-y', '-loglevel', 'error', '-f', 'x11grab', '-draw_mouse', '0'],
        ...['-video_size', size, '-i', display, '-frames:v', '1'],
        ...(crop ? ['-vf', crop] : []),
        file,
      ]),
    close: async () => {
      pointer.stdin.end();
      await context.close();
      server.close();
      windowManager.kill();
      xvfb.kill();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
