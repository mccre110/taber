/** Hosts the user asked Taber to leave out of auto-grouping. */

function stripWww(hostname: string): string {
  return hostname.replace(/^www\./i, '');
}

/** Host from a typed site or URL, or nothing if it is not a host. */
export function normalizeSkipSite(input: string): string | undefined {
  const raw = input.trim().toLowerCase();
  if (!raw) return undefined;
  const candidate = raw.includes('://') ? raw : `https://${raw}`;
  try {
    const host = stripWww(new URL(candidate).hostname);
    return host || undefined;
  } catch {
    return undefined;
  }
}

/** Unique normalized hosts, in the order they were given. */
export function normalizeSkipSites(sites: unknown): string[] {
  if (!Array.isArray(sites)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const site of sites) {
    if (typeof site !== 'string') continue;
    const host = normalizeSkipSite(site);
    if (!host || seen.has(host)) continue;
    seen.add(host);
    result.push(host);
  }
  return result;
}

function tabHost(url: string): string {
  try {
    return stripWww(new URL(url).hostname).toLowerCase();
  } catch {
    return '';
  }
}

/** True when the tab's host is a listed site or a subdomain of one. */
export function isSkippedSite(
  url: string | undefined,
  skipSites: readonly string[]
): boolean {
  if (!url || skipSites.length === 0) return false;
  const host = tabHost(url);
  if (!host) return false;
  return skipSites.some((site) => host === site || host.endsWith(`.${site}`));
}
