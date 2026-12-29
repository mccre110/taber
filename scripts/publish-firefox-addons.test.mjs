import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ADDON_GUID,
  ADDON_SLUG,
  decideFirefoxAction,
  parseFirefoxStoreJwt,
  planFirefoxJob,
  publishFirefoxAddons,
  signAmoJwt,
} from './publish-firefox-addons.mjs';

const releaseWorkflow = fileURLToPath(
  new URL('../.github/workflows/release.yml', import.meta.url),
);
const script = fileURLToPath(
  new URL('./publish-firefox-addons.mjs', import.meta.url),
);

const packed = JSON.stringify({
  issuer: 'user:123:45',
  secret: 'amo-test-secret',
});

function makeXpi(version, guid = ADDON_GUID) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'taber-amo-'));
  fs.writeFileSync(
    path.join(dir, 'manifest.json'),
    JSON.stringify({
      name: 'Taber',
      version,
      manifest_version: 3,
      browser_specific_settings: { gecko: { id: guid } },
    }),
  );
  const xpiPath = path.join(dir, `taber-firefox-${version}.xpi`);
  execFileSync('zip', ['-q', xpiPath, 'manifest.json'], { cwd: dir });
  return xpiPath;
}

function listen(handler) {
  const server = http.createServer(handler);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        server,
        base: `http://127.0.0.1:${port}`,
      });
    });
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function decodeJwt(token) {
  const [header, payload, signature] = token.split('.');
  return {
    header: JSON.parse(Buffer.from(header, 'base64url').toString()),
    payload: JSON.parse(Buffer.from(payload, 'base64url').toString()),
    signature,
    signingInput: `${header}.${payload}`,
  };
}

describe('parseFirefoxStoreJwt', () => {
  it('reads issuer and secret from JSON', () => {
    assert.deepEqual(parseFirefoxStoreJwt(packed), {
      issuer: 'user:123:45',
      secret: 'amo-test-secret',
    });
  });

  it('reads issuer and secret from two lines', () => {
    assert.deepEqual(parseFirefoxStoreJwt('user:123:45\namo-test-secret\n'), {
      issuer: 'user:123:45',
      secret: 'amo-test-secret',
    });
  });

  it('rejects a signed JWT and a single credential value', () => {
    assert.throws(
      () => parseFirefoxStoreJwt('aaa.bbb.ccc'),
      /expire within five minutes/,
    );
    assert.throws(
      () => parseFirefoxStoreJwt('amo-test-secret'),
      /both the AMO JWT issuer and secret/,
    );
  });
});

describe('signAmoJwt', () => {
  it('signs a short-lived HS256 token for the issuer', () => {
    const token = signAmoJwt({
      issuer: 'user:123:45',
      secret: 'amo-test-secret',
      now: 1_700_000_000_000,
    });
    const decoded = decodeJwt(token);
    assert.equal(decoded.header.alg, 'HS256');
    assert.equal(decoded.payload.iss, 'user:123:45');
    assert.equal(decoded.payload.exp - decoded.payload.iat, 60);
    const expected = crypto
      .createHmac('sha256', 'amo-test-secret')
      .update(decoded.signingInput)
      .digest('base64url');
    assert.equal(decoded.signature, expected);
  });
});

describe('planFirefoxJob', () => {
  it('skips a prerelease tag', () => {
    const plan = planFirefoxJob({
      tag: 'v1.0.4-beta.1',
      env: { FIREFOX_STORE_JWT: packed },
    });
    assert.equal(plan.proceed, false);
    assert.match(plan.message, /not a stable vX\.Y\.Z tag/);
  });

  it('skips when the repository secret is missing', () => {
    const plan = planFirefoxJob({ tag: 'v1.0.4', env: {} });
    assert.equal(plan.proceed, false);
    assert.match(plan.message, /missing repository secret FIREFOX_STORE_JWT/);
  });

  it('proceeds for a stable tag when the packed secret is set', () => {
    const plan = planFirefoxJob({
      tag: 'v1.0.4',
      env: { FIREFOX_STORE_JWT: packed },
    });
    assert.equal(plan.proceed, true);
  });
});

describe('decideFirefoxAction', () => {
  const addon = {
    slug: ADDON_SLUG,
    guid: ADDON_GUID,
    current_version: { version: '1.0.1' },
  };

  it('skips when the version is already public', () => {
    const decision = decideFirefoxAction({
      addon,
      versions: [{ version: '1.0.4', channel: 'listed', file: { status: 'public' } }],
      nextVersion: '1.0.4',
    });
    assert.equal(decision.action, 'skip');
  });

  it('stops when another listed version is awaiting review', () => {
    const decision = decideFirefoxAction({
      addon,
      versions: [
        { version: '1.0.3', channel: 'listed', file: { status: 'unreviewed' } },
      ],
      nextVersion: '1.0.4',
    });
    assert.equal(decision.action, 'stop');
    assert.match(decision.reason, /awaiting review/);
  });

  it('publishes when the listing is on an older public version', () => {
    const decision = decideFirefoxAction({
      addon,
      versions: [{ version: '1.0.1', channel: 'listed', file: { status: 'public' } }],
      nextVersion: '1.0.4',
    });
    assert.equal(decision.action, 'publish');
  });
});

