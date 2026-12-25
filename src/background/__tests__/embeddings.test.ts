import {
  cosineTitleScore,
  embeddingText,
  embedTabs,
  pruneEmbeddingCache,
  setEmbedderForTests,
  clearEmbeddingCache,
  MINILM_HOST_MU,
  EMBEDDING_CACHE_KEY,
} from '../embeddings';
import { TabMetadata } from '../types';

function tab(
  id: number,
  title: string,
  url = 'https://example.com/page'
): TabMetadata {
  return {
    id,
    url,
    title,
    windowId: 1,
    createdAt: 0,
    keywords: [],
  };
}

describe('embeddingText', () => {
  it('embeds the stripped title plus hostname', () => {
    expect(
      embeddingText(
        'Lisbon flights - YouTube',
        'https://www.youtube.com/watch?v=1'
      )
    ).toBe('Lisbon flights (youtube.com)');
  });
});

describe('cosineTitleScore', () => {
  it('returns 1 for identical unit vectors after baseline removal', () => {
    const vector = Float32Array.from([1, 0, 0]);
    expect(cosineTitleScore(vector, vector)).toBeCloseTo(1, 5);
  });

  it('returns 0 when cosine is at or below the unrelated-title baseline', () => {
    const a = Float32Array.from([1, 0]);
    const b = Float32Array.from([
      MINILM_HOST_MU,
      Math.sqrt(1 - MINILM_HOST_MU ** 2),
    ]);
    expect(cosineTitleScore(a, b)).toBeCloseTo(0, 5);
  });
});

describe('embedTabs cache', () => {
  const embed = jest.fn(async (texts: string[]) =>
    texts.map((text, index) => Float32Array.from([text.length, index + 1, 0]))
  );

  beforeEach(async () => {
    embed.mockClear();
    setEmbedderForTests(embed);
    await clearEmbeddingCache();
  });

  afterEach(() => {
    setEmbedderForTests(null);
  });

  it('computes one vector per distinct title text and reuses it', async () => {
    const tabs = [
      tab(1, 'Trip to Lisbon', 'https://example.com/a'),
      tab(2, 'Trip to Lisbon', 'https://example.com/b'),
    ];

    const first = await embedTabs(tabs);
    expect(embed).toHaveBeenCalledTimes(1);
    expect(embed.mock.calls[0][0]).toEqual(['Trip to Lisbon (example.com)']);
    expect(first.get(1)).toEqual(first.get(2));

    embed.mockClear();
    const second = await embedTabs(tabs);
    expect(embed).not.toHaveBeenCalled();
    expect(second.get(1)).toEqual(first.get(1));
  });

  it('embeds private titles apart, even when a normal tab shares one', async () => {
    const secret = { ...tab(2, 'Trip to Lisbon'), incognito: true };
    await embedTabs([secret, tab(1, 'Work'), tab(3, 'Trip to Lisbon')]);
    expect(embed.mock.calls.map(([texts]) => texts)).toEqual([
      ['Work (example.com)', 'Trip to Lisbon (example.com)'],
      ['Trip to Lisbon (example.com)'],
    ]);

    await clearEmbeddingCache();
    await embedTabs([secret]);
    embed.mockClear();
    await embedTabs([secret, tab(3, 'Trip to Lisbon')]);
    expect(embed).toHaveBeenCalledTimes(1);
  });

  it('drops cached vectors when no open tab still uses that title', async () => {
    await embedTabs([tab(1, 'Keep me'), tab(2, 'Close me')]);
    await pruneEmbeddingCache([tab(1, 'Keep me')]);

    const stored = await chrome.storage.session.get([EMBEDDING_CACHE_KEY]);
    const cache = stored[EMBEDDING_CACHE_KEY] as Record<string, number[]>;
    expect(Object.keys(cache)).toEqual(['Keep me (example.com)']);
  });
});
