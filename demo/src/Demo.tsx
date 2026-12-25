import '@fontsource-variable/geist';
import { Video } from '@remotion/media';
import { useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  AbsoluteFill,
  continueRender,
  delayRender,
  Easing,
  Img,
  interpolate,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import icon from '../../site/public/icon.svg';
import { CAMERA, CAPTIONS } from './script';
import { clicks, marks, mouseAt, TAKE_HEIGHT, TAKE_WIDTH } from './take';

export const FPS = 30;
const TITLE_SECONDS = 2;
const END_SECONDS = 2.5;
const FADE = 0.25;

const frames = (seconds: number) => Math.round(seconds * FPS);

export const DURATION = frames(TITLE_SECONDS + marks.end + END_SECONDS);

// The neutral theme from site/src/index.css.
const COLORS = {
  background: '#f5f5f5',
  foreground: '#0a0a0a',
  muted: '#636363',
  border: '#e5e5e5',
};

const WINDOW_SCALE = 1.25;
// Captions go above the window, where the player's controls never cover them.
const WINDOW = {
  left: (1920 - TAKE_WIDTH * WINDOW_SCALE) / 2,
  top: 1080 - 44 - TAKE_HEIGHT * WINDOW_SCALE,
  width: TAKE_WIDTH * WINDOW_SCALE,
  height: TAKE_HEIGHT * WINDOW_SCALE,
};

const clamp = {
  extrapolateLeft: 'clamp',
  extrapolateRight: 'clamp',
} as const;

function useSeconds() {
  return useCurrentFrame() / useVideoConfig().fps;
}

function cameraAt(time: number) {
  let { zoom, x, y } = CAMERA[0];
  for (const target of CAMERA.slice(1)) {
    const progress = interpolate(time, [target.at, target.at + 0.8], [0, 1], {
      ...clamp,
      easing: Easing.inOut(Easing.cubic),
    });
    zoom += (target.zoom - zoom) * progress;
    x += (target.x - x) * progress;
    y += (target.y - y) * progress;
  }
  const scale = WINDOW_SCALE * zoom;
  const offset = (center: number, view: number, size: number) =>
    Math.min(0, Math.max(view - size * scale, view / 2 - center * scale));
  return {
    scale,
    x: offset(x, WINDOW.width, TAKE_WIDTH),
    y: offset(y, WINDOW.height, TAKE_HEIGHT),
  };
}

function Cursor() {
  const time = useSeconds();
  const { x, y } = mouseAt(time);
  const click = clicks.findLast((at) => at <= time && time < at + 0.45);
  const ring = click === undefined ? 1 : (time - click) / 0.45;
  return (
    <div style={{ position: 'absolute', left: x, top: y }}>
      <div
        style={{
          position: 'absolute',
          width: 44,
          height: 44,
          margin: -22,
          borderRadius: '50%',
          backgroundColor: '#1a73e8',
          opacity: 0.45 * (1 - ring),
          transform: `scale(${0.3 + ring * 0.7})`,
        }}
      />
      <svg
        width="22"
        height="30"
        viewBox="0 0 22 30"
        style={{ position: 'absolute', left: -2, top: -2 }}
      >
        <path
          d="M2 2v21l5-4.6 3.4 8 4-1.7-3.4-7.8h7z"
          fill="#0a0a0a"
          stroke="#fff"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

function Caption() {
  const time = useSeconds();
  const index = CAPTIONS.findLastIndex(({ at }) => at <= time);
  const { at, text } = CAPTIONS[index];
  const end = CAPTIONS[index + 1]?.at ?? marks.end;
  const opacity = interpolate(
    time,
    [at, at + FADE, end - FADE / 2, end],
    [0, 1, 1, 0],
    clamp
  );
  return (
    <div
      style={{
        position: 'absolute',
        top: 0,
        height: WINDOW.top,
        width: '100%',
        display: 'grid',
        placeItems: 'center',
        fontSize: 52,
        fontWeight: 600,
        letterSpacing: '-0.02em',
        opacity,
      }}
    >
      {text}
    </div>
  );
}

function Walkthrough() {
  const camera = cameraAt(useSeconds());
  return (
    <AbsoluteFill>
      <div
        style={{
          position: 'absolute',
          ...WINDOW,
          overflow: 'hidden',
          borderRadius: 18,
          boxShadow: `0 0 0 1px ${COLORS.border}, 0 24px 60px rgb(0 0 0 / 14%)`,
        }}
      >
        <div
          style={{
            position: 'absolute',
            width: TAKE_WIDTH,
            height: TAKE_HEIGHT,
            transformOrigin: '0 0',
            transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`,
          }}
        >
          <Video
            muted
            src={staticFile('take.mp4')}
            style={{ width: '100%', height: '100%' }}
          />
          <Cursor />
        </div>
      </div>
      <Caption />
    </AbsoluteFill>
  );
}

function Card({
  title,
  text,
  duration,
}: {
  title: string;
  text: ReactNode;
  duration: number;
}) {
  const time = useSeconds();
  const line: CSSProperties = { margin: 0, letterSpacing: '-0.03em' };
  return (
    <AbsoluteFill
      style={{
        placeContent: 'center',
        justifyItems: 'center',
        display: 'grid',
        gap: 28,
        opacity: interpolate(
          time,
          [0, FADE, duration - FADE, duration],
          [0, 1, 1, 0],
          clamp
        ),
      }}
    >
      <Img src={icon} style={{ width: 148, height: 148 }} />
      <h1 style={{ ...line, fontSize: 112, fontWeight: 600 }}>{title}</h1>
      <p style={{ ...line, fontSize: 52, color: COLORS.muted }}>{text}</p>
    </AbsoluteFill>
  );
}

function useFont() {
  const [handle] = useState(() => delayRender('Loading Geist'));
  useEffect(() => {
    document.fonts
      .load('600 52px "Geist Variable"')
      .then(() => continueRender(handle));
  }, [handle]);
}

export function Demo() {
  useFont();
  return (
    <AbsoluteFill
      style={{
        backgroundColor: COLORS.background,
        color: COLORS.foreground,
        fontFamily: '"Geist Variable", sans-serif',
      }}
    >
      <Sequence durationInFrames={frames(TITLE_SECONDS)}>
        <Card
          title="Taber"
          text="Your tabs, grouped by task"
          duration={TITLE_SECONDS}
        />
      </Sequence>
      <Sequence
        from={frames(TITLE_SECONDS)}
        durationInFrames={frames(marks.end)}
      >
        <Walkthrough />
      </Sequence>
      <Sequence from={frames(TITLE_SECONDS + marks.end)}>
        <Card
          title="Taber"
          text="github.com/mccre110/taber"
          duration={END_SECONDS + 1}
        />
      </Sequence>
    </AbsoluteFill>
  );
}
