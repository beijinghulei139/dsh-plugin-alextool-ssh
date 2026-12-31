import test from 'node:test';
import assert from 'node:assert/strict';
import { startRuntime, json, post, put } from './helpers.mjs';
import { createUiHarness, waitFor } from './ui-harness.mjs';

async function addServerThroughUi(h, { name, host, port, username, password, connect = false }) {
  h.byId('addServerBtn').click();
  assert.equal(h.byId('serverDialog').open, true);
  h.setValue('fieldName', name);
  h.setValue('fieldHost', host);
  h.setValue('fieldPort', String(port));
  h.setValue('fieldUsername', username);
  h.setValue('fieldPassword', password);
  const submitter = h.byId(connect ? 'serverSaveConnectBtn' : 'serverSaveOnlyBtn');
  h.submit(h.byId('serverForm'), submitter);
}

test('server CRUD, search, masking, validation and deletion work through the simulated UI', async () => {
  const app = await startRuntime();
  const h = await createUiHarness({ app });
  try {
    await h.ready();
    assert.equal(h.byId('serverEmpty').hidden, false);
    assert.equal(h.byId('serverCount').textContent, '0');

    h.byId('addServerBtn').click();
    assert.equal(h.byId('serverDialog').open, true);
    assert.equal(h.byId('serverDialogTitle').textContent, '添加服务器');

    h.submit(h.byId('serverForm'), h.byId('serverSaveOnlyBtn'));
    await h.wait(() => h.byId('fieldHostError').hidden === false, 'host validation error');
    assert.match(h.byId('fieldHostError').textContent, /请填写服务器 IP 地址或主机名/);
    assert.equal(h.byId('serverDialog').open, true);

    h.setValue('fieldPassword', 'ui-secret-password');
    h.byId('togglePasswordBtn').click();
    assert.equal(h.byId('fieldPassword').type, 'text');
    assert.equal(h.byId('togglePasswordBtn').getAttribute('aria-pressed'), 'true');
    h.byId('togglePasswordBtn').click();
    assert.equal(h.byId('fieldPassword').type, 'password');

    h.setValue('fieldName', 'UI 测试服务器');
    h.setValue('fieldHost', '203.0.113.10');
    h.setValue('fieldPort', '2222');
    h.setValue('fieldUsername', 'tester');
    h.submit(h.byId('serverForm'), h.byId('serverSaveOnlyBtn'));

    await h.wait(() => h.byId('serverDialog').open === false, 'add dialog closes');
    await h.wait(() => h.byId('serverCount').textContent === '1', 'server count updates');
    let servers = (await json(await fetch(app.base + '/api/servers'))).servers;
    assert.equal(servers.length, 1);
    assert.equal(servers[0].name, 'UI 测试服务器');
    assert.equal(servers[0].host, '203.0.113.10');
    assert.equal(servers[0].port, 2222);
    assert.equal(servers[0].hasPassword, true);
    assert.equal(JSON.stringify(servers).includes('ui-secret-password'), false);
    assert.equal(h.root.textContent.includes('ui-secret-password'), false);

    const categoryHit = h.q('.category-item[data-category-id="uncategorized"] .category-hit');
    assert.ok(categoryHit, 'default category card appears');
    categoryHit.click();
    await h.wait(() => h.q('.server-item[data-server-id]'), 'server card renders');
    let card = h.q('.server-item[data-server-id]');
    assert.match(card.querySelector('.server-name').textContent, /UI 测试服务器/);
    let endpoint = card.querySelector('.server-endpoint').textContent;
    assert.equal(endpoint, 'tester@***.***.***.***:@@@@');
    assert.equal(card.querySelector('.endpoint-toggle').getAttribute('aria-label'), '显示 IP 地址：UI 测试服务器');

    card.querySelector('.endpoint-toggle').click();
    assert.equal(card.querySelector('.server-endpoint').textContent, 'tester@203.0.113.10:2222');
    assert.equal(card.querySelector('.endpoint-toggle').getAttribute('aria-pressed'), 'true');
    assert.equal(card.querySelector('.server-hit').getAttribute('aria-label').includes('203.0.113.10'), true);
    card.querySelector('.endpoint-toggle').click();
    assert.equal(card.querySelector('.server-endpoint').textContent, 'tester@***.***.***.***:@@@@');

    card.querySelector('button[aria-label^="编辑服务器"]').click();
    assert.equal(h.byId('serverDialog').open, true);
    assert.equal(h.byId('serverDialogTitle').textContent, '编辑服务器');
    assert.equal(h.byId('fieldName').value, 'UI 测试服务器');
    assert.equal(h.byId('fieldPassword').value, '');
    assert.equal(h.byId('passwordOptionalHint').hidden, false);
    assert.equal(h.byId('fingerprintField').hidden, true);
    h.setValue('fieldName', 'UI 测试服务器（已编辑）');
    h.submit(h.byId('serverForm'), h.byId('serverSaveOnlyBtn'));
    await h.wait(() => h.byId('serverDialog').open === false, 'edit dialog closes');
    await h.wait(() => h.q('.server-item .server-name')?.textContent.includes('已编辑'), 'edited name renders');
    servers = (await json(await fetch(app.base + '/api/servers'))).servers;
    assert.equal(servers[0].name, 'UI 测试服务器（已编辑）');
    assert.equal(servers[0].hasPassword, true);

    h.setValue('serverSearch', '不存在的服务器');
    await h.wait(() => h.byId('searchEmpty').hidden === false, 'search empty state');
    assert.equal(h.q('.server-item[data-server-id]'), null);
    h.byId('clearSearchBtn').click();
    await h.wait(() => h.q('.server-item[data-server-id]'), 'server restored after clearing search');

    card = h.q('.server-item[data-server-id]');
    card.querySelector('button[aria-label^="删除服务器"]').click();
    assert.equal(h.byId('confirmDialog').open, true);
    assert.match(h.byId('confirmTitle').textContent, /删除服务器/);
    assert.match(h.byId('confirmMessage').textContent, /UI 测试服务器（已编辑）/);
    h.byId('confirmOkBtn').click();
    await h.wait(() => h.byId('confirmDialog').open === false, 'delete confirmation closes');
    await h.wait(() => h.byId('serverCount').textContent === '0', 'server removed from UI');
    servers = (await json(await fetch(app.base + '/api/servers'))).servers;
    assert.equal(servers.length, 0);
    assert.ok(h.q('.category-back-btn'), 'active category remains navigable after deleting its last server');
    await h.wait(() => h.byId('categoryEmpty').hidden === false, 'empty category message appears after deleting its last server');
    assert.match(h.byId('categoryEmpty').textContent, /这个分类还没有服务器/);
    h.q('.category-back-btn').click();
    await h.wait(() => h.byId('serverEmpty').hidden === false, 'global empty state after leaving category');
    assert.deepEqual(h.errors, []);
  } finally {
    await h.dispose();
    h.close();
    await app.close();
  }
});

