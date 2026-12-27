import {
  isSkippedSite,
  normalizeSkipSite,
  normalizeSkipSites,
} from '../skip-sites';

describe('skip sites', () => {
  it('normalizes a host or URL and drops www', () => {
    expect(normalizeSkipSite(' Mail.Google.com ')).toBe('mail.google.com');
    expect(normalizeSkipSite('https://www.calendar.google.com/calendar')).toBe(
      'calendar.google.com'
    );
    expect(normalizeSkipSite('')).toBeUndefined();
  });

  it('returns an empty list by default', () => {
    expect(normalizeSkipSites(undefined)).toEqual([]);
    expect(normalizeSkipSites([])).toEqual([]);
  });

  it('does not skip any host when the list is empty', () => {
    expect(isSkippedSite('https://mail.google.com/mail', [])).toBe(false);
  });

  it('skips a listed host and its subdomains', () => {
    expect(
      isSkippedSite('https://mail.google.com/mail', ['mail.google.com'])
    ).toBe(true);
    expect(
      isSkippedSite('https://inbox.mail.google.com/', ['mail.google.com'])
    ).toBe(true);
    expect(
      isSkippedSite('https://calendar.google.com/', ['mail.google.com'])
    ).toBe(false);
  });
});
