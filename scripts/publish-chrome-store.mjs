#!/usr/bin/env node
// Upload a stable Chrome zip to the Chrome Web Store and submit it for review.
// Usage:
//   node scripts/publish-chrome-store.mjs --check
//   node scripts/publish-chrome-store.mjs
//   node scripts/publish-chrome-store.mjs --status
//   node scripts/publish-chrome-store.mjs --require-config
//
// --check decides whether the store job should run. Missing repository
// variables or a tag that is not vX.Y.Z skip with a message and exit 0.
// --require-config fails if a repository variable is missing.
// --status signs in with CWS_ACCESS_TOKEN, calls only fetchStatus, and prints
// the published version and review state. It does not upload or publish.
// The publish path needs CWS_ACCESS_TOKEN and talks to the Chrome Web Store API.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const REQUIRED_VARS = [
  'CWS_PUBLISHER_ID',
  'CWS_EXTENSION_ID',
  'CWS_WIF_PROVIDER',
  'CWS_SERVICE_ACCOUNT',
];

const STABLE_TAG = /^v[0-9]+\.[0-9]+\.[0-9]+$/;
const STORE_HOST = 'https://chromewebstore.googleapis.com';
const BLOCKING_REVIEW_STATES = new Set([
  'PENDING_REVIEW',
  'STAGED',
  'PUBLISHED_TO_TESTERS',
]);

export function isStableTag(tag) {
  return STABLE_TAG.test(String(tag ?? ''));
}

export function missingStoreVars(env = process.env) {
  return REQUIRED_VARS.filter((name) => !String(env[name] ?? '').trim());
}

export function compareChromeVersions(left, right) {
  const parse = (value) => {
    const text = String(value ?? '').trim();
    if (!/^[0-9]+(\.[0-9]+){0,3}$/.test(text)) {
      throw new Error(`Not a Chrome version: ${value}`);
    }
    return text.split('.').map((part) => Number(part));
  };
  const a = parse(left);
  const b = parse(right);
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    const delta = (a[i] ?? 0) - (b[i] ?? 0);
    if (delta !== 0) return delta < 0 ? -1 : 1;
  }
  return 0;
}

function channelVersion(revision) {
  const channels = revision?.distributionChannels;
  if (!Array.isArray(channels) || channels.length === 0) return '';
  return String(channels[0]?.crxVersion ?? '').trim();
}

export function decideStoreAction(status, nextVersion) {
  const publishedVersion = channelVersion(status?.publishedItemRevisionStatus);
  const submitted = status?.submittedItemRevisionStatus;
  const submittedState = String(submitted?.state ?? '').trim();
  const submittedVersion = channelVersion(submitted);

  if (submittedState && BLOCKING_REVIEW_STATES.has(submittedState)) {
    if (submittedVersion && submittedVersion === nextVersion) {
      return {
        action: 'skip',
        reason: `Chrome Web Store already has version ${nextVersion} in ${submittedState}. Skipping.`,
      };
    }
    const pending = submittedVersion || 'another version';
    return {
      action: 'stop',
      reason: `Chrome Web Store already has ${pending} in ${submittedState}. Wait for that review to finish.`,
    };
  }

  if (publishedVersion && compareChromeVersions(nextVersion, publishedVersion) === 0) {
    return {
      action: 'skip',
      reason: `Chrome Web Store already publishes version ${nextVersion}. Skipping.`,
    };
  }

  if (publishedVersion && compareChromeVersions(nextVersion, publishedVersion) < 0) {
    return {
      action: 'stop',
      reason: `Chrome Web Store version ${nextVersion} is not higher than the published version ${publishedVersion}.`,
    };
  }

  return {
    action: 'publish',
    reason: publishedVersion
      ? `Chrome Web Store will upload ${nextVersion} over published ${publishedVersion}.`
      : `Chrome Web Store will upload ${nextVersion}.`,
  };
}

