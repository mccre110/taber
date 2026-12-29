#!/usr/bin/env node
// Upload a stable Firefox xpi to Mozilla Add-ons and submit it for review.
// Usage:
//   node scripts/publish-firefox-addons.mjs --check
//   node scripts/publish-firefox-addons.mjs
//
// --check decides whether the Add-ons job should run. A missing
// FIREFOX_STORE_JWT or a tag that is not vX.Y.Z skips with a message and
// exit 0. A present secret that cannot yield an AMO JWT issuer and secret
// fails the check.
// The publish path signs short-lived AMO JWTs from FIREFOX_STORE_JWT and
// talks to the Add-ons API. It never prints the secret.

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const ADDON_SLUG = 'taber-tabs';
export const ADDON_GUID = 'taber@mccre110.github.io';
export const SECRET_NAME = 'FIREFOX_STORE_JWT';

const STABLE_TAG = /^v[0-9]+\.[0-9]+\.[0-9]+$/;
const AMO_HOST = 'https://addons.mozilla.org/api/v5';
const JWT_LIFETIME_SECONDS = 60;
const SOURCE_NOTES = `Taber Firefox source for Mozilla reviewers

This archive is the repository source for the uploaded xpi. The Firefox
package is bundled, so AMO needs this source to rebuild and compare.

Build from the archive root on Ubuntu with Node 24:

  npm ci
  npm run build:firefox

That writes dist/firefox. scripts/fetch-minilm.sh downloads the pinned
MiniLM files from Hugging Face unless public/models is already present.
Include package-lock.json. Node 24 matches the Release workflow.

Privacy policy: https://mccre110.github.io/taber/privacy.html
`;

export function isStableTag(tag) {
  return STABLE_TAG.test(String(tag ?? ''));
}

function looksLikeSignedJwt(value) {
  return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value);
}

export function parseFirefoxStoreJwt(raw) {
  const text = String(raw ?? '').trim();
  if (!text) {
    throw new Error(`${SECRET_NAME} is missing.`);
  }
  if (looksLikeSignedJwt(text)) {
    throw new Error(
      `${SECRET_NAME} looks like a signed JWT. AMO request tokens expire within five minutes, so the secret must hold the AMO JWT issuer and secret instead.`,
    );
  }

  if (text.startsWith('{')) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(
        `${SECRET_NAME} must be JSON with issuer and secret, or two lines: issuer then secret.`,
      );
    }
    const issuer = String(
      parsed?.issuer ?? parsed?.iss ?? parsed?.jwt_issuer ?? parsed?.key ?? '',
    ).trim();
    const secret = String(
      parsed?.secret ?? parsed?.jwt_secret ?? parsed?.api_secret ?? '',
    ).trim();
    if (!issuer || !secret) {
      throw new Error(
        `${SECRET_NAME} JSON must include both the AMO JWT issuer and secret.`,
      );
    }
    return { issuer, secret };
  }

  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 2) {
    return { issuer: lines[0], secret: lines[1] };
  }

  throw new Error(
    `${SECRET_NAME} must contain both the AMO JWT issuer and secret as JSON {"issuer":"...","secret":"..."} or as two lines.`,
  );
}

export function missingFirefoxSecret(env = process.env) {
  return String(env[SECRET_NAME] ?? '').trim() ? [] : [SECRET_NAME];
}

export function planFirefoxJob({ tag, env = process.env } = {}) {
  if (!isStableTag(tag)) {
    return {
      proceed: false,
      message: `Skipping Firefox Add-ons publish: tag '${tag || ''}' is not a stable vX.Y.Z tag.`,
    };
  }
  const missing = missingFirefoxSecret(env);
  if (missing.length > 0) {
    return {
      proceed: false,
      message: `Skipping Firefox Add-ons publish: missing repository secret ${SECRET_NAME}.`,
    };
  }
  parseFirefoxStoreJwt(env[SECRET_NAME]);
  return {
    proceed: true,
    message: `Firefox Add-ons publish is configured for ${tag}.`,
  };
}

function writeOutput(name, value) {
  const output = process.env.GITHUB_OUTPUT;
  if (!output) return;
  fs.appendFileSync(output, `${name}=${value}\n`);
}

function readZipManifest(zipPath) {
  const raw = execFileSync('unzip', ['-p', zipPath, 'manifest.json'], {
    encoding: 'utf8',
  });
  return JSON.parse(raw);
}

function redact(message, credentials) {
  let text = String(message ?? '');
  for (const value of [credentials?.issuer, credentials?.secret, credentials?.raw]) {
    if (value) text = text.split(value).join('[redacted]');
  }
  return text;
}

