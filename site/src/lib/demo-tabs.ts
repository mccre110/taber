import { clusterTabs } from "../../../src/background/clustering"
import type {
  TabActivationHistory,
  TabMetadata,
} from "../../../src/background/types"
import { extractKeywords } from "../../../src/background/utils/keywords"

// [title, url, minutes since the first tab was opened]
const SAMPLE: [string, string, number][] = [
  ["Lisbon flights in May", "https://flights.example/lisbon", 0],
  ["useEffect cleanup guide", "https://react.example/learn/effects", 41],
  ["Sourdough starter recipe", "https://bread.example/recipes/starter", 90],
  ["Lisbon hotels near Alfama", "https://stays.example/lisbon", 0.5],
  ["Inbox", "https://mail.example/", 200],
  ["useEffect runs twice", "https://answers.example/q/useeffect", 41.5],
  ["Lisbon tram 28 map", "https://maps.example/tram-28", 1.5],
  ["Sourdough hydration calculator", "https://bread.example/tools/water", 90.5],
  ["Fix useEffect race", "https://code.example/app/pull/12", 42.5],
]

export interface DemoTab extends TabMetadata {
  host: string
}

export const DEMO_TABS: DemoTab[] = SAMPLE.map(([title, url, minute], i) => ({
  id: i + 1,
  title,
  url,
  host: new URL(url).hostname,
  windowId: 1,
  createdAt: minute * 60_000,
  keywords: extractKeywords(title),
}))

// How often the sample user flipped between two tabs, keyed by tab id.
const HISTORY: TabActivationHistory = {
  activations: new Map(),
  switchCounts: new Map([
    ["1-4", 5],
    ["1-7", 4],
    ["4-7", 4],
    ["2-6", 4],
    ["2-9", 4],
    ["6-9", 5],
    ["3-8", 2],
  ]),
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
  for (const cluster of clusterTabs(DEMO_TABS, HISTORY, { threshold })) {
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
