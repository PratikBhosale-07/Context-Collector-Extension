// Pure history logic (no browser APIs) so it can be tested in Node.
import { estimateTokens } from './tokens.js';

export const MAX_HISTORY = 10;
const MAX_TITLE = 120;

export function makeId(now = new Date()) {
  return now.getTime().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

export function cleanTitle(title) {
  return String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);
}

export function makeEntry({ title, site = '', mode = 'smart', preset = 'balanced', markdown = '', now = new Date(), id } = {}) {
  return {
    id: id ?? makeId(now),
    title: cleanTitle(title) || 'Untitled context',
    site: String(site ?? ''),
    mode,
    preset,
    createdAt: now.toISOString(),
    tokens: estimateTokens(markdown),
    markdown: String(markdown ?? ''),
  };
}

// Newest first. Keeps at most `max` entries; the oldest are dropped.
export function addEntry(list, entry, max = MAX_HISTORY) {
  return [entry, ...list.filter((e) => e.id !== entry.id)].slice(0, max);
}

export function renameEntry(list, id, title) {
  const next = cleanTitle(title);
  if (!next) return list;
  return list.map((e) => (e.id === id ? { ...e, title: next } : e));
}

export function deleteEntry(list, id) {
  return list.filter((e) => e.id !== id);
}
