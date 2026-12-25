// Every report is Markdown with padded tables, so the same text reads well in a
// terminal, a file, and a pull request.
import {
  averageScores,
  averageStability,
  HEADLINE,
  scaleResults,
  type Comparison,
  type StageChange,
} from './compare';
import type { Scores } from './metrics';
import { PARAMS } from './params';
import type { RunResult } from './run';
import { STAGES, type SizeResult, type Stage } from './speed';
import { mean, median, quantile, variance } from './stats';
import type { SweepResult } from './sweep';

export function table(
  headers: string[],
  rows: Array<Array<string | number>>
): string {
  const cells = [headers, ...rows.map((row) => row.map(String))];
  const widths = headers.map((_, column) =>
    Math.max(3, ...cells.map((row) => row[column].length))
  );
  const line = (row: string[]) =>
    `| ${row.map((cell, i) => (i === 0 ? cell.padEnd(widths[i]) : cell.padStart(widths[i]))).join(' | ')} |`;
  const rule = `| ${widths
    .map((width, i) =>
      i === 0 ? '-'.repeat(width) : `${'-'.repeat(width - 1)}:`
    )
    .join(' | ')} |`;
  return [line(cells[0]), rule, ...cells.slice(1).map(line)].join('\n');
}

export function ms(value: number): string {
  if (!Number.isFinite(value)) return '-';
  return value >= 100
    ? value.toFixed(0)
    : value >= 10
      ? value.toFixed(1)
      : value.toFixed(value >= 1 ? 2 : 3);
}

const kb = (bytes: number) => Math.round(bytes / 1024).toLocaleString('en-US');
const mb = (bytes: number) =>
  Math.round(bytes / 2 ** 20).toLocaleString('en-US');
const percent = (ratio: number) =>
  `${ratio >= 1 ? '+' : ''}${((ratio - 1) * 100).toFixed(0)}%`;
const three = (value: number) => value.toFixed(3);
const signed = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(3)}`;

const METRIC_NAMES: Record<string, string> = {
  bCubedF1: 'B-cubed F1',
  ari: 'ARI',
  nmi: 'NMI',
  pairF1: 'Pair F1',
  wrong: 'Wrong tabs',
  missed: 'Missed tabs',
  close: 'After closing tabs',
  open: 'After opening tabs',
  order: 'Other tab order',
  sameGroup: 'Same Chrome group',
  idleChanges: 'Idle changes',
};

const EMBEDDING_NAMES = {
  recorded:
    'recorded MiniLM vectors. The model did not run, so embed-cold and cycle-cold leave out inference',
  minilm: 'the real MiniLM model on the WASM runtime the extension ships',
};

function describeSource({ source }: RunResult): string {
  const changes = Object.entries(source.overrides).map(
    ([name, value]) => `${name}=${value}`
  );
  return [
    `${source.name} (${source.commit.slice(0, 7)}${source.modified ? ' with uncommitted changes' : ''})`,
    ...changes,
  ].join(', ');
}

function describeRun(run: RunResult): string[] {
  const { machine } = run;
  return [
    `- Embeddings: ${EMBEDDING_NAMES[run.options.embeddings]}`,
    `- Machine: ${machine.cpu}, ${machine.cores} cores, ${machine.memoryGb} GB, ${machine.platform}, Node ${machine.node}`,
    `- Rounds: ${run.rounds.length}, each in a new process`,
  ];
}

const sizesOf = (run: RunResult) => Object.keys(run.rounds[0]?.sizes ?? {});

const samplesOf = (run: RunResult, size: string, stage: Stage) =>
  run.rounds.flatMap((round) => round.sizes[size]?.samples[stage] ?? []);

function speedSummary(run: RunResult): string[] {
  const sizes = sizesOf(run);
  const stages = run.options.speed.stages;
  const parts: Stage[] = [
    'keywords',
    'embed-warm',
    'similarity',
    'recluster',
    'plan',
  ];
  const shares = parts.every((stage) => stages.includes(stage))
    ? [
        '',
        'Share of an unchanged cycle, from the stages timed on their own. The rest is storage, tab group calls, and measurement error, which can make it negative.',
        '',
        table(
          ['Stage', ...sizes.map((size) => `${size} tabs`)],
          [...parts, 'rest' as const].map((part) => [
            part,
            ...sizes.map((size) => {
              const time = (stage: Stage) =>
                median(samplesOf(run, size, stage));
              const cycle = time('cycle-warm');
              const used =
                part === 'rest'
                  ? cycle - parts.reduce((sum, stage) => sum + time(stage), 0)
                  : time(part);
              return `${((used / cycle) * 100).toFixed(0)}%`;
            }),
          ])
        ),
      ]
    : [];
  return [
    '## Speed',
    '',
    'Median milliseconds per run.',
    '',
    table(
      ['Stage', ...sizes.map((size) => `${size} tabs`)],
      stages.map((stage) => [
        stage,
        ...sizes.map((size) => ms(median(samplesOf(run, size, stage)))),
      ])
    ),
    '',
    ...stages.map((stage) => `- \`${stage}\`: ${STAGES[stage]}`),
    ...(run.rounds[0].modelLoadMs === undefined
      ? []
      : [
          '',
          `Loading the model took ${ms(median(run.rounds.map((round) => round.modelLoadMs!)))} ms (median of ${run.rounds.length} processes).`,
        ]),
    ...shares,
  ];
}

