// Works out which project a tab belongs to from titles and addresses alone.
// Nothing here names a site. It relies on two habits that most work tools share:
// an address and its title both spell out "owner/name", and a ticket shows its
// key, such as BIL-142, in both.
import type { TabMetadata } from './types';
import { parseUrl, type ParsedUrl } from './utils/keywords';

export interface TabProject {
  /** Tabs of one project share this. Different windows never share one. */
  id: string;
  name: string;
  /**
   * What the project is known by. A repo and a ticket team that nothing links
   * may still be one project, so only two of the same kind are surely different.
   */
  hasRepo: boolean;
  hasTickets: boolean;
  /** Set when only a word in the title hints at the project. */
  hint?: boolean;
}

export type TabProjects = Map<number, TabProject>;

interface Page {
  tab: TabMetadata;
  url: ParsedUrl;
}

interface Ticket {
  prefix: string;
  key: string;
}

interface Clues {
  tab: TabMetadata;
  host: string;
  segments: string[];
  /** Address of the repo or similar that the tab is in, "host/owner/name". */
  repo?: string;
  /** The name as the address writes it. */
  repoName?: string;
  /** Set when the tab is the page of a ticket. */
  ticket?: Ticket;
}

const TICKET_KEY = /(?<![\p{L}\p{N}])([A-Z][A-Z0-9]{1,9})-(\d{1,6})(?!\p{N})/gu;
/** Shorter names, such as "web", are too common to look for in other tabs. */
const MIN_NAME_LENGTH = 4;

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function ticketKeys(text: string): Ticket[] {
  return [...text.matchAll(TICKET_KEY)].map(([key, prefix]) => ({
    prefix,
    key,
  }));
}

/** The leading path that the title repeats, as in "owner/name" or "owner / name". */
function repoPath(segments: string[], title: string): string[] | undefined {
  if (!segments[1] || !title.toLowerCase().includes(segments[1].toLowerCase()))
    return undefined;
  let found: string[] | undefined;
  for (let length = 2; length <= Math.min(segments.length, 5); length++) {
    const path = segments.slice(0, length);
    const pattern = path.map(escapeRegExp).join('\\s*/\\s*');
    if (
      !new RegExp(
        `(?<![\\p{L}\\p{N}/])${pattern}(?![\\p{L}\\p{N}])`,
        'iu'
      ).test(title)
    ) {
      break;
    }
    found = path;
  }
  return found?.some((segment) => /\p{L}/u.test(segment)) ? found : undefined;
}

function readClues(pages: Page[]): Clues[] {
  const clues = pages.map(({ tab, url }): Clues => {
    const host = url.hostKey;
    const segments = url.path.split('/').filter(Boolean).map(decodeSegment);
    const repo = repoPath(segments, tab.title);
    const inPath = new Set(segments.map((segment) => segment.toUpperCase()));
    return {
      tab,
      host,
      segments,
      repo: repo && [host, ...repo].join('/').toLowerCase(),
      repoName: repo?.at(-1),
      ticket: ticketKeys(tab.title).find(({ key }) => inPath.has(key)),
    };
  });
  // Pages of a repo whose own title leaves the name out.
  const repos = new Set(clues.map(({ repo }) => repo));
  for (const clue of clues) {
    for (let end = clue.segments.length; !clue.repo && end >= 2; end--) {
      const path = [clue.host, ...clue.segments.slice(0, end)]
        .join('/')
        .toLowerCase();
      if (repos.has(path)) {
        clue.repo = path;
        clue.repoName = clue.segments[end - 1];
      }
    }
  }
  return clues;
}

/** Ticket keys a tab mentions, also in lowercase as in a branch name. */
function mentions({ tab, segments }: Clues, prefixes: Set<string>): Ticket[] {
  const text = [tab.title, ...segments.map((part) => part.toUpperCase())];
  return text.flatMap(ticketKeys).filter(({ prefix }) => prefixes.has(prefix));
}

const repoName = (repo: string) => repo.slice(repo.lastIndexOf('/') + 1);
const nameWords = (name: string) =>
  name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** "CHK" for "checkout". Vowels are left out, or "SEC" would fit "search". */
