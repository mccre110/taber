// Saves a MiniLM vector for every title in the fixtures. Each title is embedded
// on its own, because the quantized model gives a title slightly different
// vectors depending on what else is in the batch.
import { writeFileSync } from 'node:fs';
import { loadFixtures, RECORDED_SIZES } from './fixtures';
import { FIXTURES, REPO, VECTORS } from './paths';
import { encodeVector, Worker } from './production';

const print = console.log;
const fixtures = loadFixtures(FIXTURES);
const { embeddings } = (await Worker.start(REPO, 'minilm')).modules;

const vectors = new Map<string, string>();
for (const scenario of [
  ...fixtures.tune,
  ...fixtures.heldout,
  ...RECORDED_SIZES.map(fixtures.scale),
]) {
  for (const tab of scenario.tabs) {
    const text = embeddings.embeddingText(tab.title, tab.url);
    if (vectors.has(text)) continue;
    const result = await embeddings.embedTabs([
      { id: 1, ...tab, createdAt: 0, keywords: [] },
    ]);
    vectors.set(text, encodeVector(result.get(1)!));
  }
}
const sorted = [...vectors].sort(([a], [b]) => (a < b ? -1 : 1));
writeFileSync(
  VECTORS,
  `${JSON.stringify(Object.fromEntries(sorted), null, 1)}\n`
);
print(`Recorded ${sorted.length} vectors.`);
process.exit(0);
