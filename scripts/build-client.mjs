import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const API_PREFIX = '/alextool-ssh';
const PANEL_ID = 'alextool-ssh';
const PACKAGE_NAME = 'dsh-plugin-alextool-ssh';

let app = read('src/legacy/app.js');
app = app.replaceAll('/api/', API_PREFIX + '/api/');
app = app.replaceAll('Minimax SSH', 'Alextool SSH');
app = app.replaceAll('Mini App', '插件');
app = app.replaceAll('minimax-ssh-backup', 'alextool-ssh-backup');
app = app.replace(
  '可把文件上传到资料空间后在其他电脑导入。',
  '可把文件保存到本机或 DeepSeek Harness 工作区后在其他电脑导入。'
);
app = app.replace(
  'setTimeout(() => window.location.reload(), 1200);',
  'setTimeout(() => { try { window.__sshTerminalApp.refresh(); } catch {} }, 300);'
);
if (app.replaceAll(API_PREFIX + '/api/', '').includes('/api/')) throw new Error('An unprefixed /api/ path remains in the client app');
if (/Minimax|MiniMax|资料空间|Mini App/.test(app)) throw new Error('MiniMax-specific copy remains in the client app');

// Raise low-contrast utility text in the affected palettes to at least 4.5:1 on the
// static surfaces where it is used. Terminal and structural colors are unchanged.
const ACCESSIBLE_TEXT_COLORS = [
  ['"textSubtle":"#6f8f7f"', '"textSubtle":"#769585"'],
  ['"textSubtle":"#937c65"', '"textSubtle":"#9d8873"'],
  ['"textSubtle":"#70859d"', '"textSubtle":"#7a8ea4"'],
  ['"textSubtle":"#858d97"', '"textSubtle":"#89909a"'],
  ['"textSubtle":"#78684c"', '"textSubtle":"#74654a"'],
  ['"textSubtle":"#8e84ac"', '"textSubtle":"#9086ae"'],
  ['"accent":"#9a6a12"', '"accent":"#895e10"'],
];
for (const [from, to] of ACCESSIBLE_TEXT_COLORS) {
  if (!app.includes(from)) throw new Error('palette color not found: ' + from);
  app = app.replace(from, to);
}

// Keep the reference theme state on the plugin root instead of DSH's <html>.
app = app.replace(
  'let s=document.documentElement;s.dataset.theme=i.id',
  'let s=window.__alextoolSshRoot||document.querySelector(".alextool-ssh-root");if(!s)return;s.dataset.theme=i.id'
);

// Show the category-specific empty message when the last server in the active
// category is deleted (the reference only showed it while other servers existed).
const categoryEmptyCode = 'if(e>0&&t.length===0&&c.categoryEmpty)c.categoryEmpty.hidden=!1';
if (!app.includes(categoryEmptyCode)) throw new Error('category empty-state condition not found');
app = app.replace(categoryEmptyCode, 'if(t.length===0&&c.categoryEmpty)c.categoryEmpty.hidden=!1');

// Capture the ResizeObserver and expose a destroy hook for plugin disposal.
const resizeObserverCode = 'new ResizeObserver(()=>{Yt()}).observe(c.termStage)';
if (!app.includes(resizeObserverCode)) throw new Error('ResizeObserver setup not found');
app = app.replace(
  resizeObserverCode,
  '(d.resizeObserver=new ResizeObserver(()=>{Yt()})).observe(c.termStage)'
);
const bridgeCode = 'window.__sshTerminalApp={state:d,refresh:Pi,render:Ai,toast:H};';
if (!app.includes(bridgeCode)) throw new Error('legacy app bridge not found');
app = app.replace(
  bridgeCode,
  'window.__sshTerminalApp={state:d,refresh:Pi,render:Ai,toast:H,destroy:async()=>{clearTimeout(d.resizeTimer),clearTimeout(d.metaRefreshTimer),clearTimeout(d.toastTimer),Jt();try{await Vc()}catch{}try{d.term&&d.term.dispose()}catch{}try{d.resizeObserver&&d.resizeObserver.disconnect()}catch{}d.term=null,d.fitAddon=null,d.resizeObserver=null;try{c.toast&&(c.toast.hidden=!0)}catch{}}};'
);
if (app.includes('document.documentElement;s.dataset.theme')) throw new Error('theme fallback still targets documentElement');

