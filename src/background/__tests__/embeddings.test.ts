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

  it('strips a leading tab counter before embedding', () => {
    expect(embeddingText('(3) Inbox - Gmail', 'https://mail.google.com/')).toBe(
      'Inbox (mail.google.com)'
    );
    expect(embeddingText('(99+) Notifications', 'https://example.com/')).toBe(
      'Notifications (example.com)'
    );
  });

  it('caps long titles without splitting a surrogate pair', () => {
    const emoji = '\u{1F600}';
    const long = 'a'.repeat(255) + emoji;
    const result = embeddingText(long, 'https://example.com/');
    expect(result.startsWith('a'.repeat(255))).toBe(true);
    expect(result).not.toContain(emoji);
    expect(result).toBe(`${'a'.repeat(255)} (example.com)`);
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

  it('persists vectors as base64 in session storage', async () => {
    await embedTabs([tab(1, 'Encoded title')]);
    const stored = await chrome.storage.session.get([EMBEDDING_CACHE_KEY]);
    const entry = (stored[EMBEDDING_CACHE_KEY] as Record<string, string>)[
      'Encoded title (example.com)'
    ];
    expect(typeof entry).toBe('string');
    expect(entry).not.toContain(',');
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

  it('embeds missing titles in length-sorted batches of 16', async () => {
    const titles = Array.from({ length: 20 }, (_, i) =>
      `title-${i}-x`.padEnd(20 + i, 'y')
    );
    const tabs = titles.map((title, i) =>
      tab(i + 1, title, `https://example.com/${i}`)
    );
    await embedTabs(tabs);
    expect(embed.mock.calls.length).toBeGreaterThanOrEqual(2);
    const lengths = embed.mock.calls[0][0].map((t: string) => t.length);
    expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
    expect(embed.mock.calls[0][0].length).toBe(16);
    expect(embed.mock.calls[1][0].length).toBe(4);
  });

  it('makes the same batches whatever order the tabs are in', async () => {
    // Equal lengths, so that length alone does not settle the order.
    const tabs = Array.from({ length: 20 }, (_, i) =>
      tab(i + 1, `Title ${String.fromCharCode(97 + i)}`)
    );
    await embedTabs(tabs);
    const batches = embed.mock.calls.map(([texts]) => texts);

    await clearEmbeddingCache();
    embed.mockClear();
    await embedTabs([...tabs].reverse());
    expect(embed.mock.calls.map(([texts]) => texts)).toEqual(batches);
  });

  it('drops cached vectors when no open tab still uses that title', async () => {
    await embedTabs([tab(1, 'Keep me'), tab(2, 'Close me')]);
    await pruneEmbeddingCache([tab(1, 'Keep me')]);

    const stored = await chrome.storage.session.get([EMBEDDING_CACHE_KEY]);
    const cache = stored[EMBEDDING_CACHE_KEY] as Record<string, string>;
    expect(Object.keys(cache)).toEqual(['Keep me (example.com)']);
    expect(typeof cache['Keep me (example.com)']).toBe('string');
  });
});
