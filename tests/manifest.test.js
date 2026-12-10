import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
const exists = (p) => existsSync(join(root, p));

function walk(dir, out = []) {
  for (const name of readdirSync(join(root, dir))) {
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
}

test('manifest is Manifest V3 and needs a Chrome with the side panel', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.ok(Number(manifest.minimum_chrome_version) >= 114);
});

test('every file the manifest points to exists', () => {
  const files = [
    ...Object.values(manifest.icons),
    manifest.side_panel.default_path,
    manifest.options_page,
    manifest.background.service_worker,
    ...manifest.content_scripts.flatMap((c) => c.js),
  ];
  for (const f of files) assert.ok(exists(f), `missing: ${f}`);
});

test('permissions stay minimal (guards against accidental additions)', () => {
  assert.deepEqual([...manifest.permissions].sort(), ['clipboardWrite', 'sidePanel', 'storage']);
  assert.equal(manifest.host_permissions, undefined);
});

test('content scripts only run on https AI chat sites', () => {
  for (const pattern of manifest.content_scripts.flatMap((c) => c.matches)) {
    assert.match(pattern, /^https:\/\/[a-z0-9.-]+\/\*$/, pattern);
  }
});

test('local files linked from the HTML pages exist', () => {
  for (const page of ['sidepanel/index.html', 'settings/settings.html']) {
    const html = readFileSync(join(root, page), 'utf8');
    for (const [, ref] of html.matchAll(/(?:src|href)="([^"#?]+)"/g)) {
      if (/^(https?:|data:)/.test(ref)) continue;
      const target = resolve(root, dirname(page), ref);
      assert.ok(existsSync(target), `${page} links to missing ${ref}`);
    }
  }
});

test('every relative import in the extension code resolves', () => {
  const sources = ['background', 'core', 'shared', 'sidepanel', 'settings'].flatMap((d) => walk(d)).filter((f) => f.endsWith('.js'));
  for (const file of sources) {
    const code = readFileSync(join(root, file), 'utf8');
    for (const [, ref] of code.matchAll(/from\s+'(\.[^']+)'/g)) {
      assert.ok(existsSync(resolve(root, dirname(file), ref)), `${file} imports missing ${ref}`);
    }
  }
});

test('extension code never assigns to innerHTML', () => {
  const sources = ['background', 'content', 'core', 'shared', 'sidepanel', 'settings'].flatMap((d) => walk(d)).filter((f) => f.endsWith('.js'));
  for (const file of sources) {
    assert.ok(!/\.innerHTML\s*=/.test(readFileSync(join(root, file), 'utf8')), `${file} uses innerHTML`);
  }
});