test('category management, server moves, cross-category search and the sidebar drawer work through the simulated UI', async () => {
  const app = await startRuntime();
  let h;
  try {
    const production = (await json(await post(app.base, '/api/categories', { name: '生产环境' }))).category;
    const uncategorized = (await json(await fetch(app.base + '/api/categories'))).categories.find((c) => c.id === 'uncategorized');
    const s1 = (await json(await post(app.base, '/api/servers', {
      name: '归属待定', host: '203.0.113.21', port: 22, username: 'alice', password: 'pw-alice-1',
    }))).server;
    const s2 = (await json(await post(app.base, '/api/servers', {
      name: '生产 Web', host: '203.0.113.22', port: 2222, username: 'bob', password: 'pw-bob-2',
    }))).server;
    const s3 = (await json(await post(app.base, '/api/servers', {
      name: '生产 DB', host: '203.0.113.23', port: 22, username: 'carol', password: 'pw-carol-3',
    }))).server;
    await put(app.base, '/api/servers/' + s2.id + '/category', { categoryId: production.id });
    await put(app.base, '/api/servers/' + s3.id + '/category', { categoryId: production.id });

    h = await createUiHarness({ app });
    await h.ready();
    assert.match(h.q('.category-item[data-category-id="uncategorized"]').textContent, /未分类.*1 台服务器/);
    assert.match(h.q('.category-item[data-category-id="' + production.id + '"]').textContent, /生产环境.*2 台服务器/);
    assert.equal(h.q('.server-item[data-server-id]'), null, 'servers stay inside category cards until entered');

    h.byId('manageCategoriesBtn').click();
    assert.equal(h.byId('categoryDialog').open, true);
    h.byId('categoryAddBtn').click();
    await h.wait(() => h.byId('categoryMessage').hidden === false, 'empty category name is rejected');
    assert.match(h.byId('categoryMessage').textContent, /请输入分类名称/);

    h.setValue('categoryNewName', '测试环境');
    h.byId('categoryAddBtn').click();
    await h.wait(() => h.byId('categoryManageList').querySelectorAll('.category-manage-row').length === 3, 'category row added');
    let categories = (await json(await fetch(app.base + '/api/categories'))).categories;
    const testCategory = categories.find((c) => c.name === '测试环境');
    assert.ok(testCategory);

    const testRow = h.byId('categoryManageList').querySelector('.category-manage-row[data-category-id="' + testCategory.id + '"]');
    const renameInput = testRow.querySelector('.category-manage-input');
    h.setValue(renameInput, '预发布');
    testRow.querySelector('.category-save-btn').click();
    await h.wait(async () => (await json(await fetch(app.base + '/api/categories'))).categories.some((c) => c.name === '预发布'), 'category renamed in backend');
    await h.wait(() => [...h.byId('categoryManageList').querySelectorAll('.category-manage-input')].some((input) => input.value === '预发布'), 'rename renders in manager');
    categories = (await json(await fetch(app.base + '/api/categories'))).categories;
    assert.ok(categories.some((c) => c.name === '预发布'));
    assert.equal(categories.some((c) => c.name === '测试环境'), false);

    const prodRow = h.byId('categoryManageList').querySelector('.category-manage-row[data-category-id="' + production.id + '"]');
    assert.equal(prodRow.querySelector('.category-delete-btn'), null, 'non-empty category offers no delete button');
    const defaultRow = h.byId('categoryManageList').querySelector('.category-manage-row[data-category-id="uncategorized"]');
    assert.equal(defaultRow.querySelector('.category-delete-btn'), null, 'default category cannot be deleted');
    h.setValue(defaultRow.querySelector('.category-manage-input'), '默认分类');
    defaultRow.querySelector('.category-save-btn').click();
    await h.wait(async () => (await json(await fetch(app.base + '/api/categories'))).categories.some((c) => c.id === 'uncategorized' && c.name === '默认分类'), 'default category rename in backend');
    await h.wait(() => [...h.byId('categoryManageList').querySelectorAll('.category-manage-input')].some((input) => input.value === '默认分类'), 'default rename renders in manager');
    await h.wait(() => h.q('.category-item[data-category-id="uncategorized"]')?.textContent.includes('默认分类'), 'default rename renders in sidebar');
    assert.match(h.q('.category-item[data-category-id="uncategorized"]').textContent, /默认分类.*1 台服务器/);

    const emptyRow = h.byId('categoryManageList').querySelector('.category-manage-row[data-category-id="' + testCategory.id + '"]');
    const deleteBtn = emptyRow.querySelector('.category-delete-btn');
    assert.ok(deleteBtn);
    deleteBtn.click();
    assert.equal(deleteBtn.textContent, '确认删除');
    deleteBtn.click();
    await h.wait(() => h.byId('categoryManageList').querySelectorAll('.category-manage-row').length === 2, 'empty category deleted');
    categories = (await json(await fetch(app.base + '/api/categories'))).categories;
    assert.equal(categories.some((c) => c.id === testCategory.id), false);
    h.byId('categoryDialogDone').click();
    assert.equal(h.byId('categoryDialog').open, false);

    h.q('.category-item[data-category-id="uncategorized"] .category-hit').click();
    await h.wait(() => h.q('.server-item[data-server-id="' + s1.id + '"]'), 'server visible inside category');
    h.q('.server-item[data-server-id="' + s1.id + '"] button[aria-label^="移动服务器"]').click();
    assert.equal(h.byId('moveCategoryDialog').open, true);
    const target = h.byId('moveCategoryList').querySelector('input[name="moveCategoryTarget"][value="' + production.id + '"]');
    assert.ok(target);
    target.checked = true;
    h.submit(h.byId('moveCategoryForm'), h.byId('moveCategorySubmit'));
    await h.wait(() => h.byId('moveCategoryDialog').open === false, 'move dialog closes');
    await h.wait(async () => {
      const list = (await json(await fetch(app.base + '/api/servers'))).servers;
      return list.find((s) => s.id === s1.id).categoryId === production.id;
    }, 'server moved in backend');
    assert.equal((await json(await fetch(app.base + '/api/servers'))).servers.find((s) => s.id === s1.id).categoryId, production.id);

    h.q('.category-back-btn').click();
    await h.wait(() => h.q('.category-item[data-category-id="' + production.id + '"]'), 'category cards return');
    assert.match(h.q('.category-item[data-category-id="uncategorized"]').textContent, /0 台服务器/);
    assert.match(h.q('.category-item[data-category-id="' + production.id + '"]').textContent, /3 台服务器/);

    h.setValue('serverSearch', '203.0.113.22');
    await h.wait(() => h.q('.server-item[data-server-id="' + s2.id + '"]'), 'cross-category search finds server');
    assert.equal(h.q('.server-item[data-server-id="' + s1.id + '"]'), null);
    assert.match(h.q('.server-list').textContent, /生产 Web/);
    h.setValue('serverSearch', '生产');
    await h.wait(() => h.q('.server-list').querySelectorAll('.server-item[data-server-id]').length === 2, 'search matches names across categories');
    h.setValue('serverSearch', 'alice');
    await h.wait(() => h.q('.server-item[data-server-id="' + s1.id + '"]'), 'search matches username');
    h.byId('clearSearchBtn').click();
    await h.wait(() => h.q('.category-item[data-category-id="' + production.id + '"]'), 'clearing search returns to category cards');

    const appShell = h.byId('appShell');
    h.byId('menuBtn').click();
    assert.equal(appShell.classList.contains('sidebar-open'), true);
    assert.equal(h.byId('sidebarScrim').hidden, false);
    h.byId('sidebarCloseBtn').click();
    assert.equal(appShell.classList.contains('sidebar-open'), false);
    assert.equal(h.byId('sidebarScrim').hidden, true);

    assert.deepEqual(h.errors, []);
    assert.ok(uncategorized);
  } finally {
    if (h) { await h.dispose(); h.close(); }
    await app.close();
  }
});
