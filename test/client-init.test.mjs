import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { startRuntime, json, post } from './helpers.mjs';

const clientSource = readFileSync(new URL('../client.js', import.meta.url), 'utf8');

function createReact() {
  const hooks = { refs: [], effects: [] };
  let refIndex = 0;
  let effectIndex = 0;
  const React = {
    createElement(type, props, ...children) {
      return { type, props: { ...(props || {}), children } };
    },
    useRef(initial) {
      if (!(refIndex in hooks.refs)) hooks.refs[refIndex] = { current: initial };
      return hooks.refs[refIndex++];
    },
    useEffect(fn) {
      hooks.effects[effectIndex++] = fn;
    },
    __reset() {
      refIndex = 0;
      effectIndex = 0;
      hooks.effects = [];
    },
    __hooks: hooks,
  };
  return React;
}

test('client module mounts the workbench, loads data from the real runtime, and opens the add-server dialog', async () => {
  const app = await startRuntime();
  try {
    const created = await post(app.base, '/api/servers', {
      name: '演示环境',
      host: '203.0.113.10',
      port: 2222,
      username: 'tester',
      password: 'secret-password',
    });
    assert.equal(created.status, 201);

    const dom = new JSDOM('<!doctype html><html><body><div id="panel-host"></div></body></html>', {
      url: 'http://127.0.0.1:51274/',
      runScripts: 'outside-only',
      pretendToBeVisual: true,
    });
    const win = dom.window;
    const errors = [];
    win.addEventListener('error', (event) => errors.push(event.error || event.message));
    win.matchMedia = () => ({
      matches: false,
      media: '',
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    });
    win.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    const fakeContext2d = new Proxy({}, {
      get(_target, prop) {
        if (prop === 'measureText') return (text) => ({ width: String(text).length * 8, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 2 });
        if (prop === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
        if (prop === 'canvas') return { width: 0, height: 0 };
        if (prop === 'save' || prop === 'restore' || prop === 'fillText' || prop === 'strokeText' || prop === 'fillRect' || prop === 'clearRect') return () => {};
        return () => {};
      },
      set() { return true; },
    });
    win.HTMLCanvasElement.prototype.getContext = () => fakeContext2d;
    if (win.HTMLDialogElement) {
      win.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
      win.HTMLDialogElement.prototype.close = function close() {
        this.open = false;
        this.dispatchEvent(new win.Event('close'));
      };
    }
    const fetchCalls = [];
    win.fetch = (input, init) => {
      const url = new URL(String(input), 'http://127.0.0.1:51274/');
      fetchCalls.push(url.pathname + url.search);
      return fetch(app.origin + url.pathname + url.search, init);
    };

    let definition;
    win.__ModuleLoader__ = { load(value) { definition = value; } };
    win.eval(clientSource);
    assert.equal(definition.id, 'dsh-plugin-alextool-ssh');
    const React = createReact();
    const plugin = definition.factory((name) => {
      assert.equal(name, 'react');
      return React;
    });
    assert.equal(JSON.stringify(plugin.inject), JSON.stringify(['slots']));

    const registrations = new Map();
    const disposers = [];
    plugin.apply({
      slots: {
        inject(name, callback) {
          const off = callback();
          disposers.push(off);
          return () => {};
        },
        register(options, component) {
          registrations.set(options.name, { options, component });
          return () => {};
        },
      },
      effect(fn) { disposers.push(fn()); },
    });

    assert.ok(registrations.has('main'));
    assert.equal(registrations.get('main').options.key, 'alextool-ssh');
    assert.ok(registrations.has('sidebar.panellist'));
    assert.equal(registrations.get('sidebar.panellist').options.id, 'alextool-ssh');
    assert.equal(registrations.get('sidebar.panellist').options.label, 'Alextool SSH');

    const Panel = registrations.get('main').component;
    React.__reset();
    const element = Panel();
    const host = win.document.getElementById('panel-host');
    element.props.ref.current = host;
    const effectCleanups = React.__hooks.effects.map((effect) => effect());

    await new Promise((resolve) => setTimeout(resolve, 100));

    const root = host.querySelector('.alextool-ssh-root');
    assert.ok(root, 'panel root was not mounted');
    assert.ok(fetchCalls.includes('/alextool-ssh/api/servers'));
    assert.ok(fetchCalls.every((path) => path.startsWith('/alextool-ssh/api/')));
    const appShell = root.querySelector('.app-shell');
    assert.match(appShell.textContent, /Alextool SSH/);
    assert.match(appShell.textContent, /未分类/);
    assert.match(appShell.textContent, /1 台服务器/);
    assert.equal(root.textContent.includes('secret-password'), false);
    assert.equal(root.lang, 'zh-CN');
    assert.match(root.querySelector('.app-shell > .skip-link')?.getAttribute('href') || '', /#mainContent/);
    assert.match(root.dataset.mode, /dark/);

    const categoryCard = appShell.querySelector('.category-item[data-category-id="uncategorized"] .category-hit');
    assert.ok(categoryCard, 'category card was not rendered');
    categoryCard.click();
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.match(appShell.querySelector('.server-list').textContent, /演示环境/);
    const serverItem = appShell.querySelector('.server-item[data-server-id]');
    assert.ok(serverItem);
    assert.ok(serverItem.firstElementChild.classList.contains('server-hit'), 'connect target should lead the card in tab order');

    assert.ok(root.querySelector('#serverDialog'));
    assert.equal(root.querySelector('#serverDialog').open, false);
    win.document.getElementById('addServerBtn').click();
    assert.equal(root.querySelector('#serverDialog').open, true);
    root.querySelector('#serverDialog').close();

    const themeMenu = root.querySelector('#themeMenu');
    assert.equal(themeMenu.getAttribute('role'), 'group');
    const themeButtons = [...root.querySelectorAll('#themeMenuList .theme-option')];
    assert.equal(themeButtons.length, 10);
    assert.ok(themeButtons.every((button) => button.hasAttribute('aria-pressed') && !button.hasAttribute('role') && !button.hasAttribute('aria-checked')));
    assert.match(root.style.getPropertyValue('--mcode-bg'), /^#[0-9a-f]{6}$/i);
    assert.equal(win.document.documentElement.style.getPropertyValue('--mcode-bg'), '');
    assert.equal(win.document.documentElement.hasAttribute('data-theme'), false);

    const beforeTheme = root.style.getPropertyValue('--mcode-bg');
    root.querySelector('#themeBtn').click();
    assert.equal(themeMenu.hidden, false);
    const paperOption = root.querySelector('#themeMenuList [data-theme-id="paper"]');
    assert.equal(paperOption.getAttribute('aria-pressed'), 'false');
    paperOption.click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(themeMenu.hidden, true);
    assert.equal(paperOption.getAttribute('aria-pressed'), 'true');
    assert.notEqual(root.style.getPropertyValue('--mcode-bg'), beforeTheme);
    assert.equal(root.dataset.mode, 'light');
    assert.equal(win.document.documentElement.style.getPropertyValue('--mcode-bg'), '');
    assert.equal(win.document.documentElement.hasAttribute('data-theme'), false);
    for (const cleanup of effectCleanups) cleanup?.();
    assert.equal(host.querySelector('.alextool-ssh-root'), null, 'unmount should detach the panel');
    assert.equal(root.isConnected, false);

    const detachedTheme = root.style.getPropertyValue('--mcode-bg');
    root.querySelector('#themeBtn').click();
    root.querySelector('#themeMenuList [data-theme-id="solarized"]').click();
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.notEqual(root.style.getPropertyValue('--mcode-bg'), detachedTheme, 'detached theme change should still target the cached root');
    assert.equal(win.document.documentElement.style.getPropertyValue('--mcode-bg'), '', 'detached theme change must not leak onto DSH html');
    assert.equal(win.document.documentElement.hasAttribute('data-theme'), false);

    const callsBeforeRemount = fetchCalls.length;
    React.__reset();
    const second = Panel();
    second.props.ref.current = host;
    const effectCleanups2 = React.__hooks.effects.map((effect) => effect());
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(host.querySelector('.alextool-ssh-root'), root, 'remount should reuse the cached panel');
    assert.equal(root.isConnected, true);
    assert.match(root.querySelector('.server-list').textContent, /演示环境/);
    assert.equal(fetchCalls.length, callsBeforeRemount, 'remount should keep the loaded data without refetching');
    for (const cleanup of effectCleanups2) cleanup?.();

    const bridge = win.__sshTerminalApp;
    assert.equal(typeof bridge.destroy, 'function');
    bridge.state.active = { sessionId: 'dispose-test-session', serverId: 'dispose-test-server', status: 'connected' };
    for (const cleanup of [...disposers].reverse()) cleanup?.();
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.ok(fetchCalls.includes('/alextool-ssh/api/sessions/dispose-test-session/disconnect'), 'disposal should disconnect the active session');
    assert.equal(win.__sshTerminalApp, undefined, 'disposal should remove the legacy bridge global');
    assert.equal(root.isConnected, false);
    assert.equal(win.document.documentElement.style.getPropertyValue('--mcode-bg'), '');
    assert.equal(win.document.documentElement.hasAttribute('data-theme'), false);

    assert.deepEqual(errors, []);
    win.close();
  } finally {
    await app.close();
  }
});
