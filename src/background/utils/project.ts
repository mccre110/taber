// Project identity from tab titles and URLs. Used so a shared task can
// outweigh a shared hostname, without a list of sites.

import { parseUrl, type ParsedUrl } from './keywords';

/** Path words that name a view, not a project. */
const RESERVED_PATH = new Set([
  'about',
  'actions',
  'apps',
  'blob',
  'browse',
  'collections',
  'comments',
  'commit',
  'commits',
  'compare',
  'dashboard',
  'discussions',
  'docs',
  'download',
  'edit',
  'explore',
  'features',
  'files',
  'home',
  'inbox',
  'issue',
  'issues',
  'login',
  'marketplace',
  'merge_requests',
  'new',
  'news',
  'notifications',
  'sport',
  'orgs',
  'packages',
  'pipelines',
  'projects',
  'pull',
  'pulls',
  'raw',
  'releases',
  'search',
  'security',
  'settings',
  'sponsors',
  'src',
  'tags',
  'tree',
  'trending',
  'users',
  'wiki',
]);

/** Ticket keys such as LED-88. A trailing hyphen means a slug, not a ticket. */
const TICKET_KEY = /\b([A-Za-z][A-Za-z0-9]{1,9})-(\d+)(?![\w-])/g;

/** Host labels that name a service, not a project. */
const GENERIC_HOST_LABELS = new Set([
  'account',
  'api',
  'app',
  'blog',
  'calendar',
  'cdn',
  'docs',
  'drive',
  'help',
  'mail',
  'my',
  'shop',
  'static',
  'status',
  'support',
  'www',
]);

const REPO_NAV = new Set([
  'community',
  'forks',
  'graphs',
  'network',
  'pulse',
  'stargazers',
  'watchers',
]);

export interface ProjectIdentity {
  /** Repo slug, ticket prefix, or product subdomain. */
  keys: Set<string>;
  /** Repo slug or product subdomain. */
  repos: Set<string>;
  /** Ticket keys such as led-88. */
  tickets: Set<string>;
  /** Ticket prefixes such as led. */
  prefixes: Set<string>;
}

function usableKey(
  value: string | undefined,
  minLength: number
): string | null {
  if (!value) return null;
  const key = value.toLowerCase();
  if (key.length < minLength || RESERVED_PATH.has(key) || /^\d+$/.test(key)) {
    return null;
  }
  return key;
}

function pathParts(parsed: ParsedUrl): string[] {
  return parsed.path
    .split('/')
    .filter(Boolean)
    .map((part) => {
      try {
        return decodeURIComponent(part).toLowerCase();
      } catch {
        return part.toLowerCase();
      }
    });
}

function haystackHasKey(haystack: string, key: string): boolean {
  if (key.length < 2) return false;
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(haystack);
}

function collectTickets(text: string, identity: ProjectIdentity): void {
  TICKET_KEY.lastIndex = 0;
  for (const match of text.matchAll(TICKET_KEY)) {
    const prefix = match[1].toLowerCase();
    if (prefix.length < 2) continue;
    identity.tickets.add(`${prefix}-${match[2]}`);
    identity.prefixes.add(prefix);
    identity.keys.add(prefix);
  }
}

function prefixMatchesRepo(prefix: string, repo: string): boolean {
  if (keysMatch(prefix, repo)) return true;
  if (prefix.length < 3 || repo.length < prefix.length) return false;
  if (repo.length > prefix.length + 4) return false;
  let i = 0;
  for (const ch of repo) {
    if (ch === prefix[i]) i += 1;
    if (i === prefix.length) return true;
  }
  return false;
}

function hostOf(parsed: ParsedUrl): string {
  return (parsed.hostKey.split(':')[0] ?? '').toLowerCase();
}

function registrableOf(parsed: ParsedUrl): string {
  return (parsed.registrableDomain.split(':')[0] ?? '').toLowerCase();
}

/**
 * Reads project keys from a URL and title: owner/repo paths, ticket keys,
 * and a product subdomain such as ledger.example.com.
 */