export function planStoreJob({ tag, env = process.env } = {}) {
  if (!isStableTag(tag)) {
    return {
      proceed: false,
      message: `Skipping Chrome Web Store publish: tag '${tag || ''}' is not a stable vX.Y.Z tag.`,
    };
  }
  const missing = missingStoreVars(env);
  if (missing.length > 0) {
    return {
      proceed: false,
      message: `Skipping Chrome Web Store publish: missing repository variable${
        missing.length === 1 ? '' : 's'
      } ${missing.join(', ')}.`,
    };
  }
  return {
    proceed: true,
    message: `Chrome Web Store publish is configured for ${tag}.`,
  };
}

export function requireStoreConfig(env = process.env) {
  const missing = missingStoreVars(env);
  if (missing.length > 0) {
    throw new Error(
      `Chrome Web Store sign-in failed: missing repository variable${
        missing.length === 1 ? '' : 's'
      } ${missing.join(', ')}.`,
    );
  }
}

export function summarizeStoreStatus(status) {
  const published = status?.publishedItemRevisionStatus;
  const submitted = status?.submittedItemRevisionStatus;
  const publishedVersion = channelVersion(published) || (published ? 'unknown' : 'none');
  const submittedState = String(submitted?.state ?? '').trim();
  const publishedState = String(published?.state ?? '').trim();
  const reviewState = submittedState || publishedState || 'none';
  return { publishedVersion, reviewState };
}

function writeOutput(name, value) {
  const output = process.env.GITHUB_OUTPUT;
  if (!output) return;
  fs.appendFileSync(output, `${name}=${value}\n`);
}

function readZipManifestVersion(zipPath) {
  const raw = execFileSync('unzip', ['-p', zipPath, 'manifest.json'], {
    encoding: 'utf8',
  });
  const manifest = JSON.parse(raw);
  const version = String(manifest?.version ?? '').trim();
  if (!version) {
    throw new Error(`No version in ${zipPath} manifest.json.`);
  }
  return version;
}

function storeItemPath(publisherId, extensionId) {
  return `publishers/${publisherId}/items/${extensionId}`;
}

async function storeRequest({ token, method, url, body, contentType }) {
  const headers = { Authorization: `Bearer ${token}` };
  if (contentType) headers['Content-Type'] = contentType;
  const response = await fetch(url, { method, headers, body });
  const text = await response.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text };
    }
  }
  if (!response.ok) {
    const detail = json?.error?.message || text || response.statusText;
    throw new Error(`Chrome Web Store API ${method} ${url} failed (${response.status}): ${detail}`);
  }
  return json ?? {};
}

async function fetchStatus({ token, publisherId, extensionId, apiBase }) {
  const url = `${apiBase}/v2/${storeItemPath(publisherId, extensionId)}:fetchStatus`;
  return storeRequest({ token, method: 'GET', url });
}

