// Records the walkthrough in one take: public/take.mp4 and src/take.json, which
// holds when each step happened and where the mouse was.
//
// Popup buttons are found by their text. Tabs and Chrome's own menus have no
// API, so those clicks use positions measured in a 1280 x 720 window. Every step
// checks the tab groups, so a click that misses stops the recording.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  popupControl,
  REST,
  SCALE,
  startBrowser,
  TOOLBAR_ICON,
  wait,
} from './browser.mjs';

const WIDTH = 1280;
const HEIGHT = 720;
const FPS = 30;
const DEMO = path.resolve(import.meta.dirname, '..');

const INBOX_TAB = [1060, 20];
const RACE_FIX_TAB = [692, 20];
const ADD_TO_GROUP = [842, 111];
const NEW_GROUP = [1140, 111];

const TRIP = ['Flights to Lisbon', 'Hotels in Lisbon', 'Lisbon travel guide'];
const BREAD = ['How to bake bread at home', 'Sourdough loaf recipe'];
const EFFECTS = ['useEffect cleanup guide', 'useEffect runs twice'];
const TODAY = ['Fix useEffect race', 'Inbox'];

const browser = await startBrowser({
  display: ':96',
  width: WIDTH,
  height: HEIGHT,
});
const rawTake = path.join(os.tmpdir(), 'taber-take-raw.mp4');
let recorder;

const marks = {};
const clicks = [];
const mouse = [];
let startedAt = 0;
let position = REST;

const now = () => Number((Date.now() / 1000 - startedAt).toFixed(3));
const mark = (name) => (marks[name] = now());

function place([x, y]) {
  browser.xdo(`mousemove ${Math.round(x * SCALE)} ${Math.round(y * SCALE)}`);
  mouse.push([now(), Math.round(x), Math.round(y)]);
  position = [x, y];
}

async function moveTo(target, duration = 650) {
  const from = position;
  const began = Date.now();
  for (;;) {
    const progress = Math.min(1, (Date.now() - began) / duration);
    const eased = progress * progress * (3 - 2 * progress);
    place([
      from[0] + (target[0] - from[0]) * eased,
      from[1] + (target[1] - from[1]) * eased,
    ]);
    if (progress === 1) break;
    await wait(16);
  }
  await wait(180);
}

async function click(target, button = 1) {
  await moveTo(target);
  clicks.push(now());
  browser.xdo(`click ${button}`);
}

async function expectGroups(expected) {
  const sort = (groups) =>
    Object.fromEntries(
      Object.entries(groups)
        .map(([name, tabs]) => [name, [...tabs].sort()])
        .sort(([a], [b]) => a.localeCompare(b))
    );
  const deadline = Date.now() + 15000;
  let actual;
  do {
    await wait(100);
    actual = sort(await browser.groups());
  } while (
    JSON.stringify(actual) !== JSON.stringify(sort(expected)) &&
    Date.now() < deadline
  );
  assert.deepEqual(actual, sort(expected));
}

async function startRecording() {
  recorder = spawn('ffmpeg', [
    ...['-y', '-f', 'x11grab', '-draw_mouse', '0', '-framerate', String(FPS)],
    ...['-video_size', browser.size, '-i', browser.display],
    ...['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '10', rawTake],
  ]);
  // x11grab stamps frames with the wall clock, so its start time lines the
  // steps below up with the video.
  startedAt = await new Promise((resolve, reject) => {
    let log = '';
    recorder.stderr.on('data', (chunk) => {
      log += chunk;
      const start = log.match(/start: (\d+\.\d+)/);
      if (start) resolve(Number(start[1]));
    });
    recorder.on('exit', () => reject(new Error(log)));
  });
}

async function stopRecording() {
  const stopped = new Promise((resolve) => recorder.on('exit', resolve));
  recorder.stdin.write('q');
  await stopped;
}

try {
  await startRecording();
  place(REST);
  await expectGroups({});
  await wait(1500);

  mark('openPopup');
  await click(TOOLBAR_ICON);
  await wait(1700);

  mark('group');
  await moveTo(await popupControl('button', 'Group tabs now'));
  assert.deepEqual(await browser.groups(), {}, 'Grouped before the click');
  await click(position);
  await expectGroups({
    Lisbon: TRIP,
    Bread: BREAD,
    Useeffect: [...EFFECTS, 'Fix useEffect race'],
  });
  mark('grouped');
  await wait(3500);
  browser.xdo('key Escape');
  mark('strip');
  await wait(1200);

  mark('select');
  await click(INBOX_TAB);
  await wait(500);
  browser.xdo('keydown ctrl');
  await click(RACE_FIX_TAB);
  browser.xdo('keyup ctrl');
  await wait(500);
  await click(INBOX_TAB, 3);
  await wait(600);
  await click(ADD_TO_GROUP);
  await wait(500);
  await click(NEW_GROUP);
  await wait(900);
  mark('name');
  browser.xdo('type --delay 140 Today');
  await wait(1300);
  browser.xdo('key Return');
  await expectGroups({
    Lisbon: TRIP,
    Bread: BREAD,
    Useeffect: EFFECTS,
    Today: TODAY,
  });
  mark('named');
  await wait(1200);

  mark('regroup');
  await click(TOOLBAR_ICON);
  await wait(900);
  await click(await popupControl('button', 'Group tabs now'));
  mark('regrouped');
  await wait(3000);
  await expectGroups({
    Lisbon: TRIP,
    Bread: BREAD,
    Useeffect: EFFECTS,
    Today: TODAY,
  });

  mark('pause');
  await click(await popupControl('[role=switch]'));
  await wait(1000);
  mark('ungroup');
  await click(await popupControl('button', 'Ungroup all'));
  await wait(1700);
  await click(await popupControl('[role=alertdialog] button', 'Ungroup all'));
  await expectGroups({});
  mark('ungrouped');
  await wait(2200);

  mark('again');
  await click(await popupControl('button', 'Group tabs now'));
  await expectGroups({
    Lisbon: TRIP,
    Bread: BREAD,
    Useeffect: [...EFFECTS, 'Fix useEffect race'],
  });
  mark('groupedAgain');
  await wait(3000);
  mark('end');
  await stopRecording();
} catch (error) {
  browser.screenshot(path.join(os.tmpdir(), 'taber-take-failed.png'));
  recorder?.kill();
  throw error;
} finally {
  await browser.close();
}

fs.mkdirSync(path.join(DEMO, 'public'), { recursive: true });
execFileSync('ffmpeg', [
  ...['-y', '-loglevel', 'error', '-i', rawTake],
  // A keyframe every second keeps Remotion's frame seeking fast.
  ...['-c:v', 'libx264', '-preset', 'slow', '-crf', '26', '-g', '30'],
  ...['-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an'],
  path.join(DEMO, 'public/take.mp4'),
]);
fs.rmSync(rawTake);
fs.writeFileSync(
  path.join(DEMO, 'src/take.json'),
  `${JSON.stringify({ width: WIDTH, height: HEIGHT, marks, clicks, mouse })}\n`
);
console.log(marks);
