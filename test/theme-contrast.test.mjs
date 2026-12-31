import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const client = readFileSync(join(root, 'client.js'), 'utf8');

function extractThemes(source) {
  const marker = 'var gt=Object.freeze(';
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, 'theme palette array not found in built client');
  let i = start + marker.length;
  let depth = 0;
  let quote = null;
  for (; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '[' || ch === '{') depth += 1;
    else if (ch === ']' || ch === '}') {
      depth -= 1;
      if (depth === 0) { i += 1; break; }
    }
  }
  return JSON.parse(source.slice(start + marker.length, i));
}

function luminance(hex) {
  const c = hex.replace('#', '');
  const rgb = [0, 2, 4].map((o) => parseInt(c.slice(o, o + 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrast(a, b) {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

test('all ten palettes keep secondary text and accents readable on their static surfaces', () => {
  const themes = extractThemes(client);
  assert.equal(themes.length, 10);
  for (const theme of themes) {
    const ui = theme.ui;
    assert.ok(contrast(ui.textSubtle, ui.surface) >= 4.5, theme.id + ' textSubtle/surface');
    assert.ok(contrast(ui.textSubtle, ui.bgSecondary) >= 4.5, theme.id + ' textSubtle/bgSecondary');
    assert.ok(contrast(ui.textMuted, ui.surface) >= 4.5, theme.id + ' textMuted/surface');
    assert.ok(contrast(ui.accent, ui.bg) >= 4.5, theme.id + ' accent/bg');
    assert.ok(contrast(ui.accent, ui.surface) >= 4.5, theme.id + ' accent/surface');
    assert.ok(contrast(ui.text, ui.surface) >= 4.5, theme.id + ' text/surface');
  }
});