async function waitForUpload({ token, publisherId, extensionId, apiBase, uploadState }) {
  let state = uploadState;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (state === 'SUCCEEDED' || state === 'SUCCESS') return;
    if (state === 'FAILED' || state === 'FAILURE') {
      throw new Error('Chrome Web Store upload failed.');
    }
    if (state && state !== 'IN_PROGRESS' && state !== 'UPLOAD_IN_PROGRESS') {
      throw new Error(`Chrome Web Store upload ended in state ${state}.`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    const status = await fetchStatus({ token, publisherId, extensionId, apiBase });
    state = status.lastAsyncUploadState || status.uploadState || '';
  }
  throw new Error('Chrome Web Store upload did not finish in time.');
}

export async function publishChromeStore({
  tag,
  env = process.env,
  zipPath,
  apiBase = env.CWS_API_BASE || STORE_HOST,
  uploadBase = env.CWS_UPLOAD_BASE || STORE_HOST,
} = {}) {
  const plan = planStoreJob({ tag, env });
  if (!plan.proceed) {
    return { skipped: true, message: plan.message };
  }

  const token = String(env.CWS_ACCESS_TOKEN ?? '').trim();
  if (!token) {
    throw new Error('CWS_ACCESS_TOKEN is missing.');
  }

  const versionFromTag = tag.replace(/^v/, '');
  const zip =
    zipPath ||
    path.join('release-assets', `taber-chrome-${versionFromTag}.zip`);
  if (!fs.existsSync(zip)) {
    throw new Error(`Chrome package not found: ${zip}`);
  }

  const manifestVersion = readZipManifestVersion(zip);
  if (manifestVersion !== versionFromTag) {
    throw new Error(
      `Package version ${manifestVersion} does not match stable tag ${tag}.`,
    );
  }

  const publisherId = env.CWS_PUBLISHER_ID.trim();
  const extensionId = env.CWS_EXTENSION_ID.trim();
  const status = await fetchStatus({
    token,
    publisherId,
    extensionId,
    apiBase,
  });
  const decision = decideStoreAction(status, manifestVersion);
  if (decision.action === 'skip') {
    return { skipped: true, message: decision.reason };
  }
  if (decision.action === 'stop') {
    throw new Error(decision.reason);
  }

  const uploadUrl = `${uploadBase}/upload/v2/${storeItemPath(
    publisherId,
    extensionId,
  )}:upload`;
  const uploaded = await storeRequest({
    token,
    method: 'POST',
    url: uploadUrl,
    body: fs.readFileSync(zip),
    contentType: 'application/zip',
  });
  await waitForUpload({
    token,
    publisherId,
    extensionId,
    apiBase,
    uploadState: uploaded.uploadState,
  });

  if (uploaded.crxVersion && uploaded.crxVersion !== manifestVersion) {
    throw new Error(
      `Chrome Web Store read version ${uploaded.crxVersion} from the upload, expected ${manifestVersion}.`,
    );
  }

  const published = await storeRequest({
    token,
    method: 'POST',
    url: `${apiBase}/v2/${storeItemPath(publisherId, extensionId)}:publish`,
    body: JSON.stringify({
      publishType: 'DEFAULT_PUBLISH',
      skipReview: false,
    }),
    contentType: 'application/json',
  });

  return {
    skipped: false,
    message: `Submitted Chrome Web Store version ${manifestVersion} for review (${published.state || 'PENDING_REVIEW'}).`,
    publish: published,
  };
}

export async function fetchChromeStoreStatus({
  env = process.env,
  apiBase = env.CWS_API_BASE || STORE_HOST,
} = {}) {
  requireStoreConfig(env);

  const token = String(env.CWS_ACCESS_TOKEN ?? '').trim();
  if (!token) {
    throw new Error(
      'Chrome Web Store sign-in failed: CWS_ACCESS_TOKEN is missing.',
    );
  }

  let status;
  try {
    status = await fetchStatus({
      token,
      publisherId: env.CWS_PUBLISHER_ID.trim(),
      extensionId: env.CWS_EXTENSION_ID.trim(),
      apiBase,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Chrome Web Store status call failed: ${detail.split(token).join('[redacted]')}`,
    );
  }

  const summary = summarizeStoreStatus(status);
  return {
    ...summary,
    message: `Published version: ${summary.publishedVersion}\nReview state: ${summary.reviewState}`,
  };
}

async function main(argv = process.argv.slice(2)) {
  if (argv.includes('--status')) {
    const result = await fetchChromeStoreStatus({ env: process.env });
    console.log(result.message);
    return;
  }
  if (argv.includes('--require-config')) {
    requireStoreConfig(process.env);
    console.log('Chrome Web Store configuration is present.');
    return;
  }
  const checkOnly = argv.includes('--check');
  const tag = process.env.TAG || process.env.GITHUB_REF_NAME || '';
  const plan = planStoreJob({ tag, env: process.env });
  console.log(plan.message);
  writeOutput('proceed', plan.proceed ? 'true' : 'false');
  if (checkOnly || !plan.proceed) {
    return;
  }
  const result = await publishChromeStore({ tag, env: process.env });
  console.log(result.message);
}

const invokedDirectly =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (invokedDirectly) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    const token = String(process.env.CWS_ACCESS_TOKEN ?? '').trim();
    console.error(token ? message.split(token).join('[redacted]') : message);
    process.exit(1);
  });
}
