import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export type Split = 'tune' | 'heldout';

export interface FixtureTab {
  url: string;
  title: string;
  windowId: number;
}

export interface Scenario {
  id: string;
  category: string;
  tabs: FixtureTab[];
  /** Task of each tab. A tab that should stay ungrouped has a label of its own. */
  truth: string[];
  /** Decayed switch counts by tab index pair, "i-j" with i < j. */
  switches: Record<string, number>;
}

export type Random = () => number;

export function seededRandom(seed: number): Random {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFrom(text: string): number {
  return createHash('sha256').update(text).digest().readInt32LE(0);
}

export function shuffle<T>(items: readonly T[], random: Random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function pick<T>(items: readonly T[], random: Random): T {
  return items[Math.floor(random() * items.length)];
}

const SWITCH_HALF_LIFE_MIN = 30;

/**
 * Plays a session forward. Each new tab is activated, from its opener if it has
 * one. In between, the user goes back to open tabs, to one of the same task 70%
 * of the time.
 */
export function simulateSwitches(
  truth: string[],
  minutes: number[],
  openers: number[],
  random: Random
): Record<string, number> {
  const counts = new Map<string, { count: number; at: number }>();
  let active = -1;
  const activate = (tab: number, at: number) => {
    if (active >= 0 && active !== tab) {
      const key = `${Math.min(active, tab)}-${Math.max(active, tab)}`;
      const last = counts.get(key);
      const decayed = last
        ? last.count * 0.5 ** ((at - last.at) / SWITCH_HALF_LIFE_MIN)
        : 0;
      counts.set(key, { count: decayed + 1, at });
    }
    active = tab;
  };

  for (let i = 0; i < truth.length; i++) {
    if (openers[i] >= 0) activate(openers[i], minutes[i]);
    activate(i, minutes[i]);

    const until = i + 1 < truth.length ? minutes[i + 1] : minutes[i] + 5;
    const revisits: number[] = [];
    // Knuth's method for a Poisson(1) count.
    for (let p = random(); p > Math.exp(-1); p *= random()) {
      revisits.push(minutes[i] + random() * (until - minutes[i]));
    }
    for (const at of revisits.sort((a, b) => a - b)) {
      const open = Array.from({ length: i + 1 }, (_, tab) => tab).filter(
        (tab) => tab !== active
      );
      const sameTask = open.filter((tab) => truth[tab] === truth[active]);
      const pool = sameTask.length > 0 && random() < 0.7 ? sameTask : open;
      if (pool.length > 0) activate(pick(pool, random), at);
    }
  }

  const end = (minutes.at(-1) ?? 0) + 5;
  return Object.fromEntries(
    [...counts].map(([key, { count, at }]) => [
      key,
      count * 0.5 ** ((end - at) / SWITCH_HALF_LIFE_MIN),
    ])
  );
}

/** Reads hand-labeled sessions. fixtures/README.md describes the format. */
export function parseSessions(text: string): Scenario[] {
  const sessions: Array<{ id: string; category: string; lines: string[][] }> =
    [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const fields = line.split(' | ');
    if (line.startsWith('# ')) {
      sessions.push({ id: fields[0].slice(2), category: fields[1], lines: [] });
    } else if (fields.length >= 5 && sessions.length > 0) {
      sessions.at(-1)!.lines.push(fields);
    } else {
      throw new Error(`Cannot read this session line: ${line}`);
    }
  }

  return sessions.map(({ id, category, lines }) => {
    const truth = lines.map(([label], i) => (label === '-' ? `-${i}` : label));
    const openers = lines.map(([, , how], i) => {
      if (!how.startsWith('<')) return -1;
      const opener = Number(how.slice(1)) - 1;
      if (!(opener >= 0 && opener < i)) {
        throw new Error(`${id}: tab ${i + 1} has a bad opener.`);
      }
      return opener;
    });
    return {
      id,
      category,
      tabs: lines.map(([, , , url, ...title]) => ({
        url,
        title: title.join(' | '),
        windowId: 1,
      })),
      truth,
      switches: simulateSwitches(
        truth,
        lines.map(([, minute]) => Number(minute)),
        openers,
        seededRandom(seedFrom(id))
      ),
    };
  });
}

interface Topic {
  kind: 'code' | 'work' | 'life';
  name: string;
  phrases: string[];
}

export interface TopicBank {
  topics: Topic[];
  singles: string[];
}

export function parseTopics(text: string): TopicBank {
  const bank: TopicBank = { topics: [], singles: [] };
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const fields = line.split(' | ');
    const phrases = fields.at(-1)!.split('; ');
    if (fields[0] === 'single') {
      bank.singles.push(...phrases);
    } else {
      bank.topics.push({
        kind: fields[0] as Topic['kind'],
        name: fields[1],
        phrases,
      });
    }
  }
  return bank;
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const query = (text: string) => encodeURIComponent(text).replaceAll('%20', '+');
/** Leaves names such as useNavigate and pg_repack as they are. */
const capital = (text: string) =>
  /^[a-z]+\b(?!_)/.test(text) ? text[0].toUpperCase() + text.slice(1) : text;

type Page = (
  name: string,
  phrase: string,
  id: number
) => [url: string, title: string];

const googleSearch: Page = (name, phrase) => [
  `https://www.google.com/search?q=${query(`${name} ${phrase}`)}`,
  `${name.toLowerCase()} ${phrase} - Google Search`,
];
const youtube: Page = (_name, phrase, id) => [
  `https://www.youtube.com/watch?v=v${id}`,
  `${capital(phrase)} - YouTube`,
];

const PAGES: Record<Topic['kind'], Page[]> = {
  code: [
    googleSearch,
    youtube,
    (name, phrase, id) => [
      `https://stackoverflow.com/questions/${id}/${slug(phrase)}`,
      `${slug(name)} - ${capital(phrase)} - Stack Overflow`,
    ],
    (name, phrase, id) => [
      `https://github.com/acme/${slug(name)}-service/issues/${id % 900}`,
      `${capital(phrase)} · Issue #${id % 900} · acme/${slug(name)}-service`,
    ],
    (name, phrase, id) => [
      `https://github.com/acme/${slug(name)}-service/pull/${id % 900}`,
      `Fix ${phrase} by rkim · Pull Request #${id % 900} · acme/${slug(name)}-service`,
    ],
    (name, phrase) => [
      `https://docs.${slug(name)}.example/guide/${slug(phrase)}`,
      `${capital(phrase)} | ${name} Documentation`,
    ],
    (_name, phrase, id) => [
      `https://acme.atlassian.net/browse/ENG-${id % 900}`,
      `[ENG-${id % 900}] ${capital(phrase)} - Jira`,
    ],
  ],
  work: [
    (_name, phrase, id) => [
      `https://docs.google.com/document/d/g${id}/edit`,
      `${capital(phrase)} - Google Docs`,
    ],
    (name, phrase, id) => [
      `https://docs.google.com/spreadsheets/d/g${id}/edit`,
      `${name}: ${phrase} - Google Sheets`,
    ],
    (name, phrase, id) => [
      `https://acme.atlassian.net/wiki/spaces/OPS/pages/${id}`,
      `${capital(phrase)} - ${name} - Confluence`,
    ],
    (_name, phrase, id) => [
      `https://www.notion.so/acme/${slug(phrase)}-${id}`,
      `${capital(phrase)} | Notion`,
    ],
    (name, phrase, id) => [
      `https://mail.google.com/mail/u/0/#inbox/m${id}`,
      `Re: ${name}, ${phrase} - sam@acme.example - Gmail`,
    ],
    googleSearch,
  ],
  life: [
    googleSearch,
    youtube,
    (name, phrase, id) => [
      `https://www.reddit.com/r/${slug(name).replaceAll('-', '')}/comments/c${id}`,
      `${capital(phrase)}? : r/${slug(name).replaceAll('-', '')}`,
    ],
    (_name, phrase, id) => [
      `https://www.amazon.com/s?k=${query(phrase)}&ref=${id}`,
      `Amazon.com : ${phrase}`,
    ],
    (name, phrase) => [
      `https://www.${slug(name)}guide.example/${slug(phrase)}`,
      `${capital(phrase)} | The ${name} Guide`,
    ],
    (name, phrase) => [
      `https://www.weekendpost.example/life/${slug(phrase)}`,
      `${capital(phrase)}: what we learned about ${name.toLowerCase()} | Weekend Post`,
    ],
  ],
};

const SINGLE_PAGES: Page[] = [
  (_name, phrase) => [
    `https://en.wikipedia.org/wiki/${phrase.replaceAll(' ', '_')}`,
    `${phrase} - Wikipedia`,
  ],
  (_name, phrase, id) => [
    `https://www.bbc.co.uk/news/articles/a${id}`,
    `${phrase} - BBC News`,
  ],
  youtube,
  (_name, phrase, id) => [
    `https://www.reddit.com/r/todayilearned/comments/s${id}`,
    `TIL about this: ${phrase} : r/todayilearned`,
  ],
  (_name, phrase, id) => [
    `https://www.dailyreader.example/${id}`,
    `${phrase} | Daily Reader`,
  ],
  (_name, phrase) => [
    `https://duckduckgo.com/?q=${query(phrase)}`,
    `${phrase.toLowerCase()} at DuckDuckGo`,
  ],
];

interface Unit {
  task?: string;
  tabs: Array<Omit<FixtureTab, 'windowId'>>;
}

/**
 * Builds a seeded browser with `size` tabs: tasks of 2 to 12 tabs mixed with
 * unrelated tabs. A smaller size from the same bank and seed uses the first of
 * the same tasks, so sizes stay comparable.
 */
export function generateScenario(options: {
  id: string;
  bank: TopicBank;
  size: number;
  seed: number;
  windows?: number;
}): Scenario {
  const { id, bank, size, seed, windows = 1 } = options;
  const random = seededRandom(seed);
  let pageId = 1000;
  const render = (page: Page, name: string, phrase: string) => {
    const [url, title] = page(name, phrase, pageId++);
    return { url, title };
  };

  const topics = shuffle(bank.topics, random);
  const singles = shuffle(
    bank.singles.flatMap((phrase) =>
      SINGLE_PAGES.map((page) => ({ phrase, page }))
    ),
    random
  );
  const units: Unit[] = [];
  for (let total = 0; total < size; total += units.at(-1)!.tabs.length) {
    const topic =
      topics.length > 0 && random() < 0.25 ? topics.pop() : undefined;
    if (topic) {
      const pages = shuffle(
        topic.phrases.flatMap((phrase) =>
          PAGES[topic.kind].map((page) => ({ phrase, page }))
        ),
        random
      );
      // Skewed towards small tasks, as people have many short ones.
      const length = 2 + Math.floor(11 * random() ** 1.6);
      units.push({
        task: topic.name,
        tabs: pages
          .slice(0, length)
          .map(({ phrase, page }) => render(page, topic.name, phrase)),
      });
    } else {
      const single = singles.pop();
      if (!single) throw new Error(`${id}: not enough fixture topics.`);
      units.push({ tabs: [render(single.page, '', single.phrase)] });
    }
  }

  const last = units.at(-1)!;
  const total = units.reduce((sum, unit) => sum + unit.tabs.length, 0);
  last.tabs.length -= total - size;
  if (last.tabs.length < 2) last.task = undefined;

  // Tasks run one after another but overlap, so shuffle within a short range.
  const placed = units
    .flatMap((unit, position) =>
      unit.tabs.map((tab) => ({
        tab: { ...tab, windowId: 1 + (position % windows) },
        task: unit.task,
        order: position + random() * 6,
      }))
    )
    .sort((a, b) => a.order - b.order);
  const truth = placed.map(({ task }, i) => task ?? `-${i}`);
  return {
    id,
    category: 'generated',
    tabs: placed.map(({ tab }) => tab),
    truth,
    switches: simulateSwitches(
      truth,
      placed.map((_, i) => i * 2),
      placed.map(() => -1),
      random
    ),
  };
}

export interface Fixtures {
  hash: string;
  tune: Scenario[];
  heldout: Scenario[];
  /**
   * One browser per size, drawn from every topic. "250" is 250 tabs in one
   * window, "500x5" spreads 500 over five windows, and "100+long" gives one of
   * 100 tabs a title as long as a social media post.
   */
  scale: (size: string) => Scenario;
}

/** Together these contain every title of the sizes up to 500. */
export const RECORDED_SIZES = ['500', '100+long'];

const LONG_TITLE =
  'Sam Rivera on X: "We moved our whole build to a new machine last week and it took three days longer than planned, so here is a list of everything that broke, what we should have checked first, and the one script that would have saved us most of the trouble" / X';

export function loadFixtures(directory: string): Fixtures {
  const hash = createHash('sha256');
  const read = (name: string) => {
    const text = readFileSync(path.join(directory, name), 'utf8');
    hash.update(text);
    return text;
  };
  const load = (split: Split) => {
    const bank = parseTopics(read(`topics-${split}.txt`));
    const generated = [40, 120].map((size) =>
      generateScenario({
        id: `${split}-${size}`,
        bank,
        size,
        seed: seedFrom(`${split}-${size}`),
      })
    );
    return {
      bank,
      scenarios: [
        ...parseSessions(read(`sessions-${split}.txt`)),
        ...parseSessions(read(`projects-${split}.txt`)),
        ...generated,
      ],
    };
  };
  const tune = load('tune');
  const heldout = load('heldout');
  const everything: TopicBank = {
    topics: [...tune.bank.topics, ...heldout.bank.topics],
    singles: [...tune.bank.singles, ...heldout.bank.singles],
  };
  const scale: Fixtures['scale'] = (id) => {
    const match = /^(\d+)(?:x(\d+))?(\+long)?$/.exec(id);
    if (!match || Number(match[1]) < 2) {
      throw new Error(`Cannot read size "${id}". Try 250, 500x5 or 100+long.`);
    }
    const scenario = generateScenario({
      id,
      bank: everything,
      size: Number(match[1]),
      seed: 7,
      windows: Number(match[2] ?? 1),
    });
    const loose = scenario.truth.findIndex((label) => label.startsWith('-'));
    if (match[3] && loose >= 0) {
      scenario.tabs[loose] = {
        ...scenario.tabs[loose],
        url: 'https://x.com/samrivera/status/1',
        title: LONG_TITLE,
      };
    }
    return scenario;
  };
  // Covers a change to the generator as well as to the files.
  hash.update(
    JSON.stringify([
      tune.scenarios,
      heldout.scenarios,
      ...RECORDED_SIZES.map(scale),
    ])
  );
  return {
    hash: hash.digest('hex').slice(0, 12),
    tune: tune.scenarios,
    heldout: heldout.scenarios,
    scale,
  };
}
