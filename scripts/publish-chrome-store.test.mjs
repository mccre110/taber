import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  compareChromeVersions,
  decideStoreAction,
  missingStoreVars,
  planStoreJob,
  publishChromeStore,
} from './publish-chrome-store.mjs';

const script = fileURLToPath(new URL('./publish-chrome-store.mjs', import.meta.url));

const configured = {
  CWS_PUBLISHER_ID: 'publisher-1',
  CWS_EXTENSION_ID: 'pcchmnanagcpncilcncnpphcpljiojii',
  CWS_WIF_PROVIDER:
    'projects/123/locations/global/workloadIdentityPools/github/providers/taber',
  CWS_SERVICE_ACCOUNT: 'cws@example.iam.gserviceaccount.com',
};

function status({ published, submittedState, submittedVersion } = {}) {
  const body = {};
  if (published) {
    body.publishedItemRevisionStatus = {
      state: 'PUBLISHED',
      distributionChannels: [{ deployPercentage: 100, crxVersion: published }],
    };
  }
  if (submittedState) {
    body.submittedItemRevisionStatus = {
      state: submittedState,
      distributionChannels: submittedVersion
        ? [{ deployPercentage: 100, crxVersion: submittedVersion }]
        : [],
    };
  }
  return body;
}

function makeZip(version) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'taber-cws-'));
  fs.writeFileSync(
    path.join(dir, 'manifest.json'),
    JSON.stringify({ name: 'Taber', version, manifest_version: 3 }),
  );
  const zipPath = path.join(dir, `taber-chrome-${version}.zip`);
  execFileSync('zip', ['-q', zipPath, 'manifest.json'], { cwd: dir });
  return zipPath;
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

describe('planStoreJob', () => {
  it('skips a prerelease tag', () => {
    const plan = planStoreJob({ tag: 'v1.0.2-beta.1', env: configured });
    assert.equal(plan.proceed, false);
    assert.match(plan.message, /not a stable vX\.Y\.Z tag/);
  });

  it('skips when repository variables are missing', () => {
    const plan = planStoreJob({
      tag: 'v1.0.2',
      env: { CWS_PUBLISHER_ID: 'publisher-1' },
    });
    assert.equal(plan.proceed, false);
    assert.match(plan.message, /missing repository variables/);
    assert.match(plan.message, /CWS_EXTENSION_ID/);
    assert.match(plan.message, /CWS_WIF_PROVIDER/);
    assert.match(plan.message, /CWS_SERVICE_ACCOUNT/);
  });

  it('proceeds for a stable tag when every variable is set', () => {
    const plan = planStoreJob({ tag: 'v1.0.2', env: configured });
    assert.equal(plan.proceed, true);
  });
});

describe('missingStoreVars', () => {
  it('treats blank values as missing', () => {
    assert.deepEqual(
      missingStoreVars({ ...configured, CWS_WIF_PROVIDER: '  ' }),
      ['CWS_WIF_PROVIDER'],
    );
  });
});

describe('compareChromeVersions', () => {
  it('orders dotted versions', () => {
    assert.equal(compareChromeVersions('1.0.2', '1.0.1'), 1);
    assert.equal(compareChromeVersions('1.0.1', '1.0.1'), 0);
    assert.equal(compareChromeVersions('1.0.0', '1.0.1'), -1);
    assert.equal(compareChromeVersions('1.0', '1.0.0'), 0);
  });
});

describe('decideStoreAction', () => {
  it('stops when the next version is not higher than the published one', () => {
    const decision = decideStoreAction(status({ published: '1.0.1' }), '1.0.1');
    assert.equal(decision.action, 'skip');
    const older = decideStoreAction(status({ published: '1.0.1' }), '1.0.0');
    assert.equal(older.action, 'stop');
    assert.match(older.reason, /not higher than the published version 1\.0\.1/);
  });

  it('stops when a review is already pending', () => {
    const decision = decideStoreAction(
      status({
        published: '1.0.1',
        submittedState: 'PENDING_REVIEW',
        submittedVersion: '1.0.2',
      }),
      '1.0.3',
    );
    assert.equal(decision.action, 'stop');
    assert.match(decision.reason, /PENDING_REVIEW/);
  });

  it('publishes when the version is higher and nothing is in review', () => {
    const decision = decideStoreAction(status({ published: '1.0.1' }), '1.0.2');
    assert.equal(decision.action, 'publish');
  });
});