function speedDetail(run: RunResult): string[] {
  const rows = sizesOf(run).flatMap((size) =>
    run.options.speed.stages.map((stage) => {
      const samples = samplesOf(run, size, stage);
      const deviation = Math.sqrt(variance(samples));
      const rounds = run.rounds.map((round) =>
        median(round.sizes[size].samples[stage]!)
      );
      return [
        `${size} ${stage}`,
        samples.length,
        ms(median(samples)),
        // With fewer samples a 95th percentile is just the slowest one.
        samples.length >= 20 ? ms(quantile(samples, 0.95)) : '-',
        ms(Math.max(...samples)),
        ms(deviation),
        `${((deviation / mean(samples)) * 100).toFixed(0)}%`,
        `${(((Math.max(...rounds) - Math.min(...rounds)) / median(rounds)) * 100).toFixed(0)}%`,
      ];
    })
  );
  return [
    '## Speed in detail',
    '',
    'Milliseconds. p95 needs at least 20 samples. Round spread is the gap between the fastest and the slowest round.',
    '',
    table(
      [
        'Tabs and stage',
        'Samples',
        'Median',
        'p95',
        'Max',
        'SD',
        'CV',
        'Round spread',
      ],
      rows
    ),
  ];
}

const memoryOf = (
  run: RunResult,
  size: string,
  key: keyof SizeResult['memory']
) => median(run.rounds.map((round) => round.sizes[size].memory[key]));

function memorySection(run: RunResult): string[] {
  return [
    '## Memory and browser work',
    '',
    'Heap is measured after a forced garbage collection. Storage and calls are counted for one unchanged cycle. Process memory includes Node itself and only ever grows, so read it as an upper bound.',
    '',
    table(
      [
        'Tabs',
        'Matrix heap KB',
        'Heap kept KB',
        'Storage written KB',
        'Browser calls',
        'Process MB',
      ],
      sizesOf(run).map((size) => [
        size,
        kb(memoryOf(run, size, 'matrixBytes')),
        kb(memoryOf(run, size, 'retainedBytes')),
        kb(memoryOf(run, size, 'storageBytes')),
        memoryOf(run, size, 'chromeCalls'),
        mb(memoryOf(run, size, 'rssBytes')),
      ])
    ),
  ];
}

const scoreCells = (scores: Scores) => [
  three(scores.bCubedF1),
  three(scores.ari),
  three(scores.nmi),
  three(scores.pairPrecision),
  three(scores.pairRecall),
  three(scores.pairF1),
  Number(scores.wrong.toFixed(1)),
  Number(scores.missed.toFixed(1)),
];

function qualitySection(run: RunResult): string[] {
  const rows: Array<Array<string | number>> = [];
  const stabilityRows: Array<Array<string | number>> = [];
  for (const split of ['tune', 'heldout'] as const) {
    const results = run.quality[split];
    if (!results?.length) continue;
    rows.push([
      split,
      results.length,
      ...scoreCells(averageScores(results.map(({ scores }) => scores))),
    ]);
    for (const category of new Set(results.map((result) => result.category))) {
      const some = results.filter((result) => result.category === category);
      rows.push([
        `  ${split} / ${category}`,
        some.length,
        ...scoreCells(averageScores(some.map(({ scores }) => scores))),
      ]);
    }
    if (run.options.stability) {
      const stability = averageStability(results.map((r) => r.stability));
      stabilityRows.push([
        split,
        three(stability.close),
        three(stability.open),
        three(stability.order),
        three(stability.sameGroup),
        stability.idleChanges.toFixed(2),
      ]);
    }
  }
  for (const result of scaleResults(run)) {
    rows.push([`scale / ${result.id} tabs`, 1, ...scoreCells(result.scores)]);
  }
  return [
    '## Quality',
    '',
    'Scores run from 0 to 1, higher is better. Wrong tabs sit in a group that is mainly about something else. Missed tabs have a task but no group. `heldout` sets are for checking a tuned setting, not for tuning.',
    '',
    table(
      [
        'Set',
        'Browsers',
        'B-cubed F1',
        'ARI',
        'NMI',
        'Pair P',
        'Pair R',
        'Pair F1',
        'Wrong',
        'Missed',
      ],
      rows
    ),
    ...(stabilityRows.length === 0
      ? []
      : [
          '',
          '## Stability',
          '',
          'How far groups stay the same when a fifth of the tabs close or open, and when tabs come in another order. 1 means no change. Idle changes are tab strip changes made when nothing happened.',
          '',
          table(
            [
              'Set',
              'After closing',
              'After opening',
              'Other order',
              'Same Chrome group',
              'Idle changes',
            ],
            stabilityRows
          ),
        ]),
  ];
}

