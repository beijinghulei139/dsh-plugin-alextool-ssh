import test from 'node:test';
import assert from 'node:assert/strict';
import { startRuntime, json, post, put } from './helpers.mjs';

test('meta, empty lists, and default category are available under the route prefix', async () => {
  const app = await startRuntime();
  try {
    const meta = await json(await fetch(app.base + '/api/meta'));
    assert.equal(meta.app, 'ssh-terminal');
    assert.equal(meta.sqlite, true);
    assert.equal(meta.version, '1.0.0');

    assert.deepEqual(await json(await fetch(app.base + '/api/servers')), { servers: [] });
    assert.deepEqual(await json(await fetch(app.base + '/api/history')), { history: [] });
    const categories = await json(await fetch(app.base + '/api/categories'));
    assert.equal(categories.categories.length, 1);
    assert.equal(categories.categories[0].id, 'uncategorized');
  } finally {
    await app.close();
  }
});

test('requests outside the prefix are rejected', async () => {
  const app = await startRuntime();
  try {
    const response = await fetch(app.origin + '/api/meta');
    assert.equal(response.status, 404);
    const body = await json(response);
    assert.equal(body.error.code, 'NOT_FOUND');
  } finally {
    await app.close();
  }
});

test('servers and categories support create, update, move and delete without leaking passwords', async () => {
  const app = await startRuntime();
  try {
    const created = await post(app.base, '/api/servers', {
      name: '演示环境',
      host: '203.0.113.10',
      port: 2222,
      username: 'tester',
      password: 'super-secret-password',
    });
    assert.equal(created.status, 201);
    const server = (await json(created)).server;
    assert.equal(server.name, '演示环境');
    assert.equal(server.categoryId, 'uncategorized');
    assert.equal(server.hasPassword, true);
    assert.equal('password' in server, false);
    assert.equal(JSON.stringify(server).includes('super-secret-password'), false);

    const catRes = await post(app.base, '/api/categories', { name: '生产环境' });
    assert.equal(catRes.status, 201);
    const category = (await json(catRes)).category;

    const moved = await put(app.base, '/api/servers/' + server.id + '/category', { categoryId: category.id });
    assert.equal(moved.status, 200);
    assert.equal((await json(moved)).server.categoryId, category.id);

    const updated = await put(app.base, '/api/servers/' + server.id, {
      name: '演示环境 2',
      host: '203.0.113.10',
      port: 2222,
      username: 'tester',
    });
    assert.equal(updated.status, 200);
    const updatedServer = (await json(updated)).server;
    assert.equal(updatedServer.name, '演示环境 2');
    assert.equal(updatedServer.hasPassword, true);

    const history = await json(await fetch(app.base + '/api/history?limit=20'));
    assert.ok(Array.isArray(history.history));

    const bad = await post(app.base, '/api/servers', {
      host: 'bad host', port: 22, username: 'tester', password: 'x',
    });
    assert.equal(bad.status, 400);
    assert.equal((await json(bad)).error.code, 'VALIDATION_ERROR');

    const deleted = await fetch(app.base + '/api/servers/' + server.id, { method: 'DELETE' });
    assert.equal(deleted.status, 204);

    const settings = await json(await fetch(app.base + '/api/settings'));
    assert.equal(typeof settings.settings.theme, 'string');
    const themeRes = await put(app.base, '/api/settings', { theme: 'paper' });
    assert.equal(themeRes.status, 200);
    assert.equal((await json(themeRes)).settings.theme, 'paper');
  } finally {
    await app.close();
  }
});

test('encrypted backup export and merge/replace import round-trip', async () => {
  const app = await startRuntime();
  try {
    const created = await post(app.base, '/api/servers', {
      name: '备份演示',
      host: '198.51.100.20',
      port: 22,
      username: 'backup-user',
      password: '另一个密码',
    });
    const server = (await json(created)).server;
    assert.equal(created.status, 201);

    const exported = await post(app.base, '/api/backup/export', { passphrase: 'correct horse battery' });
    assert.equal(exported.status, 200);
    const payload = await json(exported);
    assert.equal(payload.serverCount, 1);
    const serialized = JSON.stringify(payload.backup);
    assert.equal(serialized.includes('203.0.113'), false);
    assert.equal(serialized.includes('198.51.100.20'), false);
    assert.equal(serialized.includes('backup-user'), false);
    assert.equal(serialized.includes('另一个密码'), false);
    assert.equal(serialized.includes('correct horse battery'), false);

    const wrong = await post(app.base, '/api/backup/import', {
      backup: payload.backup, passphrase: 'wrong passphrase', mode: 'merge',
    });
    assert.equal(wrong.status, 400);
    assert.equal((await json(wrong)).error.code, 'BACKUP_DECRYPT_FAILED');
    assert.equal((await json(await fetch(app.base + '/api/servers'))).servers.length, 1);

    const replace = await post(app.base, '/api/backup/import', {
      backup: payload.backup, passphrase: 'correct horse battery', mode: 'replace',
    });
    assert.equal(replace.status, 200);
    const result = (await json(replace)).result;
    assert.equal(result.mode, 'replace');
    assert.equal(result.total, 1);

    const after = await json(await fetch(app.base + '/api/servers'));
    assert.equal(after.servers.length, 1);
    assert.equal(after.servers[0].id, server.id);
    assert.equal(after.servers[0].hasPassword, true);
  } finally {
    await app.close();
  }
});

test('host plugin registers an authenticated prefix route and disposes it', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createServer } = await import('node:http');
  const dataDir = await mkdtemp(join(tmpdir(), 'alextool-ssh-host-test-'));
  process.env.ALEATOOL_SSH_DATA_DIR = dataDir;
  const plugin = await import('../index.js');
  let route;
  let cleanup;
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    webServer: {
      register(value) {
        route = value;
        return () => { route = null; };
      },
    },
    effect(fn) {
      cleanup = fn();
    },
  };
  plugin.apply(ctx);
  assert.equal(route.kind, 'prefix');
  assert.equal(route.path, '/alextool-ssh');
  assert.equal(route.auth, 'required');
  const server = createServer((req, res) => route.handler(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = server.address().port;
    const meta = await json(await fetch('http://127.0.0.1:' + port + '/alextool-ssh/api/meta'));
    assert.equal(meta.app, 'ssh-terminal');
  } finally {
    cleanup();
    await new Promise((resolve) => server.close(() => resolve()));
    await rm(dataDir, { recursive: true, force: true });
    delete process.env.ALEATOOL_SSH_DATA_DIR;
  }
});
