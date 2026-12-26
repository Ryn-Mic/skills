import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createContext, runInContext } from 'node:vm';
import { THEME_RULES, themeBootSource } from '../scripts/lib/theme-rules.mjs';

const runtime = await readFile(new URL('../assets/renderer/components/runtime-theme.js', import.meta.url), 'utf8');
function themeEnvironment({ dark = false, stored = {}, brokenStorage = false, brokenMedia = false } = {}) {
  const dataset = {}, select = {}, values = new Map(Object.entries(stored)), listeners = new Set();
  const media = {
    matches: dark,
    addEventListener(name, listener) { if (name === 'change') listeners.add(listener); },
    removeEventListener(name, listener) { if (name === 'change') listeners.delete(listener); }
  };
  const context = createContext({
    document: { documentElement: { dataset }, querySelectorAll: () => [select] },
    localStorage: {
      getItem(key) { if (brokenStorage) throw new Error('storage blocked'); return values.get(key) ?? null; },
      setItem(key, value) { if (brokenStorage) throw new Error('storage blocked'); values.set(key, value); }
    },
    matchMedia(query) { assert.equal(query, THEME_RULES.mediaQuery); if (brokenMedia) throw new Error('media blocked'); return media; }
  });
  runInContext(themeBootSource(), context);
  const boot = { ...dataset };
  runInContext(`const docData = ${JSON.stringify({ themeRules: THEME_RULES })};\n${runtime}\nglobalThis.api={initializeTheme,setThemeMode};`, context);
  context.api.initializeTheme();
  return {
    boot, dataset, select, values, listeners,
    setMode: mode => context.api.setThemeMode(mode),
    osChange(value) { media.matches = value; for (const listener of listeners) listener({ matches: value }); }
  };
}

test('first boot follows system and ignores legacy preferences instead of flashing a hard-coded theme', () => {
  for (const dark of [false, true]) {
    const env = themeEnvironment({ dark, stored: { 'frontend-integration-docs-theme': dark ? 'light' : 'dark' } });
    assert.deepEqual(env.boot, { themeMode: 'system', theme: dark ? 'dark' : 'light' });
    assert.equal(env.select.value, 'system');
    assert.equal(env.values.has(THEME_RULES.storageKey), false);
  }
});

test('live OS changes apply only in system mode and manual override can return to system', () => {
  const env = themeEnvironment({ dark: false });
  assert.equal(env.listeners.size, 1);
  env.osChange(true);
  assert.equal(env.dataset.theme, 'dark');
  env.setMode('light');
  assert.equal(env.listeners.size, 0);
  assert.equal(env.values.get(THEME_RULES.storageKey), 'light');
  env.osChange(true);
  assert.equal(env.dataset.theme, 'light');
  env.setMode('system');
  assert.equal(env.listeners.size, 1);
  assert.equal(env.dataset.theme, 'dark');
  env.osChange(false);
  assert.equal(env.dataset.theme, 'light');
  env.setMode('system');
  assert.equal(env.listeners.size, 1, 'reinitialization must not leak duplicate listeners');
});

test('explicit new preferences persist, invalid values and restricted APIs degrade safely', () => {
  const explicit = themeEnvironment({ dark: false, stored: { [THEME_RULES.storageKey]: 'dark' } });
  assert.equal(explicit.boot.theme, 'dark');
  assert.equal(explicit.dataset.themeMode, 'dark');
  explicit.osChange(false);
  assert.equal(explicit.dataset.theme, 'dark');
  const invalid = themeEnvironment({ dark: true, stored: { [THEME_RULES.storageKey]: 'invalid' } });
  assert.equal(invalid.dataset.themeMode, 'system');
  assert.equal(invalid.dataset.theme, 'dark');
  const restricted = themeEnvironment({ dark: true, brokenStorage: true, brokenMedia: true });
  assert.equal(restricted.dataset.theme, 'light');
  assert.doesNotThrow(() => restricted.setMode('dark'));
  assert.equal(restricted.dataset.theme, 'dark');
  assert.throws(() => { THEME_RULES.modes[0] = 'dark'; }, TypeError);
});
