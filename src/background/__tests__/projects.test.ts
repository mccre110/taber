import { clusterTabs, updateClusters } from '../clustering';
import { calculateProjectScore, findProjects } from '../projects';
import { explainSimilarity, pairKey } from '../similarity';
import type { TabActivationHistory, TabMetadata } from '../types';
import { extractKeywords } from '../utils/keywords';

const noHistory: TabActivationHistory = {
  activations: new Map(),
  switchCounts: new Map(),
};

const tab = (
  id: number,
  url: string,
  title: string,
  windowId = 1
): TabMetadata => ({
  id,
  url: `https://${url}`,
  title,
  windowId,
  createdAt: 0,
  createdAtKnown: false,
  keywords: extractKeywords(title),
});

const billing = tab(1, 'github.com/acme/billing', 'acme/billing: Payments');
const billingPull = tab(
  2,
  'github.com/acme/billing/pull/418',
  'Round lines before summing · Pull Request #418 · acme/billing'
);
const mobile = tab(3, 'github.com/acme/mobile-app/pulls', 'acme/mobile-app');
const billTicket = tab(
  4,
  'linear.app/acme/issue/BIL-142/totals-off',
  'BIL-142 Totals off by a cent'
);
const mobileTicket = tab(
  5,
  'linear.app/acme/issue/MOB-77/arrive-twice',
  'MOB-77 Notifications arrive twice'
);

/** Tab ids by project name. */
function projectsOf(tabs: TabMetadata[]): Record<string, number[]> {
  const result: Record<string, number[]> = {};
  for (const [id, { name }] of findProjects(tabs)) {
    (result[name] ??= []).push(id);
  }
  return result;
}

describe('findProjects', () => {
  it('should put tickets with the repo that their key is short for', () => {
    expect(
      projectsOf([billing, billingPull, mobile, billTicket, mobileTicket])
    ).toEqual({ Billing: [1, 2, 4], 'Mobile App': [3, 5] });
  });

  it('should follow ticket keys that a repo mentions in titles or branches', () => {
    const tabs = [
      tab(
        1,
        'git.example/zed/kestrel/pull/4',
        'WEB-12 Fix login · zed/kestrel'
      ),
      tab(2, 'tracker.example/browse/WEB-30', '[WEB-30] Slow search - Jira'),
      tab(3, 'git.example/zed/osprey', 'zed/osprey'),
      tab(4, 'git.example/zed/osprey/tree/ops-7-disk', 'zed/osprey at ops'),
      tab(5, 'tracker.example/browse/OPS-7', '[OPS-7] Disk full - Jira'),
    ];
    expect(projectsOf(tabs)).toEqual({ Kestrel: [1, 2], Osprey: [3, 4, 5] });
  });

  it('should split a ticket team that works on several repos', () => {
    const tabs = [
      tab(1, 'git.example/o/atlas/pull/1', 'ENG-311 Locale · o/atlas'),
      tab(2, 'git.example/o/harbor/pull/2', 'ENG-298 Stream · o/harbor'),
      tab(3, 'linear.app/o/issue/ENG-311/a', 'ENG-311 Wrong currency'),
      tab(4, 'linear.app/o/issue/ENG-298/b', 'ENG-298 Job never ends'),
      tab(5, 'linear.app/o/issue/ENG-400/c', 'ENG-400 Something else'),
    ];
    expect(projectsOf(tabs)).toEqual({ Atlas: [1, 3], Harbor: [2, 4] });
  });

  it('should join repos that work on the same ticket', () => {
    const tabs = [
      tab(1, 'git.example/s/shop-web/pull/1', 'SHOP-90 Cart · s/shop-web'),
      tab(2, 'git.example/s/shop-api/pull/2', 'SHOP-90 Cart · s/shop-api'),
      tab(3, 'linear.app/s/issue/SHOP-90/x', 'SHOP-90 Cart forgets items'),
    ];
    expect(projectsOf(tabs)).toEqual({ Shop: [1, 2, 3] });
  });

  it('should read nested groups and spaced paths', () => {
    const tabs = [
      tab(1, 'gitlab.example/org/team/engine/-/issues', 'org / team / engine'),
      tab(2, 'gitlab.example/org/team/engine/-/jobs/8', 'Job 8 failed'),
    ];
    expect(projectsOf(tabs)).toEqual({ Engine: [1, 2] });
  });

  it('should let a full repo name join and a plain word only hint', () => {
    const projects = findProjects([
      mobile,
      tab(6, 'ci.example/builds/9', 'mobile-app build 9'),
      tab(7, 'docs.example/guide', 'Mobile fonts'),
    ]);
    expect(projects.get(6)?.hint).toBeFalsy();
    expect(projects.get(7)?.hint).toBe(true);
    const score = (a: number, b: number) =>
      calculateProjectScore(projects.get(a), projects.get(b));
    expect(score(3, 6)).toBe(1);
    expect(score(3, 7)).toBeGreaterThan(0);
    expect(score(3, 7)).toBeLessThan(1);
  });

  it('should find nothing in ordinary pages', () => {
    const tabs = [
      tab(1, 'news.example/world/europe', 'Rail strike in Europe'),
      tab(2, 'shop.example/item/UTF-8', 'A mug that says hello'),
      tab(3, 'wiki.example/COVID-19', 'COVID-19 - Encyclopedia'),
      tab(4, 'bad.example/%E0%A4%A', 'Broken address'),
      { ...tab(5, '', 'No address'), url: 'nonsense' },
    ];
    expect(findProjects(tabs)).toEqual(new Map());
  });

  it('should not learn from another window', () => {
    const projects = findProjects([
      billing,
      { ...billTicket, windowId: 2 },
      { ...billingPull, windowId: 2 },
    ]);
    expect(projects.get(1)?.id).not.toBe(projects.get(2)?.id);
    expect(projects.get(4)?.id).toBe(projects.get(2)?.id);
    expect(findProjects([billing, { ...billTicket, windowId: 2 }]).has(4)).toBe(
      false
    );
  });
});