function isAbbreviation(short: string, word: string): boolean {
  if (
    short.length < 3 ||
    short[0] !== word[0] ||
    /[aeiou]/.test(short.slice(1))
  )
    return false;
  let at = 0;
  for (const letter of word) if (letter === short[at]) at++;
  return at === short.length;
}

/** How well a ticket prefix reads as short for a repo name. 0 is not at all. */
function prefixFit(prefix: string, name: string): number {
  const short = prefix.toLowerCase();
  const words = nameWords(name);
  if (words.includes(short) || words.join('') === short) return 4;
  if (short.length >= 3 && words.some((word) => word.startsWith(short))) {
    return 3;
  }
  if (words.length > 1 && words.map((word) => word[0]).join('') === short) {
    return 2;
  }
  return words.some((word) => isAbbreviation(short, word)) ? 1 : 0;
}

class Links {
  private readonly parent = new Map<string, string>();

  find(node: string): string {
    const parent = this.parent.get(node) ?? node;
    return parent === node ? node : this.find(parent);
  }

  join(a: string, b: string): void {
    this.parent.set(this.find(a), this.find(b));
  }
}

const teamNode = (prefix: string) => `team ${prefix}`;

/** Links ticket teams to repos. Returns single tickets linked on their own. */
function linkTickets(
  clues: Clues[],
  repos: string[],
  prefixes: Set<string>,
  links: Links
): Map<string, string> {
  const reposByKey = new Map<string, Set<string>>();
  const keysByPrefix = new Map<string, Set<string>>();
  for (const clue of clues) {
    if (!clue.repo) continue;
    for (const { prefix, key } of mentions(clue, prefixes)) {
      reposByKey.set(key, (reposByKey.get(key) ?? new Set()).add(clue.repo));
      keysByPrefix.set(
        prefix,
        (keysByPrefix.get(prefix) ?? new Set()).add(key)
      );
    }
  }

  const single = new Map<string, string>();
  for (const prefix of prefixes) {
    const keys = [...(keysByPrefix.get(prefix) ?? [])];
    if (keys.length > 0) {
      const own = new Set(
        keys
          .map((key) => reposByKey.get(key)!)
          .filter((mentioned) => mentioned.size === 1)
          .flatMap((mentioned) => [...mentioned])
      );
      if (own.size <= 1) {
        // Work on one ticket reaches into every repo that mentions it.
        for (const key of keys) {
          for (const repo of reposByKey.get(key)!) {
            links.join(teamNode(prefix), repo);
          }
        }
      } else {
        // The team works on several projects, so only the ticket itself counts.
        for (const key of keys) {
          const mentioned = [...reposByKey.get(key)!];
          if (mentioned.length === 1) single.set(key, mentioned[0]);
        }
      }
      continue;
    }

    const fits = repos
      .map((repo) => ({ repo, fit: prefixFit(prefix, repoName(repo)) }))
      .filter(({ fit }) => fit > 0)
      .sort((a, b) => b.fit - a.fit);
    if (fits.length > 0 && fits[0].fit !== fits[1]?.fit) {
      links.join(teamNode(prefix), fits[0].repo);
    }
  }
  return single;
}

/**
 * The repo that this tab of another site names, if it is only one. A full name
 * of several words, such as "checkout-web", is certain. A plain word such as
 * "search" may mean anything, so it only hints.
 */
function namedRepo(
  { segments, tab }: Clues,
  repos: string[]
): { repo: string; hint: boolean } | undefined {
  const text = [...segments, tab.title].join(' ').toLowerCase();
  const names = new Set(text.split(/[^\p{L}\p{N}._-]+/u));
  const words = new Set(nameWords(text));
  const pick = (matches: (name: string) => boolean) => {
    const found = repos.filter((repo) => matches(repoName(repo)));
    return found.length === 1 ? found[0] : undefined;
  };
  const certain = pick((name) => nameWords(name).length > 1 && names.has(name));
  if (certain) return { repo: certain, hint: false };
  const hinted = pick((name) =>
    nameWords(name).some(
      (word) => word.length >= MIN_NAME_LENGTH && words.has(word)
    )
  );
  return hinted ? { repo: hinted, hint: true } : undefined;
}

const capitalize = (word: string) =>
  word.charAt(0).toUpperCase() + word.slice(1);