function warnings(run: RunResult): string[] {
  const different = sizesOf(run).filter(
    (size) => !run.rounds[0].sizes[size].stagesMatchCycle
  );
  return different.length === 0
    ? []
    : [
        '',
        `**Check the suite:** at ${different.join(', ')} tabs the separate stages gave other groups than the full cycle. The cycle in index.ts now does something that speed.ts does not.`,
      ];
}

export function runReport(run: RunResult): string {
  return [
    `# Taber benchmark: ${describeSource(run)}`,
    '',
    ...describeRun(run),
    ...warnings(run),
    '',
    ...speedSummary(run),
    '',
    ...memorySection(run),
    '',
    ...qualitySection(run),
    '',
    ...speedDetail(run),
    '',
  ].join('\n');
}

function changeRow(change: StageChange) {
  return [
    `${change.size} ${change.stage}`,
    ms(change.baseMs),
    ms(change.headMs),
    percent(change.ratio),
    `${percent(change.low)} to ${percent(change.high)}`,
  ];
}

export function compareReport(
  base: RunResult,
  head: RunResult,
  comparison: Comparison
): string {
  const { speed, quality, slower, faster } = comparison;
  const sizes = [...new Set(speed.map(({ size }) => size))];
  const stages = [...new Set(speed.map(({ stage }) => stage))];
  const limit = `${(comparison.minEffect * 100).toFixed(0)}%`;
  const changedGroups = quality.reduce((sum, q) => sum + q.changed.length, 0);
  const renamed = quality.reduce((sum, q) => sum + q.renamed, 0);

  return [
    `# ${comparison.verdict}`,
    '',
    `- Base: ${describeSource(base)}`,
    `- Head: ${describeSource(head)}`,
    ...describeRun(head),
    comparison.paired
      ? '- Method: base and head took turns, so slow spells of the machine hit both'
      : `- Method: saved baseline from ${base.createdAt}. The calibration task now takes ${percent(comparison.machineDrift)}, and that is added to the threshold`,
    ...warnings(head),
    '',
    '## Speed',
    '',
    ...(comparison.speedSkipped
      ? [
          `No verdict on timings, because ${comparison.speedSkipped}. The numbers below are for information.`,
        ]
      : [
          `A timing counts as changed when it moves more than ${limit} and the 95% range leaves out zero. \`?\` marks a move past ${limit} or a wide range that is not certain. More rounds can settle it.${comparison.confirmed ? ' Timings that looked changed were measured again, and their numbers come from the second time.' : ''}`,
        ]),
    '',
    table(
      ['Stage', ...sizes.map((size) => `${size} tabs`)],
      stages.map((stage) => [
        stage,
        ...sizes.map((size) => {
          const change = speed.find(
            (c) => c.size === size && c.stage === stage
          );
          if (!change) return '-';
          const mark =
            comparison.speedSkipped || change.verdict === 'same'
              ? ''
              : change.verdict === 'unclear'
                ? ' ?'
                : ` ${change.verdict}`;
          return `${ms(change.headMs)} (${percent(change.ratio)}${mark})`;
        }),
      ])
    ),
    ...(slower.length + faster.length === 0
      ? []
      : [
          '',
          table(
            ['Changed timing', 'Base ms', 'Head ms', 'Change', '95% range'],
            [...slower, ...faster].map(changeRow)
          ),
        ]),
    '',
    '## Memory and browser work',
    '',
    table(
      [
        'Tabs',
        'Matrix heap KB',
        'Heap kept KB',
        'Storage written KB',
        'Browser calls',
      ],
      sizes.map((size) => [
        size,
        ...(['matrixBytes', 'retainedBytes', 'storageBytes'] as const).map(
          (key) =>
            `${kb(memoryOf(base, size, key))} to ${kb(memoryOf(head, size, key))}`
        ),
        `${memoryOf(base, size, 'chromeCalls')} to ${memoryOf(head, size, 'chromeCalls')}`,
      ])
    ),
    '',
    '## Quality',
    '',
    changedGroups === 0
      ? 'Every fixture gave the same groups and scores.'
      : `${changedGroups} of ${quality.reduce((sum, q) => sum + q.scenarios, 0)} fixtures gave other groups or scores.`,
    ...(renamed === 0
      ? []
      : ['', `${renamed} groups kept their tabs but got another name.`]),
    '',
    table(
      [
        'Set',
        ...HEADLINE.map((metric) => METRIC_NAMES[metric]),
        'Wrong tabs',
        'Missed tabs',
        'Verdict',
      ],
      quality.map((change) => [
        change.split,
        ...HEADLINE.map(
          (metric) =>
            `${three(change.head[metric])} (${signed(change.head[metric] - change.base[metric])})`
        ),
        ...(['wrong', 'missed'] as const).map(
          (metric) =>
            `${Number(change.base[metric].toFixed(1))} to ${Number(change.head[metric].toFixed(1))}`
        ),
        change.worse.length > 0
          ? change.better.length > 0
            ? 'mixed'
            : 'worse'
          : change.better.length > 0
            ? 'better'
            : 'same',
      ])
    ),
    ...quality.flatMap((change) => {
      const list = (metrics: string[]) =>
        metrics.map((metric) => METRIC_NAMES[metric]).join(', ');
      return [
        ...(change.worse.length > 0
          ? ['', `Worse on ${change.split}: ${list(change.worse)}.`]
          : []),
        ...(change.better.length > 0
          ? ['', `Better on ${change.split}: ${list(change.better)}.`]
          : []),
      ];
    }),
    ...(changedGroups === 0
      ? []
      : [
          '',
          'Largest changes. Agreement is how alike the old and new groups are.',
          '',
          table(
            ['Fixture', 'Kind', 'B-cubed F1 before', 'After', 'Agreement'],
            quality
              .flatMap((change) => change.changed)
              .sort(
                (a, b) => Math.abs(b.head - b.base) - Math.abs(a.head - a.base)
              )
              .slice(0, 12)
              .map((change) => [
                change.id,
                change.category,
                three(change.base),
                three(change.head),
                three(change.agreement),
              ])
          ),
        ]),
    '',
  ].join('\n');
}

