const themeRules = docData.themeRules;
let currentThemeMode = themeRules.defaultMode;
let themeMedia = null;
let removeThemeListener = null;

function validThemeMode(mode) {
  return themeRules.modes.includes(mode) ? mode : themeRules.defaultMode;
}
function readThemeMode() {
  try { return validThemeMode(globalThis.localStorage.getItem(themeRules.storageKey)); }
  catch (_) { return themeRules.defaultMode; }
}
function applyEffectiveTheme() {
  let dark = currentThemeMode === 'dark';
  if (currentThemeMode === themeRules.defaultMode) {
    try { dark = Boolean(themeMedia?.matches); }
    catch (_) { dark = false; }
  }
  document.documentElement.dataset.themeMode = currentThemeMode;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelectorAll('select[data-action="theme"]').forEach(select => { select.value = currentThemeMode; });
}
function updateThemeMode(mode, persist) {
  currentThemeMode = validThemeMode(mode);
  if (removeThemeListener) { removeThemeListener(); removeThemeListener = null; }
  themeMedia = null;
  if (currentThemeMode === themeRules.defaultMode) {
    try { themeMedia = globalThis.matchMedia(themeRules.mediaQuery); }
    catch (_) { themeMedia = null; }
    if (themeMedia) {
      const media = themeMedia;
      const change = () => { if (currentThemeMode === themeRules.defaultMode) applyEffectiveTheme(); };
      try {
        if (typeof media.addEventListener === 'function') {
          media.addEventListener('change', change);
          removeThemeListener = () => { try { media.removeEventListener('change', change); } catch (_) {} };
        } else if (typeof media.addListener === 'function') {
          media.addListener(change);
          removeThemeListener = () => { try { media.removeListener(change); } catch (_) {} };
        }
      } catch (_) { /* The effective mode still works if live updates are unsupported. */ }
    }
  }
  applyEffectiveTheme();
  if (persist) {
    try { globalThis.localStorage.setItem(themeRules.storageKey, currentThemeMode); }
    catch (_) { /* Theme remains usable even when preferences cannot be persisted. */ }
  }
}
function setThemeMode(mode) {
  updateThemeMode(mode, true);
}
function initializeTheme() {
  const initialMode = document.documentElement.dataset.themeMode;
  updateThemeMode(themeRules.modes.includes(initialMode) ? initialMode : readThemeMode(), false);
}