describe('publishChromeStore', () => {
  it('uploads and submits with DEFAULT_PUBLISH after a mocked status check', async () => {
    const calls = [];
    const { server, base } = await listen(async (req, res) => {
      const body = await readBody(req);
      calls.push({ method: req.method, url: req.url, body: body.toString() });
      res.setHeader('Content-Type', 'application/json');
      if (req.url.endsWith(':fetchStatus')) {
        res.end(JSON.stringify(status({ published: '1.0.1' })));
        return;
      }
      if (req.url.endsWith(':upload')) {
        res.end(JSON.stringify({ uploadState: 'SUCCEEDED', crxVersion: '1.0.2' }));
        return;
      }
      if (req.url.endsWith(':publish')) {
        res.end(JSON.stringify({ state: 'PENDING_REVIEW' }));
        return;
      }
      res.statusCode = 404;
      res.end('{}');
    });

    try {
      const result = await publishChromeStore({
        tag: 'v1.0.2',
        zipPath: makeZip('1.0.2'),
        apiBase: base,
        uploadBase: base,
        env: { ...configured, CWS_ACCESS_TOKEN: 'test-token' },
      });
      assert.equal(result.skipped, false);
      assert.match(result.message, /1\.0\.2/);
      assert.equal(calls[0].url.endsWith(':fetchStatus'), true);
      assert.equal(calls[1].url.endsWith(':upload'), true);
      assert.equal(calls[2].url.endsWith(':publish'), true);
      assert.deepEqual(JSON.parse(calls[2].body), {
        publishType: 'DEFAULT_PUBLISH',
        skipReview: false,
      });
    } finally {
      server.close();
    }
  });

  it('does not upload when the mocked published version is already current', async () => {
    const calls = [];
    const { server, base } = await listen(async (req, res) => {
      calls.push(req.url);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(status({ published: '1.0.2' })));
    });

    try {
      const result = await publishChromeStore({
        tag: 'v1.0.2',
        zipPath: makeZip('1.0.2'),
        apiBase: base,
        uploadBase: base,
        env: { ...configured, CWS_ACCESS_TOKEN: 'test-token' },
      });
      assert.equal(result.skipped, true);
      assert.match(result.message, /already publishes version 1\.0\.2/);
      assert.deepEqual(
        calls.filter((url) => url.endsWith(':upload') || url.endsWith(':publish')),
        [],
      );
    } finally {
      server.close();
    }
  });

  it('does not upload when the mocked published version is higher', async () => {
    const calls = [];
    const { server, base } = await listen(async (req, res) => {
      calls.push(req.url);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(status({ published: '1.0.2' })));
    });

    try {
      await assert.rejects(
        () =>
          publishChromeStore({
            tag: 'v1.0.1',
            zipPath: makeZip('1.0.1'),
            apiBase: base,
            uploadBase: base,
            env: { ...configured, CWS_ACCESS_TOKEN: 'test-token' },
          }),
        /not higher than the published version 1\.0\.2/,
      );
      assert.deepEqual(
        calls.filter((url) => url.endsWith(':upload') || url.endsWith(':publish')),
        [],
      );
    } finally {
      server.close();
    }
  });
});

describe('CLI skip path', () => {
  it('exits 0 and prints a skip message when variables are missing', () => {
    const result = spawnSync(process.execPath, [script, '--check'], {
      encoding: 'utf8',
      env: { ...process.env, TAG: 'v1.0.2', CWS_PUBLISHER_ID: '', CWS_EXTENSION_ID: '', CWS_WIF_PROVIDER: '', CWS_SERVICE_ACCOUNT: '' },
    });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /Skipping Chrome Web Store publish: missing repository variables/);
  });
});
