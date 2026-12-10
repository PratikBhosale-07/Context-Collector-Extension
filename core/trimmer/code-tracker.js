// Keeps the latest version of each piece of code and notes which earlier versions it replaced.
import { extractCodeBlocks } from './blocks.js';

const IDENT = /[A-Za-z_][A-Za-z0-9_]{2,}/g;
const idSet = (text) => new Set(text.match(IDENT) || []);

function overlap(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

// Code that is long enough to be "the work" rather than a one-line example.
export function collectCode(messages, { minLines = 6 } = {}) {
  const found = [];
  for (const m of messages) {
    for (const b of extractCodeBlocks(m.markdown)) {
      const nonEmpty = b.text.split('\n').filter((l) => l.trim()).length;
      if (nonEmpty < minLines) continue;
      found.push({ msg: m.index, role: m.role, lang: b.lang, text: b.text, lines: nonEmpty, ids: idSet(b.text) });
    }
  }
  return found;
}

const COMPLETE = /\b(main\s*\(|def\s+\w+|class\s+\w+|function\s+\w+|#include|import\s+\w+|public static void)\b/;

// Returns up to `count` pieces of code, each as { block, replaced: [message numbers] }.
export function latestVersions(blocks, count) {
  const groups = [];
  for (const b of blocks) {
    const g = groups.find((x) => (!x.latest.lang || !b.lang || x.latest.lang === b.lang) && overlap(x.latest.ids, b.ids) >= 0.5);
    if (g) { g.replaced.push(g.latest.msg); g.latest = b; } else groups.push({ latest: b, replaced: [] });
  }
  const last = Math.max(1, ...blocks.map((b) => b.msg));
  const scored = groups.map((g) => ({
    ...g,
    score: (g.latest.msg / last) * 2 + Math.log(1 + g.latest.lines) + (COMPLETE.test(g.latest.text) ? 1 : 0),
  }));
  return scored.sort((a, b) => b.score - a.score).slice(0, count).sort((a, b) => a.latest.msg - b.latest.msg).map((g) => ({ block: g.latest, replaced: g.replaced }));
}
