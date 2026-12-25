// Captures what the landing page shows: site/public/media/*.webp, and the title
// vectors Taber computed for the sample tabs, which the page's live demo uses.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  popupControl,
  SCALE,
  startBrowser,
  TOOLBAR_ICON,
  wait,
} from './browser.mjs';

const SITE = path.resolve(import.meta.dirname, '../../site');
const MEDIA = path.join(SITE, 'public/media');

const browser = await startBrowser({
  display: ':97',
  width: 1280,
  height: 720,
});

async function click([x, y]) {
  browser.xdo(`mousemove ${Math.round(x * SCALE)} ${Math.round(y * SCALE)}`);
  await wait(200);
  browser.xdo('click 1');
  await wait(800);
}

/** Saves a 4:3 part of the window's top at double density. */
function capture(name, left, width) {
  browser.screenshot(
    path.join(MEDIA, name),
    `crop=${width * SCALE}:${width * 0.75 * SCALE}:${left * SCALE}:0`
  );
}

try {
  fs.mkdirSync(MEDIA, { recursive: true });
  await click(TOOLBAR_ICON);
  await click(await popupControl('button', 'Group tabs now'));
  await wait(4000);
  assert.deepEqual(Object.keys(await browser.groups()).sort(), [
    'Bread',
    'Lisbon',
    'Useeffect',
  ]);
  browser.xdo('mousemove 700 1240');
  await wait(500);
  capture('popup.webp', 480, 800);

  await click(await popupControl('[aria-label=Settings]'));
  browser.xdo('mousemove 700 1240');
  await wait(500);
  capture('settings.webp', 480, 800);

  browser.xdo('key Escape');
  await wait(400);
  browser.xdo('key Escape');
  await wait(800);
  capture('tab-strip.webp', 0, 760);

  const vectors = await browser.worker.evaluate(
    async () =>
      (await chrome.storage.session.get('taberTitleEmbeddings'))
        .taberTitleEmbeddings
  );
  const rounded = Object.fromEntries(
    Object.entries(vectors).map(([text, vector]) => [
      text,
      vector.map((value) => Number(value.toFixed(3))),
    ])
  );
  fs.writeFileSync(
    path.join(SITE, 'src/lib/sample-vectors.json'),
    `${JSON.stringify(rounded)}\n`
  );
} finally {
  await browser.close();
}
