import path from 'node:path';

export const REPO = path.resolve(import.meta.dirname, '..');
export const FIXTURES = path.join(import.meta.dirname, 'fixtures');
export const VECTORS = path.join(FIXTURES, 'minilm-vectors.json');
export const RESULTS = path.join(import.meta.dirname, 'results');
export const PUBLIC = path.join(REPO, 'public');
/** Ignored by git, and packages still resolve from the parent node_modules. */
export const REF_CACHE = path.join(REPO, 'node_modules/.cache/taber-bench');