export function projectIdentity(
  url: string,
  title: string,
  parsed: ParsedUrl = parseUrl(url)
): ProjectIdentity {
  const identity: ProjectIdentity = {
    keys: new Set(),
    repos: new Set(),
    tickets: new Set(),
    prefixes: new Set(),
  };
  collectTickets(`${title} ${url}`, identity);

  const parts = pathParts(parsed).filter((part) => part !== '-');
  if (
    parts.length >= 2 &&
    parts[0].length >= 3 &&
    !RESERVED_PATH.has(parts[0]) &&
    !RESERVED_PATH.has(parts[1]) &&
    !REPO_NAV.has(parts[2] ?? '')
  ) {
    const repo = usableKey(parts[1], 2);
    // A path alone is not a project: government and shop URLs use the same
    // two-segment shape. Code-host titles name the owner and repo.
    const marker = `${parts[0]}/${parts[1]}`;
    if (repo && title.toLowerCase().includes(marker)) {
      identity.repos.add(repo);
      identity.keys.add(repo);
    }
  }

  const host = hostOf(parsed);
  const registrable = registrableOf(parsed);
  if (
    host &&
    registrable &&
    host !== registrable &&
    host.endsWith(`.${registrable}`) &&
    !parsed.isIp
  ) {
    const label = host
      .slice(0, host.length - registrable.length - 1)
      .split('.')[0];
    if (
      label &&
      !GENERIC_HOST_LABELS.has(label) &&
      label !== 'localhost' &&
      haystackHasKey(title.toLowerCase(), label)
    ) {
      const key = usableKey(label, 3);
      if (key) {
        identity.repos.add(key);
        identity.keys.add(key);
      }
    }
  }

  return identity;
}

function keysMatch(left: string, right: string): boolean {
  if (left === right) return true;
  const shorter = left.length <= right.length ? left : right;
  const longer = left.length <= right.length ? right : left;
  return shorter.length >= 3 && longer.startsWith(shorter);
}

function sharedKeys(a: ProjectIdentity, b: ProjectIdentity): string[] {
  const shared: string[] = [];
  for (const left of a.repos) {
    for (const right of b.repos) {
      if (keysMatch(left, right)) {
        shared.push(left.length >= right.length ? left : right);
      }
    }
  }
  for (const prefix of a.prefixes) {
    for (const repo of b.repos) {
      if (prefixMatchesRepo(prefix, repo)) {
        shared.push(repo.length >= prefix.length ? repo : prefix);
      }
    }
  }
  for (const prefix of b.prefixes) {
    for (const repo of a.repos) {
      if (prefixMatchesRepo(prefix, repo)) {
        shared.push(repo.length >= prefix.length ? repo : prefix);
      }
    }
  }
  return shared;
}