describe('calculateProjectScore', () => {
  it('should only call projects different when both are of one kind', () => {
    const projects = findProjects([billing, mobile, billTicket, mobileTicket]);
    const score = (a: number, b: number) =>
      calculateProjectScore(projects.get(a), projects.get(b));
    expect(score(1, 4)).toBe(1);
    expect(score(1, 3)).toBe(0);
    expect(score(1, 99)).toBeNull();

    // Neither team can be linked to the repo, so either may belong to it.
    const unlinked = findProjects([
      tab(1, 'git.example/f/kestrel', 'f/kestrel'),
      tab(2, 'linear.app/f/issue/GRW-1/a', 'GRW-1 Signup'),
      tab(3, 'linear.app/f/issue/PLT-2/b', 'PLT-2 Quota'),
    ]);
    expect(calculateProjectScore(unlinked.get(1), unlinked.get(2))).toBeNull();
    expect(calculateProjectScore(unlinked.get(2), unlinked.get(3))).toBe(0);
  });

  it('should show up in the explained score', () => {
    const { score, signals } = explainSimilarity(
      billing,
      billTicket,
      noHistory,
      { projects: findProjects([billing, billTicket]) }
    );
    expect(signals[0]).toEqual({ name: 'Project', value: 1, weight: 0.5 });
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
    expect(sum(signals.map(({ weight }) => weight))).toBeCloseTo(1);
    expect(sum(signals.map((s) => s.weight * s.value))).toBeCloseTo(score);
  });
});

describe('grouping by project', () => {
  const tabs = [billing, billingPull, mobile, billTicket, mobileTicket];
  const groups = (
    config: Parameters<typeof clusterTabs>[2] = {},
    of: TabMetadata[] = tabs
  ) =>
    Object.fromEntries(
      clusterTabs(of, noHistory, { threshold: 0.325, ...config })
        .filter(({ tabIds }) => tabIds.length > 1)
        .map(({ name, tabIds }) => [name, [...tabIds].sort()])
    );

  it('should make one group per project instead of one per site', () => {
    expect(groups()).toEqual({ Billing: [1, 2, 4], 'Mobile App': [3, 5] });
  });

  it('should keep a tab out of the group the user took it from', () => {
    const cannotLink = new Set([pairKey(4, 1), pairKey(4, 2)]);
    expect(groups({ cannotLink })).toEqual({
      Billing: [1, 2],
      'Mobile App': [3, 5],
    });
  });

  it('should keep tabs of two projects together when the user put them so', () => {
    const together = groups({ mustLink: new Set([pairKey(1, 3)]) });
    expect(
      Object.values(together).some((ids) => ids.includes(1) && ids.includes(3))
    ).toBe(true);
  });

  it('should bring a whole unlinked team along once one ticket is put in', () => {
    const unlinked = [
      tab(1, 'git.example/f/kestrel', 'f/kestrel'),
      tab(2, 'git.example/f/kestrel/pull/3', 'Move signup · f/kestrel'),
      tab(3, 'linear.app/f/issue/GRW-1/a', 'GRW-1 Trial emails'),
      tab(4, 'linear.app/f/issue/GRW-2/b', 'GRW-2 Referral page'),
      tab(5, 'linear.app/f/issue/PLT-2/c', 'PLT-2 Quota alerts'),
    ];
    expect(groups({}, unlinked)).toEqual({ Kestrel: [1, 2], GRW: [3, 4] });
    const mustLink = new Set([pairKey(1, 3)]);
    expect(Object.values(groups({ mustLink }, unlinked))).toEqual([
      [1, 2, 3, 4],
    ]);
  });

  it('should keep the name that the user gave', () => {
    const [first] = clusterTabs(tabs, noHistory, { threshold: 0.325 });
    const updated = updateClusters(
      [{ ...first, name: 'Money', userNamed: true }],
      tabs,
      noHistory,
      { threshold: 0.325 }
    );
    expect(updated.find(({ id }) => id === first.id)?.name).toBe('Money');
  });

  it('should name mixed tabs of several sites after a word most share', () => {
    const trip = [
      tab(1, 'air.example/a', 'Lisbon flights'),
      tab(2, 'stay.example/b', 'Lisbon hotels'),
      tab(3, 'map.example/c', 'Tram map'),
    ];
    const mustLink = new Set([pairKey(1, 2), pairKey(2, 3)]);
    expect(Object.keys(groups({ mustLink }, trip))).toEqual(['Lisbon']);
  });
});
