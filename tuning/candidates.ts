// Fixed rules from usage evidence to a short list of settings worth testing.
import { MIN_REPORTS, MIN_WEEKS, type VersionEvidence } from './evidence';
import {
  BOUNDS,
  round,
  WEIGHTS,
  type Settings,
  type SettingsChange,
} from './settings';

/** A correction is common when at least this share of reports surely has it. */
const COMMON = 0.1;
const THRESHOLD_STEP = 0.025;
const THRESHOLD_STEPS = 2;
const WEIGHT_STEP = 0.05;
/** Totals cannot tell which corrections came from these people. */
const MAX_FALLBACK = 0.25;
const MAX_OTHER_THRESHOLD = 0.5;

export interface Diagnosis {
  /** What the rules concluded, in one sentence. */
  summary: string;
  candidates: SettingsChange[];
}

function thresholdSteps(current: Settings, direction: 1 | -1) {
  const [lowest, highest] = BOUNDS.threshold;
  return Array.from({ length: THRESHOLD_STEPS }, (_, i) => ({
    threshold: round(current.threshold + direction * (i + 1) * THRESHOLD_STEP),
  })).filter(({ threshold }) => threshold >= lowest && threshold <= highest);
}

/**
 * Moves a step of weight from one signal to another. Raising one weight alone
 * would also raise every score, and so act like a lower threshold.
 */
function weightShifts(current: Settings): SettingsChange[] {
  return WEIGHTS.flatMap((from) =>
    WEIGHTS.filter((to) => to !== from).map((to) => ({
      [from]: round(current[from] - WEIGHT_STEP),
      [to]: round(current[to] + WEIGHT_STEP),
    }))
  ).filter((change: SettingsChange) =>
    WEIGHTS.every((name) => {
      const [lowest, highest] = BOUNDS[name];
      const value = change[name] ?? current[name];
      return value >= lowest && value <= highest;
    })
  );
}

export function diagnose(
  evidence: VersionEvidence | undefined,
  current: Settings
): Diagnosis {
  const none = (summary: string): Diagnosis => ({ summary, candidates: [] });
  const { movedOut, movedIn, ungrouped } = evidence?.corrections ?? {};
  if (!evidence || !movedOut || !movedIn || !ungrouped) {
    return none(
      `Fewer than ${MIN_REPORTS} usable reports about the current settings.`
    );
  }
  if (evidence.weeks < MIN_WEEKS) {
    return none(
      `Fewer than ${MIN_WEEKS} usable weeks, so a sudden jump in reports would go unnoticed.`
    );
  }
  if (evidence.fallback.share > MAX_FALLBACK) {
    return none(
      'Too many reports come from people whose title model failed. Their corrections say little about the settings. Look into the failures first.'
    );
  }
  const otherThreshold =
    evidence.lowerThreshold.share + evidence.higherThreshold.share;
  if (otherThreshold > MAX_OTHER_THRESHOLD) {
    return none(
      'Most reports come from people who chose their own threshold, so their corrections are not about the default. Look at which way they moved it.'
    );
  }

  const parts: string[] = [];
  const candidates: SettingsChange[] = [];
  // Ranges that do not overlap, because the two rates come from the same people.
  const loose = movedOut.low >= COMMON && movedOut.low > movedIn.high;
  const tight = movedIn.low >= COMMON && movedIn.low > movedOut.high;
  const mixed =
    !loose && !tight && movedOut.low >= COMMON && movedIn.low >= COMMON;
  const undone = ungrouped.low >= COMMON;
  if (loose) {
    parts.push(
      'People mostly move tabs out of groups, so groups may be too loose. Try a higher threshold.'
    );
    candidates.push(...thresholdSteps(current, 1));
  }
  if (tight) {
    parts.push(
      'People mostly move tabs into groups, so groups may be too tight. Try a lower threshold.'
    );
    candidates.push(...thresholdSteps(current, -1));
  }
  if (mixed) {
    parts.push(
      'People move tabs both in and out, so tabs may be in the wrong groups.'
    );
  }
  if (undone) parts.push('People undo whole groups.');
  if (mixed || undone) {
    parts.push('Try other weights.');
    candidates.push(...weightShifts(current));
  }
  if (parts.length === 0) {
    return none(
      `No kind of correction is clearly present in ${COMMON * 100}% of reports or more.`
    );
  }
  if (candidates.length === 0) {
    parts.push('The current value is already at the limit people can choose.');
  }
  return { summary: parts.join(' '), candidates };
}

/** Things the totals show that no setting can fix. */
export function findings(evidence: VersionEvidence | undefined): string[] {
  if (!evidence) return [];
  const notes: Array<[common: boolean, text: string]> = [
    [
      evidence.slowTitles.low >= COMMON,
      'Reading titles often takes 5 seconds or more. Open a performance issue.',
    ],
    [
      evidence.slowGrouping.low >= COMMON,
      'Grouping often takes 1 second or more. Open a performance issue.',
    ],
    [
      evidence.ungroupedAll.low >= COMMON,
      'People often ungroup everything. Check whether Taber groups too eagerly.',
    ],
    [
      evidence.renamed.low >= COMMON,
      'People often rename groups. Check the naming rule.',
    ],
  ];
  return notes.filter(([common]) => common).map(([, text]) => text);
}