export function sweepReport(result: SweepResult): string {
  const names = [
    ...new Set(result.points.flatMap((point) => Object.keys(point.settings))),
  ];
  const row = (point: SweepResult['points'][number]) => [
    point.settings === result.points[0].settings
      ? 'current'
      : names
          .filter((name) => point.settings[name] !== undefined)
          .map((name) => `${name}=${point.settings[name]}`)
          .join(' '),
    three(point.tune.bCubedF1),
    three(point.tune.ari),
    three(point.tune.pairF1),
    Number(point.tune.wrong.toFixed(1)),
    Number(point.tune.missed.toFixed(1)),
    ms(point.cycleMs),
    point.frontier ? 'yes' : '',
  ];
  const headers = [
    'Setting',
    'B-cubed F1',
    'ARI',
    'Pair F1',
    'Wrong',
    'Missed',
    'Cycle ms',
    'Frontier',
  ];
  const ranked = [...result.points].sort(
    (a, b) => b.tune.bCubedF1 - a.tune.bCubedF1
  );
  const checked = result.points.filter((point) => point.heldout);
  return [
    '# Taber parameter sweep',
    '',
    `- Source: ${result.source}`,
    `- Embeddings: ${EMBEDDING_NAMES[result.embeddings]}`,
    `- Cycle time: an unchanged cycle at ${result.size} tabs, averaged over ${result.rounds} rounds. Expect about 10% of noise.`,
    '- Constants: ' +
      names
        .map((name) => `${name} is \`${PARAMS[name]?.constant ?? name}\``)
        .join(', '),
    '',
    '## Tuning sets',
    '',
    'Best score first. `Frontier` marks settings that no other setting beats on both score and time.',
    '',
    table(headers, ranked.map(row)),
    '',
    '## Check on held-out sets',
    '',
    'The current setting and the best few from tuning. A gain that shows up only on the tuning sets is overfitting.',
    '',
    table(
      [
        'Setting',
        'Tune F1',
        'Held-out F1',
        'Tune gain',
        'Held-out gain',
        'Held-out wrong',
        'Held-out missed',
      ],
      checked.map((point) => [
        row(point)[0],
        three(point.tune.bCubedF1),
        three(point.heldout!.bCubedF1),
        signed(point.tune.bCubedF1 - checked[0].tune.bCubedF1),
        signed(point.heldout!.bCubedF1 - checked[0].heldout!.bCubedF1),
        Number(point.heldout!.wrong.toFixed(1)),
        Number(point.heldout!.missed.toFixed(1)),
      ])
    ),
    '',
  ].join('\n');
}
