import test from 'node:test';
import assert from 'node:assert/strict';
import { startRuntime, json, post, put } from './helpers.mjs';
import { createUiHarness } from './ui-harness.mjs';

async function setBackupMode(h, mode) {
  for (const radio of h.qa('input[name="backupImportMode"]')) {
    radio.checked = radio.value === mode;
    radio.dispatchEvent(new h.win.Event('change', { bubbles: true }));
  }
}

test('encrypted backup export and merge/replace import work through the simulated UI', async () => {
  const app = await startRuntime();
  let h;
  try {
    const production = (await json(await post(app.base, '/api/categories', { name: '生产环境' }))).category;
    const backupServer = (await json(await post(app.base, '/api/servers', {
      name: '备份演示机',
      host: '198.51.100.20',
      port: 2222,
      username: 'backup-user',
      password: 'backup-secret-password',
    }))).server;
    await put(app.base, '/api/servers/' + backupServer.id + '/category', { categoryId: production.id });

    h = await createUiHarness({ app });
    await h.ready();
    h.byId('backupBtn').click();
    assert.equal(h.byId('backupDialog').open, true);

    h.byId('backupExportBtn').click();
    await h.wait(() => h.byId('backupExportMessage').hidden === false, 'empty export passphrase error');
    assert.match(h.byId('backupExportMessage').textContent, /主密码至少需要 8 个字符/);

    h.setValue('backupExportPassphrase', 'backup-pass-123');
    h.setValue('backupExportConfirm', 'backup-pass-999');
    h.byId('backupExportBtn').click();
    await h.wait(() => /两次输入的主密码不一致/.test(h.byId('backupExportMessage').textContent), 'mismatched export passphrase error');

    h.setValue('backupExportConfirm', 'backup-pass-123');
    h.byId('backupExportBtn').click();
    await h.wait(() => h.downloads.length === 1, 'backup download triggered');
    assert.match(h.byId('backupExportMessage').textContent, /已导出 1 台服务器的加密备份/);
    const download = h.downloads[0];
    assert.match(download.download, /^alextool-ssh-backup-\d{8}-\d{4}\.json$/);
    const blob = h.blobs.get(download.href);
    assert.ok(blob, 'backup blob captured');
    const backup = JSON.parse(await blob.text());
    const backupText = JSON.stringify(backup);
    assert.equal(backupText.includes('198.51.100.20'), false);
    assert.equal(backupText.includes('backup-user'), false);
    assert.equal(backupText.includes('backup-secret-password'), false);
    assert.equal(backupText.includes('backup-pass-123'), false);
    assert.equal(backup.format, 'minimax-ssh-vault');

    const localExtra = (await json(await post(app.base, '/api/servers', {
      name: '本机额外服务器',
      host: '203.0.113.77',
      port: 22,
      username: 'local-only',
      password: 'local-secret',
    }))).server;
    assert.equal((await json(await fetch(app.base + '/api/servers'))).servers.length, 2);

    const backupTextForImport = JSON.stringify(backup);
    h.setFiles(h.byId('backupImportFile'), [new h.win.File([backupTextForImport], 'backup.json', { type: 'application/json' })]);
    h.setValue('backupImportPassphrase', 'wrong-passphrase');
    h.byId('backupImportBtn').click();
    await h.wait(() => /无法解密备份/.test(h.byId('backupImportMessage').textContent), 'wrong import passphrase rejected');
    assert.equal((await json(await fetch(app.base + '/api/servers'))).servers.length, 2);

    h.setValue('backupImportPassphrase', 'backup-pass-123');
    await setBackupMode(h, 'merge');
    h.byId('backupImportBtn').click();
    await h.wait(() => /导入完成/.test(h.byId('backupImportMessage').textContent), 'merge import succeeds');
    let servers = (await json(await fetch(app.base + '/api/servers'))).servers;
    assert.equal(servers.length, 2, 'merge keeps the local-only server');
    assert.ok(servers.some((s) => s.id === localExtra.id));
    assert.ok(servers.some((s) => s.id === backupServer.id));
    await h.wait(() => h.q('.category-item[data-category-id="' + production.id + '"]'), 'sidebar refreshes after merge import');
    await h.sleep(350);
    h.byId('backupDialogClose').click();
    assert.equal(h.byId('backupDialog').open, false);
    assert.match(h.q('.category-item[data-category-id="' + production.id + '"]').textContent, /1 台服务器/);
    assert.match(h.q('.category-item[data-category-id="uncategorized"]').textContent, /1 台服务器/);

    h.byId('backupBtn').click();
    h.setFiles(h.byId('backupImportFile'), [new h.win.File([backupTextForImport], 'backup.json', { type: 'application/json' })]);
    h.setValue('backupImportPassphrase', 'backup-pass-123');
    await setBackupMode(h, 'replace');
    assert.equal(h.byId('backupReplaceConfirmRow').hidden, false);
    h.byId('backupImportBtn').click();
    await h.wait(() => /请先勾选/.test(h.byId('backupImportMessage').textContent), 'replace requires confirmation checkbox');
    assert.equal((await json(await fetch(app.base + '/api/servers'))).servers.length, 2);

    h.byId('backupReplaceConfirm').checked = true;
    h.byId('backupImportBtn').click();
    await h.wait(() => /导入完成/.test(h.byId('backupImportMessage').textContent), 'replace import succeeds');
    await h.wait(async () => (await json(await fetch(app.base + '/api/servers'))).servers.length === 1, 'replace removes local-only server');
    servers = (await json(await fetch(app.base + '/api/servers'))).servers;
    assert.equal(servers[0].id, backupServer.id);
    assert.equal(servers.some((s) => s.id === localExtra.id), false);
    await h.sleep(400);
    assert.match(h.q('.category-item[data-category-id="' + production.id + '"]').textContent, /1 台服务器/);
    assert.deepEqual(h.errors, []);
  } finally {
    if (h) { await h.dispose(); h.close(); }
    await app.close();
  }
});
