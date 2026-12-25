import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { FakeChrome } from './chrome';
import type { Scenario } from './fixtures';
import type { Partition } from './metrics';
import { PUBLIC, REPO, VECTORS } from './paths';

/**
 * `recorded`: MiniLM vectors saved in fixtures/, looked up without running the
 * model. `minilm`: the real model, on the WASM runtime the extension ships.
 */
export type Embeddings = 'recorded' | 'minilm';

const ONNX_RUNTIME = path.join(REPO, 'node_modules/onnxruntime-web/dist');

type Embedder = (texts: string[]) => Promise<Float32Array[]>;

/** Vectors are stored as 8-bit integers that span the largest component. */
export function encodeVector(vector: Float32Array): string {
  const peak = Math.max(...vector.map(Math.abs));
  const bytes = Buffer.alloc(4 + vector.length);
  bytes.writeFloatLE(peak);
  vector.forEach((value, i) =>
    bytes.writeInt8(Math.round((value / peak) * 127), 4 + i)
  );
  return bytes.toString('base64');
}

function decodeVector(text: string): Float32Array {
  const bytes = Buffer.from(text, 'base64');
  const peak = bytes.readFloatLE();
  return Float32Array.from(
    { length: bytes.length - 4 },
    (_, i) => (bytes.readInt8(4 + i) / 127) * peak
  );
}

function recordedEmbedder(): Embedder {
  const vectors = new Map(
    Object.entries(
      JSON.parse(readFileSync(VECTORS, 'utf8')) as Record<string, string>
    ).map(([text, encoded]) => [text, decodeVector(encoded)])
  );
  return async (texts) =>
    texts.map((text) => {
      const vector = vectors.get(text);
      if (!vector) {
        throw new Error(
          `No recorded vector for "${text}". Run npm run bench:record, or use --embeddings minilm.`
        );
      }
      return vector.slice();
    });
}

/** Makes transformers.js take its browser path, and read the model from disk. */
function prepareForModel(): void {
  if (
    !existsSync(path.join(PUBLIC, 'models')) ||
    !existsSync(path.join(PUBLIC, 'ort'))
  ) {
    throw new Error('The model is missing. Run: bash scripts/fetch-minilm.sh');
  }
  Object.defineProperty(process, 'release', {
    value: { ...process.release, name: 'taber-bench' },
  });
  globalThis.fetch = async (input) => {
    const file = String(input instanceof Request ? input.url : input);
    if (!file.startsWith(PUBLIC)) {
      throw new Error(`The benchmark does not use the network: ${file}`);
    }
    // public/ has the runtime of the working tree. Other refs may need another.
    const source = existsSync(file)
      ? file
      : path.join(ONNX_RUNTIME, path.basename(file));
    return existsSync(source)
      ? new Response(await readFile(source), {
          // Streaming WebAssembly compilation insists on this type.
          headers: file.endsWith('.wasm')
            ? { 'content-type': 'application/wasm' }
            : {},
        })
      : new Response(null, { status: 404 });
  };
}

async function importProduction(root: string, instance = '') {
  const load = <T>(name: string): Promise<T> => {
    const file = path.join(root, 'src/background', `${name}.ts`);
    return import(`${pathToFileURL(file).href}${instance}`);
  };
  return {
    embeddings:
      await load<typeof import('../src/background/embeddings')>('embeddings'),
    similarity:
      await load<typeof import('../src/background/similarity')>('similarity'),
    clustering:
      await load<typeof import('../src/background/clustering')>('clustering'),
    groupManager:
      await load<typeof import('../src/background/groupManager')>(
        'groupManager'
      ),
    keywords:
      await load<typeof import('../src/background/utils/keywords')>(
        'utils/keywords'
      ),
    storage: await load<typeof import('../src/background/storage')>('storage'),
    observer:
      await load<typeof import('../src/background/observer')>('observer'),
    /** Runs the service worker's entry file, which starts Taber. */
    start: () => load('index'),
  };
}

export type Modules = Awaited<ReturnType<typeof importProduction>>;

/**
 * Collects timers instead of starting them. A worker may put off a cycle after
 * it wakes. That cycle has to count, but the delay does not, and it must not
 * run in the middle of a later measurement.
 */
function holdTimers() {
  const { setTimeout, clearTimeout } = globalThis;
  const held = new Map<unknown, () => void>();
  Object.assign(globalThis, {
    setTimeout: (
      run: (...args: unknown[]) => void,
      _ms: number,
      ...args: []
    ) => {
      const id = {};
      held.set(id, () => run(...args));
      return id;
    },
    clearTimeout: (id: unknown) => {
      if (!held.delete(id)) clearTimeout(id as NodeJS.Timeout);
    },
  });
  return {
    fire: () => {
      const due = [...held.values()];
      held.clear();
      for (const run of due) run();
    },
    release: () => Object.assign(globalThis, { setTimeout, clearTimeout }),
  };
}

