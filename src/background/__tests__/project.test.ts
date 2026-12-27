import {
  projectAffinity,
  projectIdentity,
  projectsConflict,
  sharedProjectName,
} from '../utils/project';

describe('projectIdentity', () => {
  it('reads a repo slug from an owner/repo path', () => {
    const identity = projectIdentity(
      'https://github.com/acme/billing/issues/9',
      'Rounding error · Issue #9 · acme/billing'
    );
    expect(identity.keys.has('billing')).toBe(true);
  });

  it('reads a ticket prefix from a tracker URL and title', () => {
    const identity = projectIdentity(
      'https://linear.app/acme/issue/BILL-12/invoice-rounding',
      'BILL-12 Invoice rounding'
    );
    expect(identity.keys.has('bill')).toBe(true);
    expect(identity.tickets.has('bill-12')).toBe(true);
  });

  it('does not treat reserved host pages as a project', () => {
    const identity = projectIdentity(
      'https://github.com/notifications',
      'Notifications'
    );
    expect(identity.keys.has('notifications')).toBe(false);
  });

  it('does not treat a registrable host label as a project subdomain', () => {
    const identity = projectIdentity(
      'https://www.bbc.co.uk/news',
      'BBC News - Home'
    );
    expect(identity.keys.has('bbc')).toBe(false);
  });

  it('does not treat a chapter slug as a ticket key', () => {
    const identity = projectIdentity(
      'https://doc.rust-lang.org/book/ch04-01-what-is-ownership.html',
      'What is Ownership? - The Rust Programming Language'
    );
    expect(identity.keys.size).toBe(0);
  });

  it('reads a short repo slug from an owner/repo path', () => {
    const identity = projectIdentity(
      'https://github.com/golang/go',
      'GitHub - golang/go: The Go programming language'
    );
    expect(identity.keys.has('go')).toBe(true);
  });
});

describe('projectAffinity', () => {
  it('matches a ticket prefix whose letters appear in order in the repo name', () => {
    expect(
      projectAffinity(
        'https://github.com/lumen/quartz',
        'quartz/src/index.ts · lumen/quartz',
        'https://linear.app/lumen/issue/QTZ-18/slow-first-load',
        'QTZ-18 Slow first load'
      )
    ).toBeGreaterThan(0.8);
  });

  it('matches a repo to a ticket whose prefix starts the repo name', () => {
    expect(
      projectAffinity(
        'https://github.com/northstar/ledger/pull/88',
        'Cap tax on split invoices · northstar/ledger',
        'https://linear.app/northstar/issue/LED-88/cap-tax-on-split-invoices',
        'LED-88 Cap tax on split invoices'
      )
    ).toBeGreaterThan(0.8);
  });

  it('matches a local tab whose title names the repo', () => {
    expect(
      projectAffinity(
        'https://github.com/northstar/ledger/actions/runs/1',
        'Cap tax · northstar/ledger',
        'http://localhost:3000/invoices',
        'Ledger invoices · local'
      )
    ).toBeGreaterThan(0.8);
  });

  it('matches a short ticket prefix to a repo name in another title', () => {
    expect(
      projectAffinity(
        'https://github.com/northstar/harbor/actions/runs/1',
        'Retry failed warehouse picks · northstar/harbor',
        'https://linear.app/northstar/issue/HAR-16/log-each-pick-retry',
        'HAR-16 Log each pick retry'
      )
    ).toBeGreaterThan(0.8);
  });

  it('scores unrelated projects as a conflict', () => {
    expect(
      projectsConflict(
        'https://github.com/facebook/react',
        'GitHub - facebook/react',
        'https://github.com/python/cpython',
        'GitHub - python/cpython'
      )
    ).toBe(true);
    expect(
      projectAffinity(
        'https://github.com/facebook/react',
        'GitHub - facebook/react',
        'https://github.com/python/cpython',
        'GitHub - python/cpython'
      )
    ).toBe(0);
  });
});

describe('sharedProjectName', () => {
  it('prefers the repo name when a group spans hosts', () => {
    expect(
      sharedProjectName([
        {
          url: 'https://github.com/acme/billing/pull/12',
          title: 'Fix invoice rounding · acme/billing',
        },
        {
          url: 'https://linear.app/acme/issue/BILL-12/invoice-rounding',
          title: 'BILL-12 Invoice rounding',
        },
      ])
    ).toBe('Billing');
  });
});
