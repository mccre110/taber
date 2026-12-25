// Copyright 2024
// Unit tests for keyword extraction utilities

import {
  extractKeywords,
  calculateKeywordSimilarity,
  extractDomain,
  extractBasePath,
  parseUrl,
} from '../utils/keywords';

describe('extractKeywords', () => {
  it('should extract keywords from a simple title', () => {
    const keywords = extractKeywords('GitHub Actions CI', 5);
    expect(keywords).toContain('github');
    expect(keywords).toContain('actions');
    expect(keywords).toContain('ci');
  });

  it('should filter out stop words', () => {
    const keywords = extractKeywords('The GitHub Actions and the CI', 5);
    expect(keywords).not.toContain('the');
    expect(keywords).not.toContain('and');
    expect(keywords).toContain('github');
    expect(keywords).toContain('actions');
    expect(keywords).toContain('ci');
  });

  it('should handle titles with special characters', () => {
    const keywords = extractKeywords('GitHub: Actions & CI/CD Pipeline!', 5);
    expect(keywords).toContain('github');
    expect(keywords).toContain('actions');
    expect(keywords).toContain('pipeline');
  });

  it('should prioritize frequent words', () => {
    const keywords = extractKeywords('GitHub GitHub Actions GitHub CI', 3);
    expect(keywords[0]).toBe('github'); // Most frequent
    expect(keywords).toContain('actions');
    expect(keywords).toContain('ci');
  });

  it('should return empty array for empty title', () => {
    expect(extractKeywords('')).toEqual([]);
    expect(extractKeywords('   ')).toEqual([]);
  });

  it('should limit keywords to maxKeywords', () => {
    const keywords = extractKeywords(
      'GitHub Actions CI CD Pipeline Deployment Testing',
      3
    );
    expect(keywords.length).toBeLessThanOrEqual(3);
  });

  it('should filter out numbers', () => {
    const keywords = extractKeywords('GitHub 123 Actions 456', 5);
    expect(keywords).not.toContain('123');
    expect(keywords).not.toContain('456');
    expect(keywords).toContain('github');
    expect(keywords).toContain('actions');
  });

  it('should filter out very short words', () => {
    const keywords = extractKeywords('GitHub at to in Actions', 5);
    expect(keywords).not.toContain('at');
    expect(keywords).not.toContain('to');
    expect(keywords).not.toContain('in');
    expect(keywords).toContain('github');
    expect(keywords).toContain('actions');
  });

  it('should handle hyphenated words', () => {
    const keywords = extractKeywords('CI-CD Pipeline GitHub-Actions', 5);
    expect(keywords).toContain('ci-cd');
    expect(keywords).toContain('github-actions');
  });

  it('should be case-insensitive', () => {
    const keywords1 = extractKeywords('GitHub Actions CI', 5);
    const keywords2 = extractKeywords('github actions ci', 5);
    expect(keywords1).toEqual(keywords2);
  });
});

describe('calculateKeywordSimilarity', () => {
  it('should return 1.0 for identical keyword sets', () => {
    const keywords = ['github', 'actions', 'ci'];
    expect(calculateKeywordSimilarity(keywords, keywords)).toBe(1.0);
  });

  it('should return 0.0 for completely different keyword sets', () => {
    const keywords1 = ['github', 'actions', 'ci'];
    const keywords2 = ['aws', 'lambda', 'serverless'];
    expect(calculateKeywordSimilarity(keywords1, keywords2)).toBe(0.0);
  });

  it('should return intermediate score for partial overlap', () => {
    const keywords1 = ['github', 'actions', 'ci'];
    const keywords2 = ['github', 'ci', 'debugging'];
    const similarity = calculateKeywordSimilarity(keywords1, keywords2);
    expect(similarity).toBeGreaterThan(0.4);
    expect(similarity).toBeLessThan(0.7);
  });

  it('should return 0.0 when both sets are empty', () => {
    expect(calculateKeywordSimilarity([], [])).toBe(0.0);
  });

  it('should return 0.0 when one set is empty', () => {
    const keywords = ['github', 'actions'];
    expect(calculateKeywordSimilarity(keywords, [])).toBe(0.0);
    expect(calculateKeywordSimilarity([], keywords)).toBe(0.0);
  });

  it('should calculate correct Jaccard similarity', () => {
    // Set1: {a, b, c}, Set2: {b, c, d}
    // Intersection: {b, c} = 2, Union: {a, b, c, d} = 4
    // Jaccard = 2/4 = 0.5
    const keywords1 = ['a', 'b', 'c'];
    const keywords2 = ['b', 'c', 'd'];
    expect(calculateKeywordSimilarity(keywords1, keywords2)).toBe(0.5);
  });

  it('should handle duplicate keywords in sets', () => {
    const keywords1 = ['github', 'github', 'actions'];
    const keywords2 = ['github', 'actions', 'actions'];
    // Should treat as sets, so duplicates ignored
    expect(calculateKeywordSimilarity(keywords1, keywords2)).toBe(1.0);
  });
});

