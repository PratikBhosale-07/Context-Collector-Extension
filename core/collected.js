// Turns what the page script read into the text that is saved and copied.
// The service worker and the tests both use this, so they cannot drift apart.
import { makeTitle } from './title.js';
import { buildRawMarkdown } from './raw-export.js';
import { buildContext, PRESETS } from './trimmer/index.js';

const MAX_MESSAGES = 5000;

// payload: { siteName, title, messages: [{ role, markdown, attachments }], warnings, scope }
// settings: { mode, preset, standingInstructions }
// Returns { title, markdown, mode, quickCheck, scope, messageCount }, or null when there is nothing to build.
export function buildCollected({ payload, settings, now = new Date() }) {
  if (!payload || !Array.isArray(payload.messages) || payload.messages.length === 0) return null;
  const messages = payload.messages.slice(0, MAX_MESSAGES).map((m, i) => ({
    index: i + 1,
    role: m && m.role === 'user' ? 'user' : 'assistant',
    markdown: String((m && m.markdown) || ''),
    attachments: Array.isArray(m && m.attachments)
      ? m.attachments.slice(0, 12).map((a) => ({ kind: a && a.kind === 'file' ? 'file' : 'image', label: String((a && a.label) || '').slice(0, 80) }))
      : [],
  }));
  const siteName = String(payload.siteName || 'Chat').slice(0, 40);
  const warnings = Array.isArray(payload.warnings) ? payload.warnings.slice(0, 5).map((w) => String(w).slice(0, 200)) : [];
  const preset = PRESETS[settings.preset] ? settings.preset : 'balanced';
  const wanted = payload.scope && payload.scope.type === 'from' ? Number(payload.scope.index) : 0;
  const start = messages.some((m) => m.index >= wanted) ? wanted : 0;
  let scope = start > 1 ? { type: 'from', index: start } : { type: 'all' };

  if (settings.mode === 'raw') {
    const kept = start > 1 ? messages.filter((m) => m.index >= start) : messages;
    const title = makeTitle({ siteName, pageTitle: payload.title, messages: kept });
    const note = start > 1 ? [`This transcript starts at message #${start}. Earlier messages are left out.`] : [];
    const markdown = buildRawMarkdown({ title, siteName, createdAt: now.toISOString(), messages: kept, warnings: [...note, ...warnings] });
    return { title, markdown, mode: 'raw', preset, quickCheck: null, scope, messageCount: messages.length };
  }

  // "smart", and for now also the AI modes, which arrive in a later milestone
  const built = buildContext({
    messages, preset, siteName, pageTitle: payload.title, warnings, scope,
    standingInstructions: settings.standingInstructions, createdAt: now.toISOString(),
  });
  scope = built.stats.scope || scope;
  return { title: built.title, markdown: built.markdown, mode: 'smart', preset, quickCheck: built.quickCheck, scope, messageCount: messages.length };
}
