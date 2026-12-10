import { EN } from './patterns-en.js';
import { HINGLISH, HINGLISH_WORDS } from './patterns-hinglish.js';
import { tokenize } from './text.js';

const hits = (list, s) => list.reduce((n, re) => n + (re.test(s) ? 1 : 0), 0);

// How strongly a sentence looks like each kind of statement (0 means not at all).
export function classify(sentence) {
  const s = String(sentence);
  return {
    decision: hits(EN.decision, s) + hits(HINGLISH.decision, s),
    constraint: hits(EN.constraint, s) + hits(HINGLISH.constraint, s),
    rejected: hits(EN.rejected, s) + hits(HINGLISH.rejected, s),
    request: hits(EN.request, s) + hits(HINGLISH.request, s),
    reason: hits(EN.reason, s) + hits(HINGLISH.reason, s) > 0,
    question: /\?\s*$/.test(s),
  };
}

// Is the text English, Hinglish, or Hindi in Devanagari script?
export function detectLanguage(text) {
  const t = String(text || '');
  const tokens = (t.toLowerCase().match(/[a-z]+/g) || []);
  const hinglishWords = tokens.filter((w) => HINGLISH_WORDS.has(w)).length;
  const ratio = tokens.length ? hinglishWords / tokens.length : 0;
  const devanagari = (t.match(/[\u0900-\u097F]/g) || []).length > 20;
  return { hinglish: ratio >= 0.07 && hinglishWords >= 4, devanagari, ratio: Math.round(ratio * 1000) / 1000 };
}

export const looksTrivial = (text) => tokenize(text).length < 2 || /^(ok|okay|yes|no|thanks|thank you|hi|hello|hey|continue|go on|next|haan|han|theek hai|thik hai|accha|acha)\b[.!\s]*$/i.test(String(text).trim());
