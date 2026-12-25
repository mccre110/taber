import { diagnose, findings, type Diagnosis } from './candidates';
import { evaluate, type Evaluation, type Suite } from './evaluate';
import {
  pool,
  selectWeeks,
  type DroppedWeek,
  type VersionEvidence,
} from './evidence';
import type { SettingsChange, Tuning } from './settings';
import type { UsageTotalsFile } from './totals';

/** How far a run got. Everything but `change` means the settings stay. */
export type Outcome =
  | 'too-few-reports'
  | 'no-signal'
  | 'not-better'
  | 'not-confirmed'
  | 'change';

export interface PipelineResult {
  outcome: Outcome;
  synthetic: boolean;
  exportedAt: string;
  current: Tuning;
  weeksUsed: string[];
  weeksDropped: DroppedWeek[];
  /** Evidence about the current settings, if there are enough reports. */
  evidence?: VersionEvidence;
  /** The version before it, to compare with. */
  previous?: VersionEvidence;
  diagnosis: Diagnosis;
  findings: string[];
  evaluation?: Evaluation;
  proposal?: { change: SettingsChange; version: number };
}

function outcomeOf(
  evidence: VersionEvidence | undefined,
  evaluation: Evaluation | undefined
): Outcome {
  if (!evidence) return 'too-few-reports';
  if (!evaluation) return 'no-signal';
  if (!evaluation.heldout) return 'not-better';
  return evaluation.winner ? 'change' : 'not-confirmed';
}

export async function runPipeline(
  file: UsageTotalsFile,
  current: Tuning,
  suite: Suite
): Promise<PipelineResult> {
  const newest = Math.max(
    ...file.weeks.flatMap((week) => week.versions.map(({ tuning }) => tuning))
  );
  if (newest > current.version) {
    throw new Error(
      `The totals mention tuning version ${newest}, but the code is at ${current.version}. Use the latest code. If a version was reverted, release the old settings under a new version.`
    );
  }

  const { used, dropped } = selectWeeks(file);
  const versions = pool(used);
  const evidence = versions.find(({ tuning }) => tuning === current.version);
  const diagnosis = diagnose(evidence, current.settings);
  const evaluation =
    diagnosis.candidates.length > 0
      ? await evaluate(diagnosis.candidates, current.settings, suite)
      : undefined;
  return {
    outcome: outcomeOf(evidence, evaluation),
    synthetic: file.source === 'synthetic',
    exportedAt: file.exportedAt,
    current,
    weeksUsed: used.map(({ weekStart }) => weekStart),
    weeksDropped: dropped,
    evidence,
    previous: versions.filter(({ tuning }) => tuning < current.version).at(-1),
    diagnosis,
    findings: findings(evidence),
    evaluation,
    proposal: evaluation?.winner && {
      change: evaluation.winner,
      version: current.version + 1,
    },
  };
}