/** The real background worker, running against a fake browser. */
export class Worker {
  private restarts = 0;

  private constructor(
    private readonly root: string,
    readonly modules: Modules,
    readonly browser: FakeChrome,
    private readonly embedder: Embedder | undefined,
    private readonly errors: string[]
  ) {}

  static async start(root: string, embeddings: Embeddings): Promise<Worker> {
    const browser = new FakeChrome((file) => path.join(PUBLIC, file));
    globalThis.chrome = browser.api;
    // Taber logs every cycle. Printing here would time the terminal.
    console.log = () => {};
    // Taber catches errors and carries on, for example without title vectors.
    // A benchmark must not pass that off as a normal result.
    const errors: string[] = [];
    console.error = (...args: unknown[]) =>
      errors.push(
        args
          .map((arg) => (arg instanceof Error ? arg.message : String(arg)))
          .join(' ')
      );

    if (embeddings === 'minilm') prepareForModel();
    const page = path.join(root, 'src/offscreen/main.ts');
    if (embeddings === 'minilm' && existsSync(page)) {
      // The page closes itself when idle. Here it stays, with its model loaded.
      Object.assign(globalThis, { window: { close() {} } });
      await browser.openModelPage(() => import(pathToFileURL(page).href));
    }
    const modules = await importProduction(root);
    const embedder = embeddings === 'recorded' ? recordedEmbedder() : undefined;
    if (embedder) modules.embeddings.setEmbedderForTests(embedder);
    await modules.start();
    const worker = new Worker(root, modules, browser, embedder, errors);
    await worker.send('getSettings');
    return worker;
  }

  async send(action: string): Promise<void> {
    await this.browser.sendMessage({ action });
    this.assertNoErrors();
  }

  assertNoErrors(): void {
    if (this.errors.length > 0) {
      throw new Error(`Taber reported: ${this.errors.join('\n')}`);
    }
  }

  /** Empties the browser and forgets all state, including title vectors. */
  async reset(): Promise<void> {
    this.browser.closeAll();
    await this.send('clear');
  }

  /** Opens a scenario's tabs. Tab `i` gets id `i + 1`. */
  async open(
    scenario: Scenario,
    options: { switches?: boolean; order?: number[] } = {}
  ): Promise<void> {
    await this.reset();
    const order = options.order ?? scenario.tabs.map((_, i) => i);
    for (const i of order) this.browser.open(i + 1, scenario.tabs[i]);
    if (options.switches ?? true) this.restoreSwitches(scenario);
  }

  restoreSwitches(scenario: Scenario): void {
    const updatedAt = Date.now();
    this.modules.observer.getObserver().importPersistState({
      switchCounts: Object.fromEntries(
        Object.entries(scenario.switches).map(([pair, count]) => {
          const [a, b] = pair.split('-').map(Number);
          return [`${a + 1}-${b + 1}`, { count, updatedAt }];
        })
      ),
      lastActivatedByWindow: {},
    });
  }

  /** One grouping cycle, as the timer runs it. */
  cycle(): Promise<void> {
    return this.send('runClustering');
  }

  /**
   * Prepares what Chrome does when the alarm wakes a stopped worker: fresh
   * modules, saved state, and the same tab strip. The returned function runs it
   * until every cycle it started is done.
   */
  async prepareWake(): Promise<() => Promise<void>> {
    const modules = await importProduction(
      this.root,
      `?wake=${++this.restarts}`
    );
    if (this.embedder) modules.embeddings.setEmbedderForTests(this.embedder);
    return async () => {
      const running = this.browser.replaceListeners();
      const timers = holdTimers();
      try {
        await modules.start();
        this.browser.fireAlarm('taber-clustering');
        await this.send('getSettings');
        await this.settle();
        timers.fire();
        await this.settle();
      } finally {
        timers.release();
        this.browser.replaceListeners(running);
      }
    };
  }

  /** Waits until the worker has stopped calling the browser. */
  private async settle(): Promise<void> {
    for (let quiet = 0, calls = -1; quiet < 5; quiet++) {
      if (this.browser.calls !== calls) quiet = 0;
      calls = this.browser.calls;
      // Hashing runs outside the event loop, so wait for one of those as well.
      await crypto.subtle.digest('SHA-256', new Uint8Array(1));
      await setImmediate();
    }
  }

  /** The groups in the tab strip. Ungrouped tabs get a name of their own. */
  partition(tabs: number[]): Partition {
    return tabs.map((i) => this.browser.groupOf(i + 1)?.id ?? `-${i}`);
  }

  groupNames(): Array<{ name: string; tabs: number[] }> {
    return this.browser.listGroups().map((group) => ({
      name: group.title ?? '',
      tabs: this.browser
        .listTabs()
        .filter((tab) => tab.groupId === group.id)
        .map((tab) => tab.id! - 1)
        .sort((a, b) => a - b),
    }));
  }
}