function base64urlJson(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

export function signAmoJwt({ issuer, secret, now = Date.now() } = {}) {
  const issuedAt = Math.floor(now / 1000);
  const header = base64urlJson({ alg: 'HS256', typ: 'JWT' });
  const payload = base64urlJson({
    iss: issuer,
    jti: crypto.randomUUID(),
    iat: issuedAt,
    exp: issuedAt + JWT_LIFETIME_SECONDS,
  });
  const signingInput = `${header}.${payload}`;
  const signature = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64url');
  return `${signingInput}.${signature}`;
}

async function amoRequest({
  credentials,
  method,
  url,
  body,
  headers = {},
}) {
  const token = signAmoJwt(credentials);
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `JWT ${token}`,
      Accept: 'application/json',
      ...headers,
    },
    body,
  });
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
    const detail =
      json?.detail ||
      json?.error ||
      (typeof json?.raw === 'string' ? json.raw : '') ||
      text ||
      response.statusText;
    throw new Error(
      redact(
        `Firefox Add-ons API ${method} ${url} failed (${response.status}): ${detail}`,
        credentials,
      ),
    );
  }
  return json ?? {};
}

function versionStatus(version) {
  return String(version?.file?.status ?? version?.status ?? '').trim();
}

export function decideFirefoxAction({ versions, addon, nextVersion }) {
  const guid = String(addon?.guid ?? '').trim();
  const slug = String(addon?.slug ?? '').trim();
  if (guid && guid !== ADDON_GUID) {
    return {
      action: 'stop',
      reason: `Firefox Add-ons slug ${ADDON_SLUG} has GUID ${guid}, expected ${ADDON_GUID}.`,
    };
  }
  if (slug && slug !== ADDON_SLUG) {
    return {
      action: 'stop',
      reason: `Firefox Add-ons GUID ${ADDON_GUID} has slug ${slug}, expected ${ADDON_SLUG}.`,
    };
  }

  const listed = (versions ?? []).filter(
    (version) => String(version?.channel ?? 'listed') === 'listed',
  );
  const existing = listed.find(
    (version) => String(version?.version ?? '') === nextVersion,
  );
  if (existing) {
    const status = versionStatus(existing) || 'unknown';
    if (status === 'public' || status === 'unreviewed') {
      return {
        action: 'skip',
        reason: `Firefox Add-ons already has version ${nextVersion} (${status}). Skipping.`,
      };
    }
    return {
      action: 'stop',
      reason: `Firefox Add-ons already has version ${nextVersion} in ${status}.`,
    };
  }

  const pending = listed.find((version) => versionStatus(version) === 'unreviewed');
  if (pending) {
    return {
      action: 'stop',
      reason: `Firefox Add-ons already has version ${pending.version} awaiting review. Wait for that review to finish.`,
    };
  }

  const published = String(addon?.current_version?.version ?? '').trim();
  if (published && published === nextVersion) {
    return {
      action: 'skip',
      reason: `Firefox Add-ons already publishes version ${nextVersion}. Skipping.`,
    };
  }

  return {
    action: 'publish',
    reason: published
      ? `Firefox Add-ons will upload ${nextVersion} over published ${published}.`
      : `Firefox Add-ons will upload ${nextVersion}.`,
  };
}

async function fetchAddon({ credentials, apiBase }) {
  return amoRequest({
    credentials,
    method: 'GET',
    url: `${apiBase}/addons/addon/${encodeURIComponent(ADDON_SLUG)}/`,
  });
}

async function fetchVersions({ credentials, apiBase }) {
  const versions = [];
  let url = `${apiBase}/addons/addon/${encodeURIComponent(
    ADDON_SLUG,
  )}/versions/?filter=all_without_unlisted&page_size=50`;
  while (url) {
    const page = await amoRequest({ credentials, method: 'GET', url });
    versions.push(...(page.results ?? []));
    url = page.next || '';
  }
  return versions;
}