// The theme popover is a group of toggle buttons, not an ARIA menu: remove the
// menu/menuitemradio semantics so Tab already provides the expected traversal.
app = app.replace(
  't.setAttribute("role","menuitemradio"),t.setAttribute("aria-checked","false")',
  't.setAttribute("aria-pressed","false")'
);
app = app.replace(
  't.setAttribute("aria-checked",String(t.dataset.themeId===e))',
  't.setAttribute("aria-pressed",String(t.dataset.themeId===e))'
);
app = app.replace(
  `c.themeMenuList.querySelector('[aria-checked="true"]')`,
  `c.themeMenuList.querySelector('[aria-pressed="true"]')`
);
if (app.includes('aria-checked') || app.includes('menuitemradio')) throw new Error('theme toggle semantics were not rewritten');

// Place each card's full-card connect target before its inner controls in the
// DOM so keyboard users reach the primary action first; z-index keeps clicks intact.
const CARD_ORDER_FIXES = [
  ['k.append(Mv,B,I),o.append(l,h,k,g)', 'k.append(Mv,B,I),o.append(g,l,h,k)'],
  ['s.append(r,n,mv,f,_)', 's.append(_,r,n,mv,f)'],
  ['s.append(r,n,f,hit)', 's.append(hit,r,n,f)'],
  ['i.append(s,r,_,u)', 'i.append(u,s,r,_)'],
];
for (const [from, to] of CARD_ORDER_FIXES) {
  if (!app.includes(from)) throw new Error('card append order not found: ' + from);
  app = app.replace(from, to);
}

let html = read('src/legacy/index.html');
const bodyMatch = /<body>([\s\S]*?)<\/body>/.exec(html);
if (!bodyMatch) throw new Error('Reference HTML body missing');
html = bodyMatch[1].trim();
html = html.replaceAll('Minimax SSH', 'Alextool SSH');
if (!html.includes('id="themeMenu" role="menu"')) throw new Error('theme menu role markup not found');
html = html.replace('id="themeMenu" role="menu"', 'id="themeMenu" role="group"');
html = html.replaceAll(
  '可把文件上传到 MiniMax Code 的资料空间，在另一台电脑下载后导入。',
  '可把文件保存到本机或 DeepSeek Harness 工作区，在另一台电脑下载后导入。'
);

