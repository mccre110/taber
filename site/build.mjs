#!/usr/bin/env node
/**
 * Copy the static landing site into site/dist for GitHub Pages.
 * Relative asset paths keep the site working at /<repo>/ on project Pages.
 */
import { cp, mkdir, rm, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const siteDir = dirname(fileURLToPath(import.meta.url));
const outDir = join(siteDir, 'dist');

const required = ['index.html', 'styles.css', 'assets/icon-128.png', 'assets/favicon.png'];

async function assertExists(relativePath) {
  await access(join(siteDir, relativePath));
}

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

for (const relativePath of required) {
  await assertExists(relativePath);
}

await cp(join(siteDir, 'index.html'), join(outDir, 'index.html'));
await cp(join(siteDir, 'styles.css'), join(outDir, 'styles.css'));
await cp(join(siteDir, 'assets'), join(outDir, 'assets'), { recursive: true });
await writeFile(join(outDir, '.nojekyll'), '');

console.log(`Built static site into ${outDir}`);
