import {
  SCORE_TOLERANCE,
  STABILITY_TOLERANCE,
  type QualityChange,
} from '../bench/compare';
import { table } from '../bench/report';
import {
  difference,
  MIN_REPORTS,
  MIN_WEEKS,
  type Correction,
  type Rate,
  type VersionEvidence,
} from './evidence';
import { MAX_SLOWDOWN, type Judged } from './evaluate';
import type { Outcome, PipelineResult } from './pipeline';
import type { SettingName, Settings, SettingsChange } from './settings';

const percent = (share: number) => `${Math.round(share * 100)}%`;
const three = (value: number) => value.toFixed(3);
const signed = (value: number, text: string) => (value > 0 ? `+${text}` : text);

const showRate = (rate: Rate | null) =>
  rate
    ? `${percent(rate.share)} (${percent(rate.low)} to ${percent(rate.high)})`
    : `under ${MIN_REPORTS} reports`;

const CORRECTION_NAMES: Record<Correction, string> = {
  movedOut: 'Moved a tab out',
  movedIn: 'Moved a tab in',
  ungrouped: 'Undid a whole group',
};
const CORRECTIONS = Object.keys(CORRECTION_NAMES) as Correction[];

export const VERDICTS: Record<Outcome, string> = {
  'too-few-reports': `NO CHANGE: fewer than ${MIN_REPORTS} usable reports`,
  'no-signal': 'NO CHANGE: the totals give no reason to test other settings',
  'not-better': 'NO CHANGE: no candidate passed on the tuning sets',
  'not-confirmed': 'NO CHANGE: the best candidate failed on the held-out sets',
  change: 'CANDIDATE PASSED: a person decides',
};

export const describeChange = (change: SettingsChange, current: Settings) =>
  Object.entries(change)
    .map(
      ([name, value]) => `${name} ${current[name as SettingName]} to ${value}`
    )
    .join(', ');

const PASS_RULE = [
  'On the tuning sets, compared with the current settings, a candidate must:',
  '',
  '1. put no more tabs in wrong groups. There is no tolerance.',
  `2. gain more than ${SCORE_TOLERANCE} in B-cubed F1.`,
  `3. not get worse on any score by more than ${SCORE_TOLERANCE}, or on stability by more than ${STABILITY_TOLERANCE}.`,
  '4. help more browsers than it hurts.',
  '',
  `The best candidate wins. If others are within ${SCORE_TOLERANCE} of it, the smallest step wins. The winner must then meet the same four rules once on the held-out sets, without a confirmed slowdown of more than ${MAX_SLOWDOWN * 100}%. If it fails, nothing else is tried.`,
];

function evidenceSection(evidence: VersionEvidence): string[] {
  return [
    `Tuning version ${evidence.tuning}: ${evidence.reports} reports over ${evidence.weeks} weeks. Each share has its 95% range.`,
    '',
    table(
      ['Tabs Taber grouped', ...CORRECTIONS.map((c) => CORRECTION_NAMES[c])],
      [
        { tabsGrouped: 'any', corrections: evidence.corrections },
        ...evidence.byTabsGrouped,
      ].map(({ tabsGrouped, corrections }) => [
        tabsGrouped,
        ...CORRECTIONS.map((c) => showRate(corrections[c])),
      ])
    ),
    '',
    table(
      ['Other signals', 'Share of reports'],
      [
        ['Ungrouped everything', showRate(evidence.ungroupedAll)],
        ['Renamed a group', showRate(evidence.renamed)],
        ['Pressed Group now', showRate(evidence.regrouped)],
        ['Uses a lower threshold', showRate(evidence.lowerThreshold)],
        ['Uses a higher threshold', showRate(evidence.higherThreshold)],
        ['Title model failed', showRate(evidence.fallback)],
        ['Titles took 5 s or more', showRate(evidence.slowTitles)],
        ['Grouping took 1 s or more', showRate(evidence.slowGrouping)],
      ]
    ),
    '',
    'The ranges assume that the same people report every week, so more weeks do not narrow them. More people do.',
  ];
}