describe('publishFirefoxAddons', () => {
  it('uploads the xpi and submits a listed version with source', async () => {
    const calls = [];
    const { server, base } = await listen(async (req, res) => {
      const body = await readBody(req);
      calls.push({
        method: req.method,
        url: req.url,
        auth: req.headers.authorization || '',
        body,
      });
      res.setHeader('Content-Type', 'application/json');
      if (req.url === `/addons/addon/${ADDON_SLUG}/`) {
        res.end(
          JSON.stringify({
            slug: ADDON_SLUG,
            guid: ADDON_GUID,
            current_version: { version: '1.0.1' },
          }),
        );
        return;
      }
      if (req.url.startsWith(`/addons/addon/${ADDON_SLUG}/versions/?`)) {
        res.end(
          JSON.stringify({
            results: [
              { version: '1.0.1', channel: 'listed', file: { status: 'public' } },
            ],
          }),
        );
        return;
      }
      if (req.method === 'POST' && req.url === '/addons/upload/') {
        res.end(JSON.stringify({ uuid: 'upload-1' }));
        return;
      }
      if (req.url.startsWith('/addons/upload/upload-1/')) {
        res.end(JSON.stringify({ processed: true, valid: true, version: '1.0.4' }));
        return;
      }
      if (req.method === 'POST' && req.url === `/addons/addon/${ADDON_SLUG}/versions/`) {
        res.end(JSON.stringify({ version: '1.0.4', channel: 'listed', file: { status: 'unreviewed' } }));
        return;
      }
      if (req.method === 'PATCH' && req.url === `/addons/addon/${ADDON_SLUG}/versions/1.0.4/`) {
        res.end(JSON.stringify({ version: '1.0.4' }));
        return;
      }
      res.statusCode = 404;
      res.end('{}');
    });

    const sourcePath = path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), 'taber-amo-src-')),
      'source.zip',
    );
    execFileSync('zip', ['-q', sourcePath, 'manifest.json'], {
      cwd: path.dirname(makeXpi('1.0.4')),
    });

    try {
      const result = await publishFirefoxAddons({
        tag: 'v1.0.4',
        xpiPath: makeXpi('1.0.4'),
        sourcePath,
        apiBase: base,
        env: { FIREFOX_STORE_JWT: packed },
      });
      assert.equal(result.skipped, false);
      assert.match(result.message, /1\.0\.4/);
      assert.equal(calls[0].auth.startsWith('JWT '), true);
      assert.equal(
        calls.some((call) => call.method === 'POST' && call.url === '/addons/upload/'),
        true,
      );
      const created = calls.find(
        (call) =>
          call.method === 'POST' &&
          call.url === `/addons/addon/${ADDON_SLUG}/versions/`,
      );
      assert.equal(Boolean(created), true);
      assert.match(created.body.toString(), /upload-1/);
      assert.match(created.body.toString(), /taber-source\.zip/);
      for (const call of calls) {
        assert.equal(call.auth.includes('amo-test-secret'), false);
      }
    } finally {
      server.close();
    }
  });

  it('does not upload when the mocked listing already has the version', async () => {
    const calls = [];
    const { server, base } = await listen(async (req, res) => {
      calls.push({ method: req.method, url: req.url });
      res.setHeader('Content-Type', 'application/json');
      if (req.url === `/addons/addon/${ADDON_SLUG}/`) {
        res.end(
          JSON.stringify({
            slug: ADDON_SLUG,
            guid: ADDON_GUID,
            current_version: { version: '1.0.4' },
          }),
        );
        return;
      }
      res.end(
        JSON.stringify({
          results: [
            { version: '1.0.4', channel: 'listed', file: { status: 'public' } },
          ],
        }),
      );
    });

    try {
      const result = await publishFirefoxAddons({
        tag: 'v1.0.4',
        xpiPath: makeXpi('1.0.4'),
        sourcePath: makeXpi('1.0.4'),
        apiBase: base,
        env: { FIREFOX_STORE_JWT: packed },
      });
      assert.equal(result.skipped, true);
      assert.match(result.message, /already has version 1\.0\.4/);
      assert.deepEqual(
        calls.filter((call) => call.method === 'POST'),
        [],
      );
    } finally {
      server.close();
    }
  });
});

describe('CLI skip path', () => {
  it('exits 0 and prints a skip message when the secret is missing', () => {
    const result = spawnSync(process.execPath, [script, '--check'], {
      encoding: 'utf8',
      env: { ...process.env, TAG: 'v1.0.4', FIREFOX_STORE_JWT: '' },
    });
    assert.equal(result.status, 0);
    assert.match(
      result.stdout,
      /Skipping Firefox Add-ons publish: missing repository secret FIREFOX_STORE_JWT/,
    );
  });

  it('does not print the packed secret', () => {
    const result = spawnSync(process.execPath, [script, '--check'], {
      encoding: 'utf8',
      env: { ...process.env, TAG: 'v1.0.4', FIREFOX_STORE_JWT: packed },
    });
    assert.equal(result.status, 0);
    assert.equal(result.stdout.includes('amo-test-secret'), false);
    assert.equal(result.stderr.includes('amo-test-secret'), false);
  });
});

describe('release workflow', () => {
  it('uploads the Firefox package with FIREFOX_STORE_JWT after publish', () => {
    const workflow = fs.readFileSync(releaseWorkflow, 'utf8');
    assert.match(workflow, /firefox-addons:/);
    assert.match(workflow, /secrets\.FIREFOX_STORE_JWT/);
    assert.match(workflow, /publish-firefox-addons\.mjs --check/);
    assert.match(workflow, /publish-firefox-addons\.mjs\n/);
    assert.match(workflow, /scripts\/publish-firefox-addons\.mjs/);
    assert.doesNotMatch(workflow, /AMO_JWT_ISSUER|AMO_JWT_SECRET|WEB_EXT_API_KEY/);
  });
});