describe('parseUrl', () => {
  it('should return the same domain and base path as the separate helpers', () => {
    expect(parseUrl('https://github.com/user/repo/issues/123')).toMatchObject({
      domain: 'github.com',
      basePath: '/user/repo',
    });
  });

  it('should honor a custom path depth', () => {
    expect(
      parseUrl('https://github.com/user/repo/issues/123', 3)
    ).toMatchObject({
      domain: 'github.com',
      basePath: '/user/repo/issues',
    });
  });

  it('should return empty fields for invalid URLs', () => {
    expect(parseUrl('not a url')).toMatchObject({ domain: '', basePath: '' });
    expect(parseUrl('')).toMatchObject({ domain: '', basePath: '' });
  });
});

describe('extractDomain', () => {
  it('should extract domain from https URL', () => {
    expect(extractDomain('https://github.com/user/repo')).toBe('github.com');
  });

  it('should extract domain from http URL', () => {
    expect(extractDomain('http://example.com/path')).toBe('example.com');
  });

  it('should extract domain with subdomains', () => {
    expect(extractDomain('https://api.github.com/repos')).toBe(
      'api.github.com'
    );
  });

  it('should handle URLs with ports', () => {
    expect(extractDomain('http://localhost:3000/app')).toBe('localhost');
  });

  it('should return empty string for invalid URLs', () => {
    expect(extractDomain('not a url')).toBe('');
    expect(extractDomain('')).toBe('');
  });

  it('should extract domain from URL with query params', () => {
    expect(extractDomain('https://github.com/search?q=test')).toBe(
      'github.com'
    );
  });

  it('should extract domain from URL with hash', () => {
    expect(extractDomain('https://github.com/user/repo#readme')).toBe(
      'github.com'
    );
  });
});

describe('extractBasePath', () => {
  it('should extract base path with default depth', () => {
    expect(extractBasePath('https://github.com/user/repo/issues/123')).toBe(
      '/user/repo'
    );
  });

  it('should extract base path with custom depth', () => {
    expect(extractBasePath('https://github.com/user/repo/issues/123', 3)).toBe(
      '/user/repo/issues'
    );
  });

  it('should handle paths shorter than depth', () => {
    expect(extractBasePath('https://github.com/user', 2)).toBe('/user');
  });

  it('should return / for root path', () => {
    expect(extractBasePath('https://github.com/')).toBe('/');
  });

  it('should return empty string for invalid URLs', () => {
    expect(extractBasePath('not a url')).toBe('');
  });

  it('should handle trailing slashes', () => {
    expect(extractBasePath('https://github.com/user/repo/')).toBe('/user/repo');
  });

  it('should handle URLs with query params', () => {
    expect(extractBasePath('https://github.com/user/repo?tab=readme')).toBe(
      '/user/repo'
    );
  });

  it('should extract depth 1 correctly', () => {
    expect(extractBasePath('https://github.com/user/repo/issues', 1)).toBe(
      '/user'
    );
  });
});
