/** Renderer policy: document authors never choose the viewer's default theme. */
export const THEME_RULES = Object.freeze({
  defaultMode: 'system',
  modes: Object.freeze(['system', 'light', 'dark']),
  mediaQuery: '(prefers-color-scheme: dark)',
  storageKey: 'frontend-integration-docs-theme-v2',
});

function bootTheme(rules) {
  let mode = rules.defaultMode;
  try {
    const stored = globalThis.localStorage.getItem(rules.storageKey);
    if (rules.modes.includes(stored)) mode = stored;
  } catch (_) { /* Storage may be unavailable under file:// or privacy settings. */ }
  let dark = mode === 'dark';
  if (mode === rules.defaultMode) {
    try { dark = Boolean(globalThis.matchMedia(rules.mediaQuery).matches); }
    catch (_) { dark = false; }
  }
  document.documentElement.dataset.themeMode = mode;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

/** Trusted early head script: runs before CSS/body to avoid the wrong first paint. */
export function themeBootSource() {
  const configuration = JSON.stringify(THEME_RULES).replace(/[<>&\u2028\u2029]/g, character => ({ '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029' }[character]));
  return `(${bootTheme.toString()})(${configuration});`;
}