function titleTokens(title: string, url: string): string[] {
  return `${title} ${url}`
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function titleHasKey(
  title: string,
  url: string,
  identity: ProjectIdentity
): boolean {
  const haystack = `${title} ${url}`.toLowerCase();
  for (const key of identity.keys) {
    if (haystackHasKey(haystack, key)) {
      return true;
    }
  }
  const tokens = titleTokens(title, url);
  for (const prefix of identity.prefixes) {
    for (const token of tokens) {
      if (prefixMatchesRepo(prefix, token)) {
        return true;
      }
    }
  }
  return false;
}

function sameHost(parsed1?: ParsedUrl, parsed2?: ParsedUrl): boolean {
  return Boolean(
    parsed1?.hostKey && parsed2?.hostKey && parsed1.hostKey === parsed2.hostKey
  );
}

/** True when both tabs name a project and those names disagree. */
export function projectsConflict(
  url1: string,
  title1: string,
  url2: string,
  title2: string,
  parsed1?: ParsedUrl,
  parsed2?: ParsedUrl
): boolean {
  const a = projectIdentity(url1, title1, parsed1);
  const b = projectIdentity(url2, title2, parsed2);
  if (a.keys.size === 0 || b.keys.size === 0) {
    return false;
  }
  if (sharedKeys(a, b).length > 0) {
    return false;
  }
  for (const ticket of a.tickets) {
    if (b.tickets.has(ticket)) return false;
  }
  if (titleHasKey(title1, url1, b) || titleHasKey(title2, url2, a)) {
    return false;
  }
  return true;
}

/**
 * Same host, and one tab names a project the other tab does not share.
 * A repo page and a host landing page fall in this case.
 */
export function projectsDiverge(
  url1: string,
  title1: string,
  url2: string,
  title2: string,
  parsed1?: ParsedUrl,
  parsed2?: ParsedUrl
): boolean {
  if (projectsConflict(url1, title1, url2, title2, parsed1, parsed2)) {
    return true;
  }
  if (!sameHost(parsed1, parsed2)) {
    return false;
  }
  const a = projectIdentity(url1, title1, parsed1);
  const b = projectIdentity(url2, title2, parsed2);
  if (a.keys.size === 0 && b.keys.size === 0) {
    return false;
  }
  if (a.keys.size > 0 && b.keys.size > 0) {
    return false;
  }
  const named = a.keys.size > 0 ? a : b;
  const otherTitle = a.keys.size > 0 ? title2 : title1;
  const otherUrl = a.keys.size > 0 ? url2 : url1;
  return !titleHasKey(otherTitle, otherUrl, named);
}

/**
 * How strongly two tabs name the same project. 0 means no shared project
 * signal. A shared ticket key scores 1.
 */
export function projectAffinity(
  url1: string,
  title1: string,
  url2: string,
  title2: string,
  parsed1?: ParsedUrl,
  parsed2?: ParsedUrl
): number {
  const a = projectIdentity(url1, title1, parsed1);
  const b = projectIdentity(url2, title2, parsed2);

  for (const ticket of a.tickets) {
    if (b.tickets.has(ticket)) {
      return 1;
    }
  }

  const shared = sharedKeys(a, b);
  if (shared.length > 0) {
    return 0.9;
  }

  if (titleHasKey(title1, url1, b) || titleHasKey(title2, url2, a)) {
    return 0.85;
  }

  return 0;
}

/** Shared project label for a cluster, preferring a repo name over a ticket prefix. */
export function sharedProjectName(
  tabs: Array<{ url: string; title: string }>
): string | null {
  if (tabs.length === 0) return null;
  const identities = tabs.map((tab) => projectIdentity(tab.url, tab.title));
  const vocabulary = new Set<string>();
  for (const identity of identities) {
    for (const key of identity.keys) vocabulary.add(key);
  }

  const families: string[][] = [];
  for (const key of vocabulary) {
    const family = families.find((group) =>
      group.some(
        (member) =>
          keysMatch(member, key) ||
          prefixMatchesRepo(member, key) ||
          prefixMatchesRepo(key, member)
      )
    );
    if (family) family.push(key);
    else families.push([key]);
  }

  const counts = families.map((family) => {
    let count = 0;
    for (let i = 0; i < tabs.length; i++) {
      const haystack = `${tabs[i].title} ${tabs[i].url}`.toLowerCase();
      const hit =
        family.some((key) => identities[i].keys.has(key)) ||
        family.some((key) => haystackHasKey(haystack, key));
      if (hit) count += 1;
    }
    const label = [...family].sort(
      (a, b) => b.length - a.length || a.localeCompare(b)
    )[0];
    return { label, count };
  });

  const needed = Math.max(1, Math.ceil(tabs.length * 0.6));
  const ranked = counts
    .filter(({ count }) => count >= needed)
    .sort((a, b) => {
      if (b.label.length !== a.label.length) {
        return b.label.length - a.label.length;
      }
      if (b.count !== a.count) return b.count - a.count;
      return a.label.localeCompare(b.label);
    });
  const best = ranked[0]?.label;
  if (!best) return null;
  return best.charAt(0).toUpperCase() + best.slice(1);
}
