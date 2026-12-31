import test from 'node:test';
import assert from 'node:assert/strict';
import { createLoopbackSsh } from './loopback-ssh.mjs';
import { startRuntime, json, post } from './helpers.mjs';
import { createUiHarness } from './ui-harness.mjs';

async function addAndConnect(h, ssh) {
  h.byId('addServerBtn').click();
  h.setValue('fieldName', 'UI 回环测试机');
  h.setValue('fieldHost', '127.0.0.1');
  h.setValue('fieldPort', String(ssh.port));
  h.setValue('fieldUsername', 'tester');
  h.setValue('fieldPassword', 'ssh-test-password');
  h.submit(h.byId('serverForm'), h.byId('serverSaveConnectBtn'));
}

async function xtermText(h) {
  return [...h.byId('terminal').querySelectorAll('.xterm-rows > div')].map((row) => row.textContent).join('\n');
}

async function uploadFile(h, name, content) {
  const file = new h.win.File([content], name, { type: 'text/plain' });
  h.setFiles(h.byId('fileInput'), [file]);
}

async function uploadFolderFile(h, path, content) {
  const file = new h.win.File([content], path.split('/').pop(), { type: 'text/plain' });
  Object.defineProperty(file, 'webkitRelativePath', { value: path });
  h.setFiles(h.byId('folderInput'), [file]);
}