function versionSection(
  before: VersionEvidence,
  after: VersionEvidence
): string[] {
  return [
    '',
    `## Version ${after.tuning} compared with version ${before.tuning}`,
    '',
    table(
      [
        'Correction',
        `Version ${before.tuning}`,
        `Version ${after.tuning}`,
        'Change in points',
        'Reading',
      ],
      CORRECTIONS.map((c) => {
        const [old, now] = [before.corrections[c], after.corrections[c]];
        if (!old || !now) {
          return [CORRECTION_NAMES[c], showRate(old), showRate(now), '-', '-'];
        }
        const { change, low, high } = difference(old, now);
        const points = (value: number) =>
          signed(Math.round(value * 100), String(Math.round(value * 100)));
        return [
          CORRECTION_NAMES[c],
          showRate(old),
          showRate(now),
          `${points(change)} (${points(low)} to ${points(high)})`,
          low > 0 ? 'more common' : high < 0 ? 'less common' : 'unclear',
        ];
      })
    ),
    '',
    'The versions ran at different times, so this is not a controlled experiment. If corrections became more common, consider a rollback.',
  ];
}

const qualityRow = (
  name: string,
  { base, head, changed }: QualityChange,
  verdict: string
) => {
  const [helped, hurt] = [
    changed.filter((browser) => browser.head > browser.base).length,
    changed.filter((browser) => browser.head < browser.base).length,
  ];
  const f1 = head.bCubedF1 - base.bCubedF1;
  return [
    name,
    `${three(head.bCubedF1)} (${signed(f1, three(f1))})`,
    `${base.wrong} to ${head.wrong}`,
    `${base.missed} to ${head.missed}`,
    `${helped} / ${hurt}`,
    verdict,
  ];
};

function judgedTable(all: Judged[], current: Settings): string {
  return table(
    [
      'Candidate',
      'B-cubed F1',
      'Wrong tabs',
      'Missed tabs',
      'Helped / hurt',
      'Verdict',
    ],
    all.map(({ change, quality, problems }) =>
      qualityRow(
        describeChange(change, current),
        quality,
        problems.length === 0 ? 'passes' : problems.join('; ')
      )
    )
  );
}

export function pipelineReport(
  result: PipelineResult,
  about: { code: string; embeddings: string; pretend?: string }
): string {
  const { current, evidence, previous, evaluation, proposal } = result;
  return [
    ...(result.synthetic
      ? [
          '> **SYNTHETIC DATA.** These totals are made up to test the pipeline. Nothing here is a reason to change Taber.',
          '',
        ]
      : []),
    `# ${result.synthetic ? 'Synthetic test. ' : ''}${VERDICTS[result.outcome]}`,
    '',
    `- Code: ${about.code}`,
    `- Current settings: tuning version ${current.version}, ${Object.entries(
      current.settings
    )
      .map(([name, value]) => `${name} ${value}`)
      .join(', ')}`,
    ...(about.pretend ? [`- Pretended for this test: ${about.pretend}`] : []),
    `- Title vectors: ${about.embeddings}`,
    `- Totals exported on ${result.exportedAt}`,
    '',
    '## Weeks',
    '',
    `${result.weeksUsed.length} used, ${result.weeksDropped.length} left out.${result.weeksUsed.length < MIN_WEEKS ? ` At least ${MIN_WEEKS} are needed.` : ''}`,
    ...(result.weeksDropped.length > 0
      ? [
          '',
          ...result.weeksDropped.map(
            ({ weekStart, reason }) => `- ${weekStart}: ${reason}`
          ),
        ]
      : []),
    '',
    '## Evidence',
    '',
    ...(evidence
      ? evidenceSection(evidence)
      : [
          `Fewer than ${MIN_REPORTS} usable reports about tuning version ${current.version}, so no numbers are shown.`,
        ]),
    '',
    `**Reading:** ${result.diagnosis.summary}`,
    ...result.findings.map((finding) => `\n**Also:** ${finding}`),
    ...(previous && evidence ? versionSection(previous, evidence) : []),
    ...(evaluation
      ? [
          '',
          '## Tuning sets',
          '',
          judgedTable(evaluation.tuned, current.settings),
        ]
      : []),
    ...(evaluation?.heldout
      ? [
          '',
          '## Held-out sets',
          '',
          'Scored once, for the best candidate only.',
          '',
          judgedTable([evaluation.heldout], current.settings),
        ]
      : []),
    ...(evaluation ? ['', '## Pass rule', '', ...PASS_RULE] : []),
    ...(proposal
      ? [
          '',
          '## Proposed settings',
          '',
          table(
            ['Setting', 'Now', 'Proposed'],
            [
              ...Object.entries(proposal.change).map(([name, value]) => [
                name,
                current.settings[name as SettingName],
                value,
              ]),
              ['TUNING_VERSION', current.version, proposal.version],
            ]
          ),
          '',
          result.synthetic
            ? 'This is what a real run would propose. Because the data is synthetic, no diff was written and none can be applied.'
            : 'The exact diff is in the `.patch` file next to this report. A person decides whether to open a pull request with it.',
        ]
      : []),
    '',
  ].join('\n');
}
