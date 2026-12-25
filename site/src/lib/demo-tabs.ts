import { clusterTabs } from "../../../src/background/clustering"
import {
  embeddingText,
  MINILM_SIMILARITY_CONFIG,
} from "../../../src/background/embeddings"
import type {
  TabActivationHistory,
  TabMetadata,
} from "../../../src/background/types"
import { extractKeywords } from "../../../src/background/utils/keywords"
import SAMPLE_TABS from "./sample-tabs.json"
import SAMPLE_VECTORS from "./sample-vectors.json"

export interface DemoTab extends TabMetadata {
  host: string
}

export const DEMO_TABS: DemoTab[] = SAMPLE_TABS.map(({ title, url }, i) => ({
  id: i + 1,
  title,
  url,
  host: new URL(url).hostname,
  windowId: 1,
  createdAt: 0,
  keywords: extractKeywords(title),
}))

/**
 * What the extension's MiniLM model returned for each sample tab. After you
 * change the tabs, run `npm run screenshots` in demo/ to capture them again.
 */
const TITLE_EMBEDDINGS = new Map(
  DEMO_TABS.map(({ id, title, url }) => {
    const text = embeddingText(title, url)
    const vector = (SAMPLE_VECTORS as Record<string, number[]>)[text]
    if (!vector) throw new Error(`No saved title vector for "${text}".`)
    return [id, Float32Array.from(vector)]
  })
)

// The sample user has not switched between tabs yet.
const HISTORY: TabActivationHistory = {
  activations: new Map(),
  switchCounts: new Map(),
}

export interface DemoGroup {
  key: number
  name: string
  color: string
  tabs: DemoTab[]
}

// Taber picks the least-used Chrome group color. The demo ties color to the
// first tab instead, so groups keep their color while the slider moves.
const COLORS: Record<number, string> = {
  1: "var(--group-blue)",
  2: "var(--group-pink)",
  3: "var(--group-orange)",
}

/** Runs the extension's own clustering on the sample tabs. */
export function groupDemoTabs(threshold: number) {
  const groups: DemoGroup[] = []
  const loose: DemoTab[] = []
  const clusters = clusterTabs(DEMO_TABS, HISTORY, {
    threshold,
    similarityConfig: {
      ...MINILM_SIMILARITY_CONFIG,
      titleEmbeddings: TITLE_EMBEDDINGS,
    },
  })
  for (const cluster of clusters) {
    const tabs = DEMO_TABS.filter((tab) => cluster.tabIds.includes(tab.id))
    if (tabs.length < 2) loose.push(...tabs)
    else
      groups.push({
        key: tabs[0].id,
        name: cluster.name,
        color: COLORS[tabs[0].id] ?? "var(--group-green)",
        tabs,
      })
  }
  groups.sort((a, b) => a.key - b.key)
  loose.sort((a, b) => a.id - b.id)
  return { groups, loose }
}
