export interface Param {
  /** File and constant in src/background, as register.mjs expects it. */
  constant: string;
  values: number[];
}

/** Constants worth tuning, with short names and the values a default sweep tries. */
export const PARAMS: Record<string, Param> = {
  threshold: {
    constant: 'storage.DEFAULT_SETTINGS.threshold',
    values: [0.2, 0.25, 0.275, 0.3, 0.325, 0.35, 0.375, 0.4, 0.45, 0.5],
  },
  'title-weight': {
    constant: 'embeddings.MINILM_SIMILARITY_CONFIG.titleWeight',
    values: [0.5, 0.6, 0.7, 0.8, 0.9],
  },
  'site-weight': {
    constant: 'embeddings.MINILM_SIMILARITY_CONFIG.domainWeight',
    values: [0, 0.1, 0.2, 0.3, 0.4],
  },
  'switch-weight': {
    constant: 'embeddings.MINILM_SIMILARITY_CONFIG.switchWeight',
    values: [0, 0.05, 0.1, 0.2, 0.3],
  },
  'cosine-baseline': {
    constant: 'embeddings.MINILM_HOST_MU',
    values: [0, 0.04, 0.078, 0.12, 0.16, 0.2],
  },
  'project-weight': {
    constant: 'embeddings.MINILM_SIMILARITY_CONFIG.projectWeight',
    values: [0, 0.3, 0.4, 0.5, 0.6],
  },
  'project-hint': {
    constant: 'projects.HINT_SCORE',
    values: [0.4, 0.5, 0.6, 0.7],
  },
  'same-site': {
    constant: 'similarity.SAME_SITE_SCORE',
    values: [0.3, 0.45, 0.5, 0.7, 0.9],
  },
  'shared-path': {
    constant: 'similarity.SHARED_PATH_SCORE',
    values: [0, 0.15, 0.3, 0.5],
  },
  'same-domain': {
    constant: 'similarity.SAME_DOMAIN_SCORE',
    values: [0, 0.25, 0.5, 0.7],
  },
  'full-switch-count': {
    constant: 'similarity.FULL_SWITCH_COUNT',
    values: [2, 3, 5, 8],
  },
};

export type Overrides = Record<string, number>;

function parseNumber(text: string, context: string): number {
  const value = Number(text);
  if (text.trim() === '' || !Number.isFinite(value)) {
    throw new Error(`Not a number in "${context}".`);
  }
  return value;
}

function split(text: string): [name: string, value: string] {
  const at = text.indexOf('=');
  if (at < 1) throw new Error(`Expected name=value, got "${text}".`);
  return [text.slice(0, at), text.slice(at + 1)];
}

const constantFor = (name: string) => {
  const constant = PARAMS[name]?.constant ?? name;
  if (!constant.includes('.')) {
    throw new Error(
      `Unknown parameter "${name}". Use one of ${Object.keys(PARAMS).join(', ')}, or file.CONSTANT.`
    );
  }
  return constant;
};

/** Reads `--set name=value` flags. */
export function parseOverrides(flags: string[]): Overrides {
  return Object.fromEntries(
    flags.map((flag) => {
      const [name, value] = split(flag);
      return [constantFor(name), parseNumber(value, flag)];
    })
  );
}

/** Reads a sweep range: `name=0.2,0.3` or `name=0.2:0.5:0.05`. */
export function parseRange(flag: string): { name: string; values: number[] } {
  if (PARAMS[flag]) return { name: flag, values: PARAMS[flag].values };
  const [name, text] = split(flag);
  constantFor(name);
  if (!text.includes(':')) {
    return { name, values: text.split(',').map((v) => parseNumber(v, flag)) };
  }
  const [from, to, step] = text.split(':').map((v) => parseNumber(v, flag));
  if (!(step > 0) || to < from) {
    throw new Error(`Expected name=from:to:step, got "${flag}".`);
  }
  const count = Math.floor((to - from) / step + 1e-9) + 1;
  return {
    name,
    values: Array.from({ length: count }, (_, i) =>
      Number((from + i * step).toFixed(6))
    ),
  };
}

/** Every combination of the given ranges. */
export function grid(
  ranges: Array<{ name: string; values: number[] }>
): Array<Record<string, number>> {
  return ranges.reduce<Array<Record<string, number>>>(
    (combinations, { name, values }) =>
      combinations.flatMap((combination) =>
        values.map((value) => ({ ...combination, [name]: value }))
      ),
    [{}]
  );
}

export const toOverrides = (settings: Record<string, number>): Overrides =>
  Object.fromEntries(
    Object.entries(settings).map(([name, value]) => [constantFor(name), value])
  );
