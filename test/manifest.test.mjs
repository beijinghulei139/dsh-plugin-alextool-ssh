import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => readFileSync(join(root, name), 'utf8');
const packageJson = JSON.parse(read('package.json'));

test('bundle manifest exposes the Host, Client, locale and icon resources it declares', () => {
  assert.equal(packageJson.name, 'dsh-plugin-alextool-ssh');
  assert.equal(packageJson.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(packageJson.dsh.client.platform, 'web');
  assert.equal(packageJson.dsh.client.immediately, true);
  assert.match(packageJson.engines.dsh, /^\^0\.4\.0-rc\.2$/);
  for (const key of ['.', './client', './locale/*.json', './icon', './package.json']) {
    assert.ok(packageJson.exports[key], 'missing export ' + key);
  }
  for (const file of ['index.js', 'server.mjs', 'client.js', 'cordis.patch.yml', 'icon.svg', 'locale/en.json', 'locale/zh.json', 'LICENSE', 'NOTICE.md', 'README.md']) {
    assert.ok(existsSync(join(root, file)), 'missing file ' + file);
  }
  const icon = read('icon.svg');
  assert.match(icon, /^<svg[^>]+viewBox="0 0 36 36"/);
  assert.ok(statSync(join(root, 'icon.svg')).size < 256 * 1024);
  assert.equal(/<script|<image|foreignObject|on[a-z]+=/i.test(icon), false);
  const patch = read('cordis.patch.yml');
  assert.match(patch, /id: alextool-ssh/);
  assert.match(patch, /name: 'dsh-plugin-alextool-ssh'/);
});

test('English and Chinese display metadata are present and plain text', () => {
  for (const language of ['en', 'zh']) {
    const locale = JSON.parse(read('locale/' + language + '.json'));
    assert.equal(locale.meta.title, 'Alextool SSH');
    assert.ok(locale.meta.description.length > 60, language + ' description is too short');
    assert.equal(/https?:\/\/|<[^>]+>/.test(locale.meta.description), false);
    assert.equal(locale.meta.detail, undefined);
  }
  assert.match(JSON.parse(read('locale/zh.json')).meta.description, /DeepSeek Harness/);
});

test('built Host and Client artifacts match the DSH module contracts', () => {
  const client = read('client.js');
  assert.match(client, /window\.__ModuleLoader__\.load\(/);
  assert.match(client, /id: "dsh-plugin-alextool-ssh"/);
  assert.match(client, /name: "main", key: PANEL_ID/);
  assert.match(client, /name: "sidebar\.panellist", id: PANEL_ID/);
  assert.ok(client.includes('/alextool-ssh/api/'));
  assert.equal(client.replaceAll('/alextool-ssh/api/', '').includes('/api/'), false);
  assert.ok(client.includes('window.__alextoolSshRoot'));
  assert.ok(client.includes('window.__sshTerminalApp={state:d,refresh:Pi,render:Ai,toast:H,destroy:'));
  assert.equal(client.includes('document.querySelector(".alextool-ssh-root")||document.documentElement'), false);
  const cssMatch = /const CSS = ("(?:[^"\\]|\\.)*")/.exec(client);
  assert.ok(cssMatch, 'CSS payload not found');
  const css = JSON.parse(cssMatch[1]);
  assert.ok(css.includes('.alextool-ssh-root .app-shell {\n  position: relative;\n  height: 100%;'));
  assert.ok(css.includes('width: min(310px, 88%);'));
  assert.ok(css.includes('color-scheme: dark;'));
  const server = read('server.mjs');
  assert.match(server, /function createRuntime\(context\)/);
  assert.match(server, /var ROUTE_PREFIX = "\/alextool-ssh"/);
  assert.match(server, /export \{ createRuntime, ROUTE_PREFIX, APP_VERSION \}/);
  assert.equal(/server\.listen\(/.test(server), false, 'the runtime must not own a listener');
  const host = read('index.js');
  assert.match(host, /kind: 'prefix'/);
  assert.match(host, /auth: 'required'/);
  assert.match(host, /ctx\.webServer\.register/);
});
