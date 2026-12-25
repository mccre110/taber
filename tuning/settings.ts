// Where the tuned settings are written down, and how to change them everywhere.
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** Named as in bench/params.ts. */
export const WEIGHTS = [
  'title-weight',
  'site-weight',
  'switch-weight',
] as const;
export type SettingName = 'threshold' | (typeof WEIGHTS)[number];
export type Settings = Record<SettingName, number>;
export type SettingsChange = Partial<Settings>;

export interface Tuning {
  version: number;
  settings: Settings;
}

/** Lowest and highest allowed. Settings lets people choose 0.3 to 0.6. */
export const BOUNDS: Record<SettingName, readonly [number, number]> = {
  threshold: [0.3, 0.6],
  'title-weight': [0, 1],
  'site-weight': [0, 1],
  'switch-weight': [0, 1],
};

export const round = (value: number) => Number(value.toFixed(3));

interface Place {
  file: string;
  /** The text around the number. */
  before: string;
  after: string;
  /** Decimals to always show, for prose. */
  decimals?: number;
}

const VERSION_TEST = 'src/lib/__tests__/usage-data.test.ts';
const weightPlaces = (constant: string, label: string): Place[] => [
  {
    file: 'src/background/embeddings.ts',
    before: `  ${constant}: `,
    after: ',',
  },
  { file: VERSION_TEST, before: `"${constant}": `, after: ',' },
  { file: 'README.md', before: `| ${label} | `, after: ' |', decimals: 2 },
];

/** The first place decides the value. The others repeat it. */
export const PLACES: Record<SettingName | 'version', Place[]> = {
  version: [
    {
      file: 'src/lib/usage-data.ts',
      before: 'export const TUNING_VERSION = ',
      after: ';',
    },
    { file: VERSION_TEST, before: '"TUNING_VERSION": ', after: ',' },
  ],
  threshold: [
    { file: 'src/background/storage.ts', before: '  threshold: ', after: ',' },
    {
      file: 'src/background/clustering.ts',
      before: '  threshold: ',
      after: ',',
    },
    {
      file: 'src/background/clustering.ts',
      before: 'edges (default: ',
      after: ')',
    },
    {
      file: 'src/components/Settings.tsx',
      before: 'const DEFAULT_THRESHOLD = ',
      after: ';',
    },
    {
      file: 'src/components/__tests__/Settings.test.tsx',
      before: "    expect(threshold()).toHaveValue('",
      after: "')",
    },
    { file: VERSION_TEST, before: '"threshold": ', after: ',' },
    {
      file: 'README.md',
      before: 'Default match threshold is **',
      after: '**',
    },
    {
      file: 'site/src/components/tab-demo.tsx',
      before: 'useState(',
      after: ')',
    },
  ],
  'title-weight': weightPlaces('titleWeight', 'Title'),
  'site-weight': weightPlaces('domainWeight', 'Site'),
  'switch-weight': weightPlaces('switchWeight', 'Switching'),
};

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pattern = ({ before, after }: Place) =>
  new RegExp(`(?<=${escape(before)})\\d+(?:\\.\\d+)?(?=${escape(after)})`, 'g');

const outdated = (name: string, { file }: Place, problem: string) =>
  new Error(
    `${file} ${problem} the ${name} value. Update PLACES in tuning/settings.ts.`
  );

export function readTuning(root: string): Tuning {
  const read = (name: keyof typeof PLACES) => {
    const values = PLACES[name].flatMap((place) => {
      const text = readFileSync(path.join(root, place.file), 'utf8');
      const found = text.match(pattern(place));
      if (!found) throw outdated(name, place, 'no longer shows');
      return found.map((value) => ({ place, value: Number(value) }));
    });
    const other = values.find(({ value }) => value !== values[0].value);
    if (other) throw outdated(name, other.place, 'disagrees about');
    return values[0].value;
  };
  return {
    version: read('version'),
    settings: {
      threshold: read('threshold'),
      'title-weight': read('title-weight'),
      'site-weight': read('site-weight'),
      'switch-weight': read('switch-weight'),
    },
  };
}

export function checkSettings(settings: Settings): void {
  for (const [name, [lowest, highest]] of Object.entries(BOUNDS)) {
    const value = settings[name as SettingName];
    if (!(value >= lowest && value <= highest)) {
      throw new Error(`${name} must be from ${lowest} to ${highest}.`);
    }
  }
  if (round(WEIGHTS.reduce((sum, name) => sum + settings[name], 0)) !== 1) {
    throw new Error('The title, site and switch weights must add up to 1.');
  }
}

/** New text of every file that a change touches, by path. */
export function editSettings(
  root: string,
  change: SettingsChange
): Map<string, string> {
  const current = readTuning(root);
  checkSettings({ ...current.settings, ...change });
  const files = new Map<string, string>();
  const values = Object.entries({
    ...change,
    version: current.version + 1,
  }) as Array<[keyof typeof PLACES, number]>;
  for (const [name, value] of values) {
    for (const place of PLACES[name]) {
      const text =
        files.get(place.file) ??
        readFileSync(path.join(root, place.file), 'utf8');
      const shown =
        value === Number(value.toFixed(place.decimals ?? 0))
          ? value.toFixed(place.decimals ?? 0)
          : String(value);
      files.set(place.file, text.replace(pattern(place), shown));
    }
  }
  return files;
}