test('connect, terminal I/O, metrics, uploads, overwrite prompts, disconnect, history and reconnect work through the simulated UI', async () => {
  const ssh = await createLoopbackSsh();
  const app = await startRuntime();
  let h;
  try {
    h = await createUiHarness({ app, ssh });
    await h.ready();

    await addAndConnect(h, ssh);
    await h.wait(() => h.byId('termStatusPill').textContent === '已连接', 'SSH connects through Save and connect', 10000);
    assert.equal(h.byId('workspaceView').hidden, false);
    assert.equal(h.byId('welcomeView').hidden, true);
    assert.equal(h.byId('connectOverlay').hidden, true);
    assert.equal(h.byId('termServerName').textContent, 'UI 回环测试机');
    const masked = 'tester@***.***.***.***:' + '@'.repeat(String(ssh.port).length);
    assert.equal(h.byId('termEndpoint').textContent, masked);

    h.byId('termEndpointToggle').click();
    assert.equal(h.byId('termEndpoint').textContent, 'tester@127.0.0.1:' + ssh.port);
    assert.equal(h.byId('termEndpointToggle').getAttribute('aria-pressed'), 'true');

    h.q('.category-item[data-category-id="uncategorized"] .category-hit').click();
    await h.wait(() => h.q('.server-item[data-server-id]'), 'server card appears in active category');
    assert.match(h.q('.server-item .server-endpoint').textContent, /\*\*\*\.\*\*\*\.\*\*\*\.\*\*\*/);
    assert.equal(h.q('.server-item .server-endpoint').textContent, masked);
    h.byId('termEndpointToggle').click();
    assert.equal(h.byId('termEndpoint').textContent, masked);
    assert.equal(h.q('.server-item .server-endpoint').textContent, masked);

    h.setValue('commandInput', 'hello 中文');
    h.submit(h.byId('commandForm'), h.byId('commandSendBtn'));
    await h.wait(async () => (await xtermText(h)).includes('echo:hello 中文'), 'terminal receives Chinese echo', 8000);
    assert.equal(h.byId('commandInput').value, '');

    const textarea = h.q('#terminal .xterm-helper-textarea');
    assert.ok(textarea);
    textarea.focus();
    textarea.dispatchEvent(new h.win.KeyboardEvent('keydown', { key: 'q', code: 'KeyQ', keyCode: 81, which: 81, bubbles: true, cancelable: true }));
    await h.wait(async () => (await xtermText(h)).includes('echo:q'), 'raw terminal keystroke reaches the PTY', 8000);

    await h.wait(() => {
      const metrics = h.q('.server-item.is-active .server-metrics');
      return metrics && /CPU/.test(metrics.textContent) && /内存/.test(metrics.textContent) && /50%/.test(metrics.textContent);
    }, 'CPU and memory metrics render on the active server card', 8000);
    assert.match(h.q('.server-item.is-active .server-metrics').textContent, /CPU/);
    assert.match(h.q('.server-item.is-active .server-metrics').textContent, /内存/);

    await h.unmount();
    assert.equal(h.root.isConnected, false);
    await h.remount();
    await h.wait(() => h.root.isConnected && h.byId('termStatusPill').textContent === '已连接', 'connection survives panel remount');
    await h.sleep(200);
    assert.match(await xtermText(h), /echo:hello 中文|welcome/);

    await uploadFile(h, 'ui-upload.txt', 'first upload');
    await h.wait(() => ssh.files.get('/home/tester/ui-upload.txt')?.toString() === 'first upload', 'file upload via file input', 8000);

    await uploadFolderFile(h, 'docs/sub/folder.txt', 'folder upload');
    await h.wait(() => ssh.files.get('/home/tester/docs/sub/folder.txt')?.toString() === 'folder upload', 'folder upload keeps relative directories', 8000);
    assert.ok(ssh.dirs.has('/home/tester/docs/sub'));

    assert.equal(h.byId('confirmDialog').open, false);
    await uploadFile(h, 'ui-upload.txt', 'second upload');
    await h.wait(() => h.byId('confirmDialog').open === true, 'overwrite confirmation appears', 8000);
    assert.match(h.byId('confirmTitle').textContent, /覆盖已存在的文件/);
    assert.equal(h.byId('confirmOverwriteSkipRow').hidden, false);
    assert.equal(ssh.files.get('/home/tester/ui-upload.txt').toString(), 'first upload');
    h.byId('confirmOkBtn').click();
    await h.wait(() => ssh.files.get('/home/tester/ui-upload.txt')?.toString() === 'second upload', 'confirmed overwrite writes new content', 8000);
    assert.equal(h.byId('confirmDialog').open, false);

    await uploadFile(h, 'ui-upload.txt', 'third upload');
    await h.wait(() => h.byId('confirmDialog').open === true, 'second overwrite confirmation appears', 8000);
    h.byId('confirmOverwriteSkip').checked = true;
    h.byId('confirmOkBtn').click();
    await h.wait(() => ssh.files.get('/home/tester/ui-upload.txt')?.toString() === 'third upload', 'overwrite with skip checkbox', 8000);

    await uploadFile(h, 'ui-upload.txt', 'fourth upload');
    await h.wait(() => ssh.files.get('/home/tester/ui-upload.txt')?.toString() === 'fourth upload', 'later overwrite skips the prompt', 8000);
    assert.equal(h.byId('confirmDialog').open, false, 'no prompt after choosing to stop asking');

    h.byId('disconnectBtn').click();
    await h.wait(() => h.byId('workspaceView').hidden === true, 'disconnect returns to welcome view', 8000);
    await h.wait(() => h.q('.history-item .history-hit'), 'history entry appears');
    assert.match(h.q('.history-list, #historyList').textContent, /UI 回环测试机/);
    const historyItem = h.q('.history-item');
    assert.equal(historyItem.querySelector('.history-sub').textContent, masked);
    historyItem.querySelector('.history-toggle').click();
    assert.equal(historyItem.querySelector('.history-sub').textContent, 'tester@127.0.0.1:' + ssh.port);
    historyItem.querySelector('.history-toggle').click();
    assert.equal(historyItem.querySelector('.history-sub').textContent, masked);
    const recentItem = h.q('#recentList .recent-item');
    assert.ok(recentItem, 'quick connect card is visible on the welcome view');
    assert.match(recentItem.querySelector('.recent-endpoint').textContent, /\*\*\*\.\*\*\*\.\*\*\*\.\*\*\*/);
    recentItem.querySelector('.recent-toggle').click();
    assert.equal(recentItem.querySelector('.recent-endpoint').textContent, 'tester@127.0.0.1:' + ssh.port);
    recentItem.querySelector('.recent-toggle').click();
    assert.match(recentItem.querySelector('.recent-endpoint').textContent, /\*\*\*\.\*\*\*\.\*\*\*\.\*\*\*/);
    const history = (await json(await fetch(app.base + '/api/history?limit=20'))).history;
    assert.ok(history.some((entry) => entry.serverName === 'UI 回环测试机'));

    h.q('.history-item .history-hit').click();
    await h.wait(() => h.byId('termStatusPill').textContent === '已连接', 'reconnect from history', 10000);
    assert.equal(h.byId('workspaceView').hidden, false);
    h.byId('disconnectBtn').click();
    await h.wait(() => h.byId('workspaceView').hidden === true, 'second disconnect completes', 8000);

    await h.wait(() => h.q('.history-item .history-hit'), 'history entries remain after reconnect');
    h.byId('clearHistoryBtn').click();
    await h.wait(() => h.byId('confirmDialog').open === true, 'clear history confirmation appears');
    assert.match(h.byId('confirmTitle').textContent, /清空连接记录/);
    h.byId('confirmOkBtn').click();
    await h.wait(() => h.byId('confirmDialog').open === false, 'clear history dialog closes');
    await h.wait(() => !h.q('.history-item'), 'history list is emptied');
    assert.equal((await json(await fetch(app.base + '/api/history'))).history.length, 0);
    assert.deepEqual(h.errors, []);
  } finally {
    if (h) { await h.dispose(); h.close(); }
    await app.close();
    await ssh.close();
  }
});

