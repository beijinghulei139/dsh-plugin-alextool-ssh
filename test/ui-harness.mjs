import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const clientSource = readFileSync(new URL('../client.js', import.meta.url), 'utf8');

function createReact() {
  const state = { refs: [], effects: [] };
  let refIndex = 0;
  let effectIndex = 0;
  const React = {
    createElement(type, props, ...children) {
      return { type, props: { ...(props || {}), children } };
    },
    useRef(initial) {
      if (!(refIndex in state.refs)) state.refs[refIndex] = { current: initial };
      return state.refs[refIndex++];
    },
    useEffect(fn) {
      state.effects[effectIndex++] = fn;
    },
    reset() {
      refIndex = 0;
      effectIndex = 0;
      state.effects = [];
    },
    state,
  };
  return React;
}

export async function waitFor(predicate, label = 'condition', timeoutMs = 6000) {
  const started = Date.now();
  let lastError;
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await predicate();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('Timed out waiting for ' + label + (lastError ? ': ' + lastError.message : ''));
}

export async function createUiHarness({ app, ssh = null }) {
  const dom = new JSDOM('<!doctype html><html><body><div id="panel-host"></div></body></html>', {
    url: 'http://127.0.0.1:51274/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const win = dom.window;
  const errors = [];
  win.addEventListener('error', (event) => errors.push(event.error || event.message));
  win.TextDecoder = globalThis.TextDecoder;
  win.TextEncoder = globalThis.TextEncoder;
  win.matchMedia = () => ({
    matches: false, media: '', addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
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
      return () => {};
    },
    set() { return true; },
  });
  win.HTMLCanvasElement.prototype.getContext = () => fakeContext2d;
  if (win.HTMLDialogElement) {
    win.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
    win.HTMLDialogElement.prototype.close = function close() {
      if (!this.open) return;
      this.open = false;
      this.dispatchEvent(new win.Event('close'));
    };
  }
  if (win.File && !win.File.prototype.text) {
    win.File.prototype.text = function text() {
      return new Promise((resolve, reject) => {
        const reader = new win.FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(this);
      });
    };
  }
  if (win.File && !win.File.prototype.arrayBuffer) {
    win.File.prototype.arrayBuffer = function arrayBuffer() {
      return this.text().then((text) => new TextEncoder().encode(text).buffer);
    };
  }
  if (!win.navigator.clipboard) {
    Object.defineProperty(win.navigator, 'clipboard', { value: { writeText: async (text) => { win.__copiedText = text; } }, configurable: true });
  }
  if (!win.Element.prototype.scrollIntoView) win.Element.prototype.scrollIntoView = () => {};

  const fetchCalls = [];
  let pendingFetches = 0;
  win.fetch = async (input, init) => {
    const url = new URL(String(input), 'http://127.0.0.1:51274/');
    fetchCalls.push({ url: url.pathname + url.search, method: (init && init.method) || 'GET' });
    pendingFetches += 1;
    try {
      let nodeInit = init;
      if (init && init.signal) {
        const controller = new AbortController();
        if (init.signal.aborted) controller.abort();
        else init.signal.addEventListener('abort', () => controller.abort(), { once: true });
        nodeInit = { ...init, signal: controller.signal };
      }
      return await fetch(app.origin + url.pathname + url.search, nodeInit);
    } finally {
      pendingFetches -= 1;
    }
  };

  const blobs = new Map();
  const downloads = [];
  win.Blob = class FakeBlob {
    constructor(parts = [], options = {}) {
      this.parts = parts;
      this.type = options.type || '';
    }
    async text() { return this.parts.map((part) => String(part)).join(''); }
  };
  win.URL.createObjectURL = (blob) => {
    const url = 'blob:alextool-test/' + (blobs.size + 1);
    blobs.set(url, blob);
    return url;
  };
  win.URL.revokeObjectURL = () => {};
  win.HTMLAnchorElement.prototype.click = function click() {
    downloads.push({ href: this.href, download: this.download });
  };

  class MockXHR {
    constructor() {
      this.upload = {};
      this.headers = {};
      this.status = 0;
      this.response = null;
      this.responseType = '';
      this.onload = null;
      this.onerror = null;
      this.onabort = null;
      this.aborted = false;
    }
    open(method, url) { this.method = method; this.url = url; }
    setRequestHeader(name, value) { this.headers[name] = value; }
    async send(body) {
      try {
        let payload = body;
        if (body && typeof body.arrayBuffer === 'function') payload = Buffer.from(await body.arrayBuffer());
        const response = await fetch(app.origin + this.url, { method: this.method, headers: this.headers, body: payload });
        this.status = response.status;
        const text = await response.text();
        try { this.response = text ? JSON.parse(text) : null; } catch { this.response = null; }
        if (this.upload && typeof this.upload.onprogress === 'function') {
          const size = payload && payload.length ? payload.length : 0;
          this.upload.onprogress({ lengthComputable: true, loaded: size, total: size });
        }
        if (!this.aborted && typeof this.onload === 'function') this.onload();
      } catch (error) {
        if (!this.aborted && typeof this.onerror === 'function') this.onerror(error);
      }
    }
    abort() {
      this.aborted = true;
      if (typeof this.onabort === 'function') this.onabort();
    }
  }
  win.XMLHttpRequest = MockXHR;

  let definition;
  win.__ModuleLoader__ = { load(value) { definition = value; } };
  win.eval(clientSource);
  const React = createReact();
  const plugin = definition.factory((name) => {
    if (name !== 'react') throw new Error('Unexpected client require: ' + name);
    return React;
  });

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

  const host = win.document.getElementById('panel-host');
  const Panel = registrations.get('main').component;
  const element = Panel();
  element.props.ref.current = host;
  const effectCleanups = React.state.effects.map((effect) => effect());

  const harness = {
    app,
    ssh,
    dom,
    win,
    host,
    React,
    registrations,
    disposers,
    fetchCalls,
    downloads,
    blobs,
    errors,
    root: null,
    async ready() {
      await waitFor(() => host.querySelector('.alextool-ssh-root .app-shell'), 'workbench shell');
      harness.root = host.querySelector('.alextool-ssh-root');
      await waitFor(() => harness.root.querySelectorAll('#themeMenuList .theme-option').length === 10, 'theme controls');
      await waitFor(() => fetchCalls.length >= 5 && pendingFetches === 0, 'initial API reads');
      await harness.sleep(80);
      return harness;
    },
    q(selector) { return harness.root.querySelector(selector); },
    qa(selector) { return [...harness.root.querySelectorAll(selector)]; },
    byId(id) { return win.document.getElementById(id); },
    setValue(target, value) {
      const element = typeof target === 'string' ? win.document.getElementById(target) : target;
      element.value = value;
      element.dispatchEvent(new win.Event('input', { bubbles: true }));
      element.dispatchEvent(new win.Event('change', { bubbles: true }));
      return element;
    },
    submit(form, submitter) {
      const event = new win.Event('submit', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'submitter', { value: submitter || null });
      form.dispatchEvent(event);
    },
    setFiles(input, files) {
      Object.defineProperty(input, 'files', { value: files, configurable: true });
      input.dispatchEvent(new win.Event('change', { bubbles: true }));
    },
    async wait(predicate, label, timeoutMs) { return waitFor(predicate, label, timeoutMs); },
    async sleep(ms) { await new Promise((resolve) => setTimeout(resolve, ms)); },
    async api(path, options) {
      return fetch(app.origin + path, options);
    },
    async apiJson(path, options) {
      const response = await fetch(app.origin + path, options);
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    },
    async unmount() {
      for (const cleanup of effectCleanups) cleanup?.();
    },
    async remount() {
      React.reset();
      const next = Panel();
      next.props.ref.current = host;
      const cleanups = React.state.effects.map((effect) => effect());
      await harness.sleep(50);
      harness.root = host.querySelector('.alextool-ssh-root');
      return cleanups;
    },
    async dispose() {
      for (const cleanup of [...disposers].reverse()) cleanup?.();
      await harness.sleep(80);
    },
    close() {
      win.close();
    },
  };
  return harness;
}