async function waitForUpload({ credentials, apiBase, uuid }) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const upload = await amoRequest({
      credentials,
      method: 'GET',
      url: `${apiBase}/addons/upload/${encodeURIComponent(
        uuid,
      )}/?full_check=true&addon=${encodeURIComponent(ADDON_SLUG)}`,
    });
    if (upload.processed) {
      if (upload.valid) return upload;
      const messages = Array.isArray(upload.validation?.messages)
        ? upload.validation.messages
            .map((item) => item?.message || item?.description || JSON.stringify(item))
            .join('; ')
        : 'validation failed';
      throw new Error(`Firefox Add-ons rejected the upload: ${messages}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }
  throw new Error('Firefox Add-ons upload did not finish validation in time.');
}

export function createSourceZip({ cwd = process.cwd(), dest } = {}) {
  const zipPath =
    dest || path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'taber-amo-')), 'source.zip');
  execFileSync('git', ['archive', '--format=zip', `--output=${zipPath}`, 'HEAD'], {
    cwd,
  });
  const notesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taber-amo-notes-'));
  const notesPath = path.join(notesDir, 'AMO-SOURCE.txt');
  fs.writeFileSync(notesPath, SOURCE_NOTES);
  execFileSync('zip', ['-q', zipPath, 'AMO-SOURCE.txt'], { cwd: notesDir });
  return zipPath;
}

export async function publishFirefoxAddons({
  tag,
  env = process.env,
  xpiPath,
  sourcePath,
  apiBase = env.AMO_API_BASE || AMO_HOST,
} = {}) {
  const plan = planFirefoxJob({ tag, env });
  if (!plan.proceed) {
    return { skipped: true, message: plan.message };
  }

  const credentials = {
    ...parseFirefoxStoreJwt(env[SECRET_NAME]),
    raw: String(env[SECRET_NAME] ?? ''),
  };

  const versionFromTag = tag.replace(/^v/, '');
  const xpi =
    xpiPath || path.join('release-assets', `taber-firefox-${versionFromTag}.xpi`);
  if (!fs.existsSync(xpi)) {
    throw new Error(`Firefox package not found: ${xpi}`);
  }

  const manifest = readZipManifest(xpi);
  const manifestVersion = String(manifest?.version ?? '').trim();
  const manifestGuid = String(
    manifest?.browser_specific_settings?.gecko?.id ?? '',
  ).trim();
  if (manifestVersion !== versionFromTag) {
    throw new Error(
      `Package version ${manifestVersion} does not match stable tag ${tag}.`,
    );
  }
  if (manifestGuid !== ADDON_GUID) {
    throw new Error(
      `Package GUID ${manifestGuid || '(missing)'} does not match ${ADDON_GUID}.`,
    );
  }

  const addon = await fetchAddon({ credentials, apiBase });
  const versions = await fetchVersions({ credentials, apiBase });
  const decision = decideFirefoxAction({
    versions,
    addon,
    nextVersion: manifestVersion,
  });
  if (decision.action === 'skip') {
    return { skipped: true, message: decision.reason };
  }
  if (decision.action === 'stop') {
    throw new Error(decision.reason);
  }

  const form = new FormData();
  form.append('channel', 'listed');
  form.append(
    'upload',
    new Blob([fs.readFileSync(xpi)], { type: 'application/x-xpinstall' }),
    path.basename(xpi),
  );
  const uploaded = await amoRequest({
    credentials,
    method: 'POST',
    url: `${apiBase}/addons/upload/`,
    body: form,
  });
  const uuid = String(uploaded.uuid ?? '').trim();
  if (!uuid) {
    throw new Error('Firefox Add-ons upload did not return an upload id.');
  }
  const validated = await waitForUpload({ credentials, apiBase, uuid });
  if (validated.version && validated.version !== manifestVersion) {
    throw new Error(
      `Firefox Add-ons read version ${validated.version} from the upload, expected ${manifestVersion}.`,
    );
  }

  const sourceZip = sourcePath || createSourceZip();
  const versionForm = new FormData();
  versionForm.append('upload', uuid);
  versionForm.append(
    'source',
    new Blob([fs.readFileSync(sourceZip)], { type: 'application/zip' }),
    'taber-source.zip',
  );
  const created = await amoRequest({
    credentials,
    method: 'POST',
    url: `${apiBase}/addons/addon/${encodeURIComponent(ADDON_SLUG)}/versions/`,
    body: versionForm,
  });
  await amoRequest({
    credentials,
    method: 'PATCH',
    url: `${apiBase}/addons/addon/${encodeURIComponent(
      ADDON_SLUG,
    )}/versions/${encodeURIComponent(manifestVersion)}/`,
    body: JSON.stringify({
      approval_notes:
        'Bundled Firefox build. Rebuild from the attached source with npm ci && npm run build:firefox. See AMO-SOURCE.txt.',
    }),
    headers: { 'Content-Type': 'application/json' },
  });

  return {
    skipped: false,
    message: `Submitted Firefox Add-ons version ${manifestVersion} for review (${
      versionStatus(created) || created.channel || 'listed'
    }).`,
    version: created,
  };
}

async function main(argv = process.argv.slice(2)) {
  const checkOnly = argv.includes('--check');
  const tag = process.env.TAG || process.env.GITHUB_REF_NAME || '';
  const plan = planFirefoxJob({ tag, env: process.env });
  console.log(plan.message);
  writeOutput('proceed', plan.proceed ? 'true' : 'false');
  if (checkOnly || !plan.proceed) {
    return;
  }
  const result = await publishFirefoxAddons({ tag, env: process.env });
  console.log(result.message);
}

const invokedDirectly =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (invokedDirectly) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    let credentials = { raw: String(process.env[SECRET_NAME] ?? '').trim() };
    try {
      credentials = {
        ...parseFirefoxStoreJwt(process.env[SECRET_NAME]),
        raw: credentials.raw,
      };
    } catch {
      // Keep the raw secret only for redaction.
    }
    console.error(redact(message, credentials));
    process.exit(1);
  });
}
