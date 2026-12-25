import { setImmediate } from 'node:timers/promises';
import type { Scenario } from './fixtures';
import { score, type Scores } from './metrics';
import type { Embeddings, Worker } from './production';
import { median } from './stats';

export const STAGES = {
  keywords: 'Extract title keywords for every tab',
  'embed-cold': 'Title vectors with an empty cache',
  'embed-warm': 'Title vectors when all are cached, including saving the cache',
  similarity: 'Score every tab pair',
  cluster: 'First clustering from a scored matrix, including naming',
  recluster: 'Clustering again and matching to the existing clusters',
  naming: 'Name every cluster (also part of cluster and recluster)',
  plan: 'Decide tab group changes when nothing changed',
  'cycle-cold': 'Full cycle with an empty vector cache and no groups',
  'cycle-warm': 'Full cycle when nothing changed since the last one',
  wake: 'Alarm wakes a stopped worker: load state, then every cycle it runs',
} as const;

export type Stage = keyof typeof STAGES;

export interface SpeedOptions {
  sizes: string[];
  stages: Stage[];
  /** Time to sample each stage for, per round. */
  budgetMs: number;
  minSamples: number;
}

export interface SizeResult {
  tabs: number;
  /** Milliseconds per run, by stage. */
  samples: Partial<Record<Stage, number[]>>;
  memory: {
    /** Heap held by one similarity matrix. */
    matrixBytes: number;
    /** Heap still held after a cycle: vectors, scores, and clusters. */
    retainedBytes: number;
    /** JSON written to extension storage by one unchanged cycle. */
    storageBytes: number;
    /** Browser API calls made by one unchanged cycle. */
    chromeCalls: number;
    /** Memory of the whole process, including the model. */
    rssBytes: number;
  };
  /** Whether the separate stages gave the same groups as the full cycle. */
  stagesMatchCycle: boolean;
  scores: Scores;
  groups: Array<{ name: string; tabs: number[] }>;
}

export interface SpeedResult {
  /** A fixed CPU task that shows whether the machine itself changed speed. */
  calibrationMs: number;
  modelLoadMs?: number;
  sizes: Record<string, SizeResult>;
}

const MAX_SAMPLES = 60;
const MIN_SAMPLE_MS = 0.25;
/** Stop sampling at this multiple of the budget, even with too few samples. */
const MAX_BUDGETS = 10;

/** Keeps results alive so the JIT cannot drop the work. */
export let sink: unknown;

interface Task {
  /** Untimed setup before every run. Its result is passed to `run`. */
  prepare?: () => unknown;
  run: (prepared?: unknown) => unknown;
}

async function timeOnce({ prepare, run }: Task, repeat = 1): Promise<number> {
  const prepared = prepare ? await prepare() : undefined;
  const start = performance.now();
  for (let i = 0; i < repeat; i++) {
    const result = run(prepared);
    sink = result instanceof Promise ? await result : result;
  }
  return (performance.now() - start) / repeat;
}

async function sample(task: Task, options: SpeedOptions): Promise<number[]> {
  // Warm up until the JIT has settled, or one long run has done the same.
  const warmup: number[] = [];
  const warmupEnd = performance.now() + options.budgetMs / 2;
  do {
    warmup.push(await timeOnce(task));
  } while (performance.now() < warmupEnd && warmup.length < 2000);

  const longest = options.budgetMs * MAX_BUDGETS;
  if (warmup[0] > longest) return warmup;

  // Very short runs are timed in batches. Runs that need setup cannot be.
  const estimate = median(warmup.slice(-10));
  const repeat = task.prepare
    ? 1
    : Math.max(1, Math.ceil(MIN_SAMPLE_MS / estimate));

  globalThis.gc?.();
  const samples: number[] = [];
  const start = performance.now();
  const elapsed = () => performance.now() - start;
  do {
    samples.push(await timeOnce(task, repeat));
  } while (
    samples.length < options.minSamples
      ? elapsed() < longest
      : elapsed() < options.budgetMs && samples.length < MAX_SAMPLES
  );
  return samples;
}

async function calibrate(): Promise<number> {
  const run = () => {
    const values = new Map<string, number>();
    let x = 1;
    for (let i = 0; i < 20000; i++) {
      x = Math.imul(x, 48271) >>> 1;
      values.set(`${x % 5000}`, Math.sqrt(x));
    }
    return values.size;
  };
  return median(
    await sample(
      { run },
      { sizes: [], stages: [], budgetMs: 100, minSamples: 10 }
    )
  );
}

async function heapUsed(): Promise<number> {
  await setImmediate();
  globalThis.gc?.();
  globalThis.gc?.();
  return process.memoryUsage().heapUsed + process.memoryUsage().arrayBuffers;
}