test('authentication failure is shown in the connect overlay and retry recovers through the simulated UI', async () => {
  const ssh = await createLoopbackSsh();
  const app = await startRuntime();
  let h;
  try {
    const seeded = (await json(await post(app.base, '/api/servers', {
      name: '密码错误测试机',
      host: '127.0.0.1',
      port: ssh.port,
      username: 'tester',
      password: 'definitely-wrong-password',
    }))).server;
    h = await createUiHarness({ app, ssh });
    await h.ready();
    h.q('.category-item[data-category-id="uncategorized"] .category-hit').click();
    await h.wait(() => h.q('.server-item[data-server-id]'), 'server card renders');
    h.q('.server-item .server-hit').click();
    await h.wait(() => h.byId('connectOverlay').hidden === false && h.byId('overlayTitle').textContent === '连接失败', 'authentication failure overlay', 10000);
    assert.match(h.byId('overlayMessage').textContent, /认证失败|用户名或密码/);
    assert.equal(h.byId('termStatusPill').textContent, '连接失败');
    assert.equal(h.byId('overlayRetryBtn').hidden, false);

    h.byId('overlayBackBtn').click();
    assert.equal(h.byId('workspaceView').hidden, true);
    assert.equal(h.byId('welcomeView').hidden, false);
    await h.wait(() => h.q('.server-item[data-server-id]'), 'server card remains available in the open category');
    h.q('.server-item button[aria-label^="编辑服务器"]').click();
    h.setValue('fieldPassword', 'ssh-test-password');
    h.submit(h.byId('serverForm'), h.byId('serverSaveConnectBtn'));
    await h.wait(() => h.byId('termStatusPill').textContent === '已连接', 'corrected password connects', 10000);
    assert.equal(h.byId('connectOverlay').hidden, true);
    const server = (await json(await fetch(app.base + '/api/servers'))).servers.find((s) => s.id === seeded.id);
    assert.equal(server.hasPassword, true);

    h.byId('disconnectBtn').click();
    await h.wait(() => h.byId('workspaceView').hidden === true, 'disconnect before editing details', 8000);
    await h.wait(() => h.q('.server-item button[aria-label^="编辑服务器"]'), 'server card available for editing');
    h.q('.server-item button[aria-label^="编辑服务器"]').click();
    assert.equal(h.byId('fieldPassword').value, '');
    h.setValue('fieldName', '密码保留测试机');
    h.submit(h.byId('serverForm'), h.byId('serverSaveOnlyBtn'));
    await h.wait(() => h.byId('serverDialog').open === false, 'password-blank edit saves');
    await h.wait(() => h.q('.server-item .server-name')?.textContent === '密码保留测试机', 'renamed card renders');
    h.q('.server-item .server-hit').click();
    await h.wait(() => h.byId('termStatusPill').textContent === '已连接', 'direct server-card click connects with the retained password', 10000);
    assert.equal(h.byId('termServerName').textContent, '密码保留测试机');
    assert.equal(h.byId('workspaceView').hidden, false);
    h.byId('disconnectBtn').click();
    await h.wait(() => h.byId('workspaceView').hidden === true, 'final disconnect completes', 8000);
    assert.equal(h.byId('welcomeView').hidden, false);
    h.byId('welcomeQuickBtn').click();
    await h.wait(() => h.byId('termStatusPill').textContent === '已连接', 'welcome quick-connect opens the latest server', 10000);
    assert.equal(h.byId('termServerName').textContent, '密码保留测试机');
    h.byId('disconnectBtn').click();
    await h.wait(() => h.byId('workspaceView').hidden === true, 'quick-connect disconnect completes', 8000);
    assert.deepEqual(h.errors, []);
  } finally {
    if (h) { await h.dispose(); h.close(); }
    await app.close();
    await ssh.close();
  }
});