// The skip link is absolutely positioned; keep it inside the positioned app shell
// so it follows the panel's DSH clearance padding instead of the root padding box.
const skipLink = /<a class="skip-link"[^>]*>[\s\S]*?<\/a>\s*/;
const skipMatch = skipLink.exec(html);
if (!skipMatch) throw new Error('skip link markup not found');
html = html.replace(skipMatch[0], '');
html = html.replace(
  '<div class="app-shell" id="appShell">',
  '<div class="app-shell" id="appShell">\n      ' + skipMatch[0].trim()
);
if (!html.includes('<div class="app-shell" id="appShell">\n      <a class="skip-link"')) throw new Error('skip link was not moved into the app shell');

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function splitTopLevel(text, delimiter) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === delimiter && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function prefixOne(selector) {
  let s = selector.trim();
  if (!s) return s;
  if (s === ':root' || s === 'html' || s === 'body') return '.alextool-ssh-root';
  if (/^html(?=[\s\[.:#])/.test(s)) return '.alextool-ssh-root' + s.slice(4);
  if (/^body(?=[\s\[.:#])/.test(s)) return '.alextool-ssh-root' + s.slice(4);
  return '.alextool-ssh-root ' + s;
}

function prefixSelectorList(prelude) {
  const seen = new Set();
  const out = [];
  for (const item of splitTopLevel(prelude, ',')) {
    const prefixed = prefixOne(item);
    if (prefixed && !seen.has(prefixed)) {
      seen.add(prefixed);
      out.push(prefixed);
    }
  }
  return out.join(',\n');
}

function scopeRules(css) {
  let out = '';
  let i = 0;
  while (i < css.length) {
    while (i < css.length && /\s/.test(css[i])) { out += css[i]; i += 1; }
    if (i >= css.length) break;
    if (css[i] === ';') { out += ';'; i += 1; continue; }
    let quote = null;
    let depth = 0;
    let brace = -1;
    let semi = -1;
    for (let j = i; j < css.length; j += 1) {
      const ch = css[j];
      if (quote) {
        if (ch === '\\') j += 1;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '(' || ch === '[') { depth += 1; continue; }
      if (ch === ')' || ch === ']') { depth = Math.max(0, depth - 1); continue; }
      if (depth === 0 && ch === ';' && brace === -1) { semi = j; break; }
      if (depth === 0 && ch === '{') { brace = j; break; }
    }
    if (semi !== -1) {
      out += css.slice(i, semi + 1) + '\n';
      i = semi + 1;
      continue;
    }
    if (brace === -1) {
      out += css.slice(i);
      break;
    }
    const prelude = css.slice(i, brace).trim();
    let depth2 = 1;
    let end = -1;
    quote = null;
    for (let j = brace + 1; j < css.length; j += 1) {
      const ch = css[j];
      if (quote) {
        if (ch === '\\') j += 1;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '{') depth2 += 1;
      else if (ch === '}') {
        depth2 -= 1;
        if (depth2 === 0) { end = j; break; }
      }
    }
    if (end === -1) throw new Error('Unbalanced CSS block: ' + prelude.slice(0, 80));
    const block = css.slice(brace + 1, end);
    if (prelude.startsWith('@')) {
      let outputPrelude = prelude;
      if (/^@media\b/i.test(prelude) && /(min|max)-width/i.test(prelude)) {
        outputPrelude = prelude.replace(/^@media\b/i, '@container');
      }
      const atName = outputPrelude.slice(1).split(/[\s(]/)[0].toLowerCase();
      const nested = ['media', 'supports', 'container', 'layer', 'scope'].includes(atName);
      out += outputPrelude + ' {' + (nested ? '\n' + scopeRules(block) + '\n' : block) + '}\n';
    } else {
      out += prefixSelectorList(prelude) + ' {' + block + '}\n';
    }
    i = end + 1;
  }
  return out;
}

let appCss = read('src/legacy/app.css');
appCss = appCss.replaceAll('position: fixed;', 'position: absolute;');
if (!appCss.includes('width: min(310px, 88vw);')) throw new Error('drawer width rule not found');
appCss = appCss.replace('width: min(310px, 88vw);', 'width: min(310px, 88%);');
if (appCss.includes("aria-checked")) {
  appCss = appCss.replaceAll("aria-checked='true'", "aria-pressed='true'");
}
if (appCss.includes('aria-checked')) throw new Error('theme option CSS still uses aria-checked');
const scopedAppCss = scopeRules(stripComments(appCss));
const scopedXtermCss = scopeRules(stripComments(read('src/legacy/xterm.css')));
const shellCss = [
  '.alextool-ssh-host {',
  '  box-sizing: border-box;',
  '  height: 100%;',
  '  min-height: 0;',
  '}',
  '.alextool-ssh-root {',
  '  box-sizing: border-box;',
  '  position: relative;',
  '  height: 100%;',
  '  min-height: 0;',
  '  overflow: hidden;',
  '  container-type: inline-size;',
  '  padding-top: calc(28px + var(--dsh-frame-top-clearance, 0px));',
  '  padding-left: var(--dsh-frame-leading-clearance, 0px);',
  '  background: var(--mcode-bg, #0d1915);',
  '  color: var(--mcode-text, #d9eadf);',
  '  color-scheme: dark;',
  '}',
  '.alextool-ssh-root[data-mode="light"] {',
  '  color-scheme: light;',
  '}',
  '.alextool-ssh-root .app-shell {',
  '  position: relative;',
  '  height: 100%;',
  '}',
  '.alextool-ssh-root .sidebar {',
  '  position: relative;',
  '}',
  '@container (max-width: 880px) {',
  '  .alextool-ssh-root .sidebar, .alextool-ssh-root .scrim {',
  '    position: absolute;',
  '  }',
  '}',
  ''
].join('\n');
const css = scopedAppCss + '\n' + scopedXtermCss + '\n' + shellCss;

const wrapperStart = '\nwindow.__ModuleLoader__.load({\n' +
  '  id: ' + JSON.stringify(PACKAGE_NAME) + ',\n' +
  '  factory(require) {\n' +
  '    const React = require("react");\n' +
  '    const h = React.createElement;\n' +
  '    const PANEL_ID = ' + JSON.stringify(PANEL_ID) + ';\n' +
  '    const CSS = ' + JSON.stringify(css) + ';\n' +
  '    const HTML = ' + JSON.stringify(html) + ';\n' +
  '    let root = null;\n' +
  '    let trackedListeners = [];\n' +
  '\n' +
  '    function isPanelVisible() {\n' +
  '      return Boolean(root && root.isConnected);\n' +
  '    }\n' +
  '\n' +
  '    function guardedAdd(target, nativeAdd, type, listener, options) {\n' +
  '      if (type === "DOMContentLoaded" || listener == null) return nativeAdd.call(target, type, listener, options);\n' +
  '      let wrapped;\n' +
  '      if (typeof listener === "function") {\n' +
  '        wrapped = function (event) { if (!isPanelVisible()) return; return listener.call(this, event); };\n' +
  '      } else if (typeof listener === "object" && typeof listener.handleEvent === "function") {\n' +
  '        wrapped = { handleEvent: function (event) { if (!isPanelVisible()) return; return listener.handleEvent(event); } };\n' +
  '      } else {\n' +
  '        return nativeAdd.call(target, type, listener, options);\n' +
  '      }\n' +
  '      trackedListeners.push({ target, type, listener: wrapped, options });\n' +
  '      return nativeAdd.call(target, type, wrapped, options);\n' +
  '    }\n' +
  '\n' +
  '    function mountLegacy() {\n' +
  '      const docAdd = document.addEventListener;\n' +
  '      const winAdd = window.addEventListener;\n' +
  '      document.addEventListener = function (type, listener, options) {\n' +
  '        return guardedAdd(document, docAdd, type, listener, options);\n' +
  '      };\n' +
  '      window.addEventListener = function (type, listener, options) {\n' +
  '        return guardedAdd(window, winAdd, type, listener, options);\n' +
  '      };\n' +
  '      try {\n' +
  '        window.__alextoolSshRoot = root;\n' +
  '        runLegacyApp();\n' +
  '      } finally {\n' +
  '        document.addEventListener = docAdd;\n' +
  '        window.addEventListener = winAdd;\n' +
  '      }\n' +
  '    }\n' +
  '\n' +
  '    function ensurePanel(host) {\n' +
  '      if (!root) {\n' +
  '        const node = document.createElement("div");\n' +
  '        node.className = "alextool-ssh-root";\n' +
  '        node.lang = "zh-CN";\n' +
  '        node.dataset.alextoolSshRoot = "true";\n' +
  '        node.innerHTML = "<style>" + CSS + "</style>" + HTML;\n' +
  '        root = node;\n' +
  '        host.appendChild(node);\n' +
  '        mountLegacy();\n' +
  '      } else if (root.parentNode !== host) {\n' +
  '        host.appendChild(root);\n' +
  '      }\n' +
  '    }\n' +
  '\n' +
  '    function teardownPanel() {\n' +
  '      const bridge = window.__sshTerminalApp;\n' +
  '      if (bridge && typeof bridge.destroy === "function") {\n' +
  '        try { Promise.resolve(bridge.destroy()).catch(function () {}); } catch {}\n' +
  '      }\n' +
  '      for (const item of trackedListeners.splice(0)) {\n' +
  '        try { item.target.removeEventListener(item.type, item.listener, item.options); } catch {}\n' +
  '      }\n' +
  '      if (root && root.parentNode) root.parentNode.removeChild(root);\n' +
  '      if (root && window.__alextoolSshRoot === root) {\n' +
  '        try { delete window.__alextoolSshRoot; } catch {}\n' +
  '      }\n' +
  '      if (window.__sshTerminalApp === bridge) {\n' +
  '        try { delete window.__sshTerminalApp; } catch {}\n' +
  '      }\n' +
  '      root = null;\n' +
  '    }\n' +
  '\n' +
  '    function SshPanel() {\n' +
  '      const hostRef = React.useRef(null);\n' +
  '      React.useEffect(function () {\n' +
  '        const host = hostRef.current;\n' +
  '        if (!host) return undefined;\n' +
  '        ensurePanel(host);\n' +
  '        const frame = requestAnimationFrame(function () {\n' +
  '          try { window.dispatchEvent(new Event("resize")); } catch {}\n' +
  '        });\n' +
  '        return function () {\n' +
  '          cancelAnimationFrame(frame);\n' +
  '          if (root && root.parentNode === host) host.removeChild(root);\n' +
  '        };\n' +
  '      }, []);\n' +
  '      return h("div", { className: "alextool-ssh-host", ref: hostRef });\n' +
  '    }\n' +
  '\n' +
  '    function SshIcon(props) {\n' +
  '      const size = props && props.size ? props.size : 16;\n' +
  '      return h("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true },\n' +
  '        h("rect", { x: 2.5, y: 4, width: 19, height: 16, rx: 3.2 }),\n' +
  '        h("path", { d: "m7.2 9 2.9 2.9-2.9 2.9" }),\n' +
  '        h("path", { d: "M12.8 15h4" }),\n' +
  '        h("path", { d: "M8.2 2v2.2M15.8 2v2.2" })\n' +
  '      );\n' +
  '    }\n' +
  '\n' +
  '    return {\n' +
  '      inject: ["slots"],\n' +
  '      apply(ctx) {\n' +
  '        const offMain = ctx.slots.inject("main", function () {\n' +
  '          return ctx.slots.register({ name: "main", key: PANEL_ID }, SshPanel);\n' +
  '        });\n' +
  '        const offNav = ctx.slots.inject("sidebar.panellist", function () {\n' +
  '          return ctx.slots.register({ name: "sidebar.panellist", id: PANEL_ID, order: 2, label: "Alextool SSH" }, SshIcon);\n' +
  '        });\n' +
  '        ctx.effect(function () {\n' +
  '          return function () {\n' +
  '            try { if (typeof offMain === "function") offMain(); } catch {}\n' +
  '            try { if (typeof offNav === "function") offNav(); } catch {}\n' +
  '            teardownPanel();\n' +
  '          };\n' +
  '        });\n' +
  '      },\n' +
  '    };\n' +
  '  },\n' +
  '});\n';

const legacyFn = '\nfunction runLegacyApp() {\n' + app + '\n}\n';
const output = '/* Generated by scripts/build-client.mjs. Legacy UI code is adapted from Alextool SSH\'s MIT reference implementation. */\n' + wrapperStart + legacyFn;
writeFileSync(join(root, 'client.js'), output);
console.log('Built client.js (' + Buffer.byteLength(output) + ' bytes, CSS ' + Buffer.byteLength(css) + ', HTML ' + Buffer.byteLength(html) + ')');