/** "checkout-web" and "checkout-api" are the project "Checkout". */
function projectName(repos: string[], prefixes: string[]): string {
  if (repos.length === 0) return prefixes[0];
  const names = repos.map((name) => name.split(/[-_]+/).filter(Boolean));
  const end = names[0].findIndex((word, i) =>
    names.some((words) => words[i]?.toLowerCase() !== word.toLowerCase())
  );
  const shared = end < 0 ? names[0] : names[0].slice(0, end);
  if (shared.length > 0) return shared.map(capitalize).join(' ');
  return prefixes[0] ?? names[0].map(capitalize).join(' ');
}

function findInWindow(pages: Page[], windowId: number): TabProjects {
  const clues = readClues(pages);
  const repos = [...new Set(clues.flatMap(({ repo }) => repo ?? []))].sort();
  const prefixes = new Set(
    clues.flatMap(({ ticket }) => ticket?.prefix ?? []).sort()
  );
  if (repos.length === 0 && prefixes.size === 0) return new Map();

  const links = new Links();
  const single = linkTickets(clues, repos, prefixes, links);

  const shownNames = new Map(
    clues.map(({ repo, repoName: name }) => [repo, name] as const)
  );
  const members = new Map<string, { repos: string[]; prefixes: string[] }>();
  const membersOf = (node: string) => {
    const root = links.find(node);
    const found = members.get(root) ?? { repos: [], prefixes: [] };
    members.set(root, found);
    return found;
  };
  for (const repo of repos) membersOf(repo).repos.push(repo);
  for (const prefix of prefixes)
    membersOf(teamNode(prefix)).prefixes.push(prefix);

  const sharedTeams = new Set(
    [...single.keys()].map((key) => key.slice(0, key.indexOf('-')))
  );
  const nodeOfTicket = ({ prefix, key }: Ticket): string | undefined => {
    if (single.has(key)) return single.get(key);
    const team = teamNode(prefix);
    // An unlinked team tells projects apart only if there is another one.
    return membersOf(team).repos.length > 0 ||
      (prefixes.size > 1 && !sharedTeams.has(prefix))
      ? team
      : undefined;
  };

  const projects: TabProjects = new Map();
  for (const clue of clues) {
    const ticket = clue.ticket ?? mentions(clue, prefixes)[0];
    const certain = clue.repo ?? (ticket && nodeOfTicket(ticket));
    const named = certain ? undefined : namedRepo(clue, repos);
    const node = certain ?? named?.repo;
    if (!node) continue;
    const { repos: own, prefixes: teams } = membersOf(node);
    projects.set(clue.tab.id, {
      id: `${windowId} ${links.find(node)}`,
      name: projectName(
        own.map((repo) => shownNames.get(repo) ?? repoName(repo)),
        teams
      ),
      hasRepo: own.length > 0,
      hasTickets: teams.length > 0,
      hint: named?.hint,
    });
  }
  return projects;
}

/**
 * Finds the project of every tab that shows one. Each window is on its own, so
 * a private window cannot affect the groups of a normal one.
 */
export function findProjects(
  tabs: TabMetadata[],
  parsedUrls: ParsedUrl[] = tabs.map((tab) => parseUrl(tab.url))
): TabProjects {
  const windows = new Map<number, Page[]>();
  tabs.forEach((tab, index) => {
    const page = { tab, url: parsedUrls[index] };
    const members = windows.get(tab.windowId);
    if (members) members.push(page);
    else windows.set(tab.windowId, [page]);
  });
  return new Map(
    [...windows].flatMap(([windowId, pages]) => [
      ...findInWindow(pages, windowId),
    ])
  );
}

/** Project score of a tab whose title only hints at the project of the other. */
const HINT_SCORE = 0.5;

/** 1 for one project, 0 for two, or null when the tabs do not say. */
export function calculateProjectScore(
  a: TabProject | undefined,
  b: TabProject | undefined
): number | null {
  if (!a || !b || (a.hint && b.hint)) return null;
  const unsure = a.hint || b.hint;
  if (a.id === b.id) return unsure ? HINT_SCORE : 1;
  if (unsure) return null;
  return (a.hasRepo && b.hasRepo) || (a.hasTickets && b.hasTickets) ? 0 : null;
}