/** The same call sequence as src/background/index.ts, one stage at a time. */
async function stageTasks(worker: Worker, scenario: Scenario) {
  const {
    embeddings,
    similarity,
    clustering,
    groupManager,
    keywords,
    storage,
  } = worker.modules;
  const tabs = scenario.tabs.map((tab, i) => ({
    id: i + 1,
    ...tab,
    createdAt: 0,
    createdAtKnown: false,
    keywords: keywords.extractKeywords(tab.title, 5),
    pinned: false,
    incognito: false,
  }));
  const history = worker.modules.observer.getObserver().getActivationHistory();
  const titleEmbeddings = await embeddings.embedTabs(tabs);
  const similarityConfig = {
    ...embeddings.MINILM_SIMILARITY_CONFIG,
    titleEmbeddings,
  };
  const similarityMatrix = similarity.calculateSimilarityMatrix(
    tabs,
    history,
    similarityConfig
  );
  const config = {
    threshold: storage.DEFAULT_SETTINGS.threshold,
    similarityMatrix,
    // index.ts always passes both, and even an empty set costs time.
    groupedClusterIds: new Set(
      groupManager.getGroupMapping().map(({ clusterId }) => clusterId)
    ),
    cannotLink: new Set<string>(),
  };
  const clusters = clustering.clusterTabs(tabs, history, config);
  const tabMap = new Map(tabs.map((tab) => [tab.id, tab]));

  const mappings = groupManager.getGroupMapping();
  const groupByCluster = new Map(
    mappings.map(({ clusterId, groupId }) => [groupId, clusterId])
  );
  const openTabs = worker.browser.listTabs();
  const current = worker.browser.listGroups().map((group) => ({
    id: groupByCluster.get(group.id) ?? '',
    tabIds: openTabs
      .filter((tab) => tab.groupId === group.id)
      .map((tab) => tab.id!),
    name: group.title ?? '',
    color: group.color,
    createdAt: 0,
    updatedAt: 0,
  }));
  const planInput = {
    clusters: current,
    tabs: openTabs.map((tab) => ({
      id: tab.id!,
      windowId: tab.windowId,
      groupId: tab.groupId,
      pinned: false,
    })),
    groups: worker.browser.listGroups().map((group) => ({
      id: group.id,
      title: group.title ?? '',
      color: group.color,
      windowId: group.windowId,
    })),
    mappings,
    lastApplied: groupManager.getLastAppliedStyles(),
    manualAdditions: new Map<number, number>(),
    manualRemovals: new Set<number>(),
  };

  const tasks: Record<Stage, Task> = {
    keywords: {
      run: () => tabs.map((tab) => keywords.extractKeywords(tab.title, 5)),
    },
    'embed-cold': {
      prepare: () => embeddings.clearEmbeddingCache(),
      run: () => embeddings.embedTabs(tabs),
    },
    'embed-warm': { run: () => embeddings.embedTabs(tabs) },
    similarity: {
      run: () =>
        similarity.calculateSimilarityMatrix(tabs, history, similarityConfig),
    },
    cluster: { run: () => clustering.clusterTabs(tabs, history, config) },
    recluster: {
      run: () => clustering.updateClusters(clusters, tabs, history, config),
    },
    naming: {
      run: () =>
        clusters.map(({ tabIds }) =>
          clustering.generateClusterName(tabIds, tabMap, tabs)
        ),
    },
    plan: { run: () => groupManager.planGroupOperations(planInput) },
    'cycle-cold': {
      prepare: () => worker.open(scenario),
      run: () => worker.cycle(),
    },
    'cycle-warm': { run: () => worker.cycle() },
    wake: {
      prepare: () => worker.prepareWake(),
      run: (wake) => (wake as () => Promise<void>)(),
    },
  };
  return { tasks, clusters };
}

async function measureSize(
  worker: Worker,
  scenario: Scenario,
  options: SpeedOptions
): Promise<SizeResult> {
  await worker.open(scenario);
  const heapBefore = await heapUsed();
  await worker.cycle();
  const retainedBytes = (await heapUsed()) - heapBefore;

  const { storageBytes: bytesBefore, calls: callsBefore } = worker.browser;
  await worker.cycle();
  const storageBytes = worker.browser.storageBytes - bytesBefore;
  const chromeCalls = worker.browser.calls - callsBefore;

  const everyTab = scenario.tabs.map((_, i) => i);
  const partition = worker.partition(everyTab);
  const groups = worker.groupNames();
  const { tasks, clusters } = await stageTasks(worker, scenario);

  const separate = everyTab.map((i) =>
    clusters.findIndex((cluster) => cluster.tabIds.includes(i + 1))
  );

  sink = undefined;
  const matrixBefore = await heapUsed();
  sink = tasks.similarity.run();
  const matrixBytes = (await heapUsed()) - matrixBefore;

  const samples: SizeResult['samples'] = {};
  for (const stage of options.stages) {
    samples[stage] = await sample(tasks[stage], options);
    worker.assertNoErrors();
  }

  return {
    tabs: scenario.tabs.length,
    samples,
    memory: {
      matrixBytes,
      retainedBytes,
      storageBytes,
      chromeCalls,
      rssBytes: process.memoryUsage().rss,
    },
    stagesMatchCycle: score(partition, separate).ari === 1,
    scores: score(scenario.truth, partition),
    groups,
  };
}

export async function measureSpeed(
  worker: Worker,
  scenarios: Scenario[],
  options: SpeedOptions,
  embeddings: Embeddings
): Promise<SpeedResult> {
  const calibrationMs = await calibrate();
  let modelLoadMs: number | undefined;
  if (embeddings === 'minilm') {
    await worker.open(scenarios[0]);
    const start = performance.now();
    await worker.cycle();
    const first = performance.now() - start;
    await worker.open(scenarios[0]);
    const again = performance.now();
    await worker.cycle();
    modelLoadMs = first - (performance.now() - again);
  }
  const sizes: SpeedResult['sizes'] = {};
  for (const scenario of scenarios) {
    sizes[scenario.id] = await measureSize(worker, scenario, options);
  }
  return { calibrationMs, modelLoadMs, sizes };
}
