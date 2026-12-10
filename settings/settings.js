import { getSettings, updateSettings, clearHistory, resetEverything } from '../shared/storage.js';

const $ = (id) => document.getElementById(id);
let settings;
let savedTimer = 0;
let armed = null;

function saved(text = 'Saved.') {
  const note = $('saved');
  note.textContent = text;
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => { note.textContent = 'Changes save automatically.'; }, 2500);
}

function fill() {
  for (const input of document.querySelectorAll('input[name="theme"]')) input.checked = input.value === settings.theme;
  for (const input of document.querySelectorAll('input[name="preset"]')) input.checked = input.value === settings.preset;
  for (const input of document.querySelectorAll('input[name="avatar"]')) input.checked = input.value === settings.avatar;
  $('showFloating').checked = settings.showFloating;
  $('quickCheck').checked = settings.quickCheck;
  $('mode').value = settings.mode;
  // Do not overwrite the text while the person is still typing in it.
  if (document.activeElement !== $('standing')) $('standing').value = settings.standingInstructions;
}

async function save(patch) {
  settings = await updateSettings(patch);
  saved();
}

// A destructive button asks for a second click before it does anything.
function confirmTwice(button, idleLabel, action) {
  button.addEventListener('click', async () => {
    if (armed !== button) {
      armed = button;
      button.textContent = 'Click again to confirm';
      setTimeout(() => { if (armed === button) { armed = null; button.textContent = idleLabel; } }, 4000);
      return;
    }
    armed = null;
    button.textContent = idleLabel;
    await action();
  });
}

async function init() {
  settings = await getSettings();
  fill();

  for (const name of ['theme', 'preset', 'avatar']) {
    for (const input of document.querySelectorAll(`input[name="${name}"]`)) {
      input.addEventListener('change', () => save({ [name]: input.value }));
    }
  }
  $('showFloating').addEventListener('change', (event) => save({ showFloating: event.target.checked }));
  $('quickCheck').addEventListener('change', (event) => save({ quickCheck: event.target.checked }));
  $('mode').addEventListener('change', (event) => save({ mode: event.target.value }));

  let standingTimer = 0;
  $('standing').addEventListener('input', (event) => {
    clearTimeout(standingTimer);
    const value = event.target.value;
    standingTimer = setTimeout(() => save({ standingInstructions: value }), 500);
  });

  confirmTwice($('clear-history'), 'Clear history', async () => { await clearHistory(); saved('History cleared.'); });
  confirmTwice($('reset-all'), 'Reset settings and history', async () => {
    await resetEverything();
    settings = await getSettings();
    fill();
    saved('Everything was reset.');
  });

  $('about').textContent = `Context Collector version ${chrome.runtime.getManifest().version}`;

  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area === 'local') { settings = await getSettings(); fill(); }
  });
}

init();
