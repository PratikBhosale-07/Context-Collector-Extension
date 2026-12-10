// All saved data lives in chrome.storage.local, on this device only.
import { addEntry, renameEntry, deleteEntry } from '../core/history.js';

const SETTINGS_KEY = 'cc.settings';
const HISTORY_KEY = 'cc.history';

export const DEFAULT_SETTINGS = Object.freeze({
  theme: 'clean', // 'clean' | 'site'
  avatar: 'button', // 'button' (the pet is added in a later milestone)
  showFloating: true,
  mode: 'smart', // 'raw' | 'smart' | 'ai' | 'combined'
  preset: 'balanced', // 'compact' | 'balanced' | 'detailed'
  quickCheck: true,
  standingInstructions: '',
});

const ALLOWED = {
  theme: ['clean', 'site'],
  avatar: ['button'],
  mode: ['raw', 'smart', 'ai', 'combined'],
  preset: ['compact', 'balanced', 'detailed'],
};

function cleanSettings(raw) {
  const s = { ...DEFAULT_SETTINGS, ...(raw && typeof raw === 'object' ? raw : {}) };
  for (const [key, allowed] of Object.entries(ALLOWED)) {
    if (!allowed.includes(s[key])) s[key] = DEFAULT_SETTINGS[key];
  }
  s.showFloating = s.showFloating !== false;
  s.quickCheck = s.quickCheck !== false;
  s.standingInstructions =
    typeof s.standingInstructions === 'string' ? s.standingInstructions.slice(0, 2000) : '';
  return s;
}

export async function getSettings() {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  return cleanSettings(stored[SETTINGS_KEY]);
}

export async function updateSettings(patch) {
  const next = cleanSettings({ ...(await getSettings()), ...patch });
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

export async function getHistory() {
  const stored = await chrome.storage.local.get(HISTORY_KEY);
  const list = stored[HISTORY_KEY];
  if (!Array.isArray(list)) return [];
  return list.filter((e) => e && typeof e.id === 'string' && typeof e.markdown === 'string');
}

async function saveHistory(list) {
  await chrome.storage.local.set({ [HISTORY_KEY]: list });
  return list;
}

export async function addHistoryEntry(entry) {
  return saveHistory(addEntry(await getHistory(), entry));
}

export async function renameHistoryEntry(id, title) {
  return saveHistory(renameEntry(await getHistory(), id, title));
}

export async function deleteHistoryEntry(id) {
  return saveHistory(deleteEntry(await getHistory(), id));
}

export async function clearHistory() {
  return saveHistory([]);
}

export async function resetEverything() {
  await chrome.storage.local.remove([SETTINGS_KEY, HISTORY_KEY]);
}
