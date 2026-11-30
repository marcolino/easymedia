'use strict';

function applyAppearance(theme) {
  document.documentElement.dataset.theme = ['dark', 'light', 'system'].includes(theme) ? theme : 'system';
}

window.easyTV.onAppearanceChanged(applyAppearance);
window.easyTV.getPreferences().then(prefs => applyAppearance(prefs.theme)).catch(() => applyAppearance('system'));
