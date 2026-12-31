import test from 'node:test';
import assert from 'node:assert/strict';
import { startRuntime, json } from './helpers.mjs';
import { createUiHarness } from './ui-harness.mjs';

test('all ten themes switch from the popover and gallery, persist to the vault, and survive a reload', async () => {
  const app = await startRuntime();
  let h;
  let second;
  try {
    h = await createUiHarness({ app });
    await h.ready();
    const options = h.qa('#themeMenuList .theme-option');
    assert.equal(options.length, 10);
    const expected = options.map((option) => ({
      id: option.dataset.themeId,
      name: option.querySelector('.theme-option-name').textContent,
    }));
    const seen = new Set();

    for (const theme of expected) {
      if (h.byId('themeMenu').hidden) h.byId('themeBtn').click();
      await h.wait(() => h.byId('themeMenu').hidden === false, 'theme popover opens');
      const option = h.q('#themeMenuList .theme-option[data-theme-id="' + theme.id + '"]');
      option.click();
      await h.wait(() => h.root.dataset.theme === theme.id, 'theme applied: ' + theme.id);
      await h.wait(async () => (await h.apiJson('/alextool-ssh/api/settings')).body.settings.theme === theme.id, 'theme persisted: ' + theme.id);
      await h.wait(() => h.byId('themeMenu').hidden === true, 'theme popover closes');
      assert.equal(option.getAttribute('aria-pressed'), 'true');
      assert.equal(h.qa('#themeMenuList .theme-option[aria-pressed="true"]').length, 1);
      assert.equal(h.byId('themeBtnLabel').textContent, theme.name);
      assert.equal(h.win.localStorage.getItem('ssh-terminal.theme'), theme.id);
      assert.match(h.root.style.getPropertyValue('--mcode-bg'), /^#[0-9a-f]{6}$/i);
      assert.equal(h.win.document.documentElement.style.getPropertyValue('--mcode-bg'), '');
      assert.equal(h.win.document.documentElement.hasAttribute('data-theme'), false);
      assert.equal(['dark', 'light'].includes(h.root.dataset.mode), true);
      seen.add(theme.id);
    }
    assert.equal(seen.size, 10);

    const latte = expected.find((theme) => theme.id === 'latte');
    h.q('#themeGallery .theme-card[data-theme-id="latte"]').click();
    await h.wait(() => h.root.dataset.theme === 'latte', 'gallery applies theme');
    await h.wait(async () => (await h.apiJson('/alextool-ssh/api/settings')).body.settings.theme === 'latte', 'gallery theme persisted');
    assert.equal(h.root.dataset.mode, 'light');
    assert.equal(h.q('#themeMenuList .theme-option[data-theme-id="latte"]').getAttribute('aria-pressed'), 'true');

    await h.dispose();
    h.close();
    h = null;

    second = await createUiHarness({ app });
    await second.ready();
    assert.equal(second.root.dataset.theme, 'latte');
    assert.equal(second.root.dataset.mode, 'light');
    assert.equal(second.byId('themeBtnLabel').textContent, latte.name);
    assert.equal(second.q('#themeMenuList .theme-option[data-theme-id="latte"]').getAttribute('aria-pressed'), 'true');
    assert.equal(second.win.document.documentElement.style.getPropertyValue('--mcode-bg'), '');
    assert.deepEqual(second.errors, []);
    const settings = (await json(await fetch(app.base + '/api/settings'))).settings;
    assert.equal(settings.theme, 'latte');
  } finally {
    if (h) { await h.dispose(); h.close(); }
    if (second) { await second.dispose(); second.close(); }
    await app.close();
  }
});
