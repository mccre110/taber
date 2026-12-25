import data from './take.json';

/** Seconds into the take at which each step of capture/record.mjs began. */
export const marks = data.marks;
export const clicks = data.clicks;
const mouse = data.mouse as [number, number, number][];

/** Size of the recorded window in CSS pixels. The video has twice as many. */
export const TAKE_WIDTH = data.width;
export const TAKE_HEIGHT = data.height;

export function mouseAt(time: number): { x: number; y: number } {
  const next = mouse.findIndex(([at]) => at > time);
  if (next === 0) return { x: mouse[0][1], y: mouse[0][2] };
  if (next === -1) {
    const [, x, y] = mouse[mouse.length - 1];
    return { x, y };
  }
  const [fromTime, fromX, fromY] = mouse[next - 1];
  const [toTime, toX, toY] = mouse[next];
  const progress = (time - fromTime) / (toTime - fromTime);
  return {
    x: fromX + (toX - fromX) * progress,
    y: fromY + (toY - fromY) * progress,
  };
}
