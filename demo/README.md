# Taber demo

The landing page's demo video and screenshots. The video is a [Remotion](https://www.remotion.dev) edit of one real recording: the built extension in Chromium, driven by a real mouse and keyboard. The websites in it are sample pages served from this folder. Taber's popup, its grouping, and Chrome's menus are not mocked.

## Render the video again

Use this after you change captions, zooms, or styling. It needs Node.js 22 and nothing else, because the recording is committed.

```bash
npm ci                 # repository root
cd demo
npm run studio   # preview while editing
npm run render   # writes site/public/media/demo.mp4
npm run poster   # writes site/public/media/demo-poster.jpg
```

- `src/script.ts` has the captions and camera moves, timed by named steps.
- `src/Demo.tsx` has the layout, cursor, and title cards.

## Record again

Use this after the popup or the grouping changes. It needs Linux with `Xvfb`, `xfwm4`, `xdotool`, `openssl`, and `ffmpeg`.

```bash
npm ci && npm run build          # in the repository root
cd demo
npx playwright install chromium
npm run record                   # writes public/take.mp4 and src/take.json
npm run screenshots              # writes site/public/media/*.webp
npm run render
npm run poster
```

`record` checks the tab groups after every step and stops if one is wrong. Clicks on tabs and Chrome's own menus use fixed positions, listed at the top of `capture/record.mjs`. If a Chromium update moves them, `taber-take-failed.png` in the temp folder shows where the recording stopped.

`screenshots` also saves the title vectors Taber computed for the sample tabs to `site/src/lib/sample-vectors.json`. The landing page's live demo groups with those, so run it after you change `site/src/lib/sample-tabs.json`.

## License

Remotion is free for individuals and small companies, and needs a paid license for larger ones. See [its license](https://www.remotion.dev/license). It is only used to render the video. Nothing from it ships in the extension or the site.
