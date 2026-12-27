import { marks } from './take';

/** Each caption shows from its time until the next one. */
export const CAPTIONS: { at: number; text: string }[] = [
  { at: 0, text: 'Nine open tabs, all mixed up' },
  { at: marks.openPopup, text: 'Open Taber and press “Group tabs now”' },
  { at: marks.grouped, text: 'Related tabs move into named groups' },
  { at: marks.select, text: 'Make a group of your own in Chrome' },
  { at: marks.regroup, text: 'Press “Group tabs now” again' },
  { at: marks.regrouped, text: 'Your group stays the way you made it' },
  { at: marks.pause, text: 'Turn auto-grouping off any time' },
  {
    at: marks.ungroup,
    text: '“Ungroup all” removes Taber’s groups. Groups you made stay',
  },
  { at: marks.ungrouped, text: 'The tabs themselves stay open' },
  { at: marks.again, text: '“Group tabs now” sorts them again' },
];

/** Where the camera settles, in window coordinates. It clamps to the edges. */
export const CAMERA: { at: number; zoom: number; x: number; y: number }[] = [
  { at: 0, zoom: 1, x: 640, y: 360 },
  { at: marks.openPopup + 0.9, zoom: 1.5, x: 950, y: 200 },
  { at: marks.strip, zoom: 1, x: 640, y: 360 },
  { at: marks.select + 1.6, zoom: 1.5, x: 950, y: 200 },
  { at: marks.name - 0.4, zoom: 1.5, x: 800, y: 200 },
  { at: marks.named + 0.2, zoom: 1, x: 640, y: 360 },
  { at: marks.regroup + 0.9, zoom: 1.5, x: 950, y: 200 },
  { at: marks.ungrouped + 0.8, zoom: 1, x: 640, y: 360 },
];
