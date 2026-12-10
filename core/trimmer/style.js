// Describes how the AI has been answering, from measurements, so the next AI can match it.
import { stripMarkdown, wordCount } from './text.js';
import { headingLines, extractCodeBlocks, countTables, countBullets, paragraphs } from './blocks.js';
import { truncateMarkdown } from './render.js';

const median = (nums) => {
  const s = [...nums].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};
const share = (list, test) => (list.length ? list.filter(test).length / list.length : 0);
const SERIES = /^(step|part|problem|concept|stage|phase|section|chapter|question|case|option|day)\s*(\d+|[A-Z])\b\s*([:\-—–.)])?/i;

export function analyzeStyle(aiMessages, language = {}) {
  const msgs = aiMessages.filter((m) => m.markdown);
  if (!msgs.length) return { lines: [], facts: null };
  const plain = msgs.map((m) => stripMarkdown(m.markdown));
  const words = plain.map(wordCount);
  const med = median(words);
  const text = plain.join('\n');
  const total = Math.max(1, wordCount(text));
  const headings = msgs.map((m) => headingLines(m.markdown));
  const facts = {
    count: msgs.length,
    medianWords: med,
    headings: share(msgs, (m, i) => headings[i].length >= 1),
    bullets: share(msgs, (m) => countBullets(m.markdown) >= 3),
    tables: share(msgs, (m) => countTables(m.markdown) >= 1),
    code: share(msgs, (m) => extractCodeBlocks(m.markdown).length >= 1),
    bold: share(msgs, (m) => /\*\*[^*]+\*\*/.test(m.markdown)),
    examples: share(plain, (t) => /\b(for example|for instance|e\.g\.|such as|suppose)\b/i.test(t)),
    analogies: share(plain, (t) => /\b(think of|imagine|just like|like a|similar to|analogy)\b/i.test(t)),
    endsWithPrompt: share(msgs, (m) => {
      const ps = paragraphs(m.markdown);
      const lastTwo = ps.slice(-2).join(' ');
      return /\?\s*$/.test(lastTwo) || /\b(try|predict|let me know|share|tell me|your turn|can you)\b/i.test(lastTwo);
    }),
    exclaim: share(plain, (t) => /!/.test(t)),
    you: ((text.match(/\byou(r|rs)?\b/gi) || []).length / total) * 100,
    contractions: ((text.match(/\b\w+'(s|t|re|ve|ll|d|m)\b/gi) || []).length / total) * 100,
  };

  // The most common "Step N"-style heading pattern, with one real example.
  const series = new Map();
  msgs.forEach((m, i) => headings[i].forEach((h) => {
    const mm = h.text.match(SERIES);
    if (mm) { const key = mm[1].toLowerCase(); const e = series.get(key) || { n: 0, example: h.text }; e.n++; e.example = h.text; series.set(key, e); }
  }));
  const topSeries = [...series.values()].sort((a, b) => b.n - a.n)[0];

  const lines = [];
  const size = med < 120 ? 'short' : med < 350 ? 'medium-length' : 'long';
  lines.push(`Replies are ${size}, about ${med} words.`);
  const parts = [];
  if (facts.headings >= 0.5) parts.push('headings');
  if (facts.bullets >= 0.5) parts.push('bullet lists');
  if (facts.tables >= 0.3) parts.push('tables');
  if (facts.code >= 0.3) parts.push('code blocks');
  if (facts.bold >= 0.5) parts.push('bold key terms');
  if (parts.length) lines.push(`Uses ${parts.join(', ')}.`);
  if (topSeries && topSeries.n >= 3) lines.push(`Section headings follow one pattern, for example "${topSeries.example}".`);
  const tone = [];
  if (facts.you >= 1.5) tone.push('speaks to you directly');
  tone.push(facts.contractions >= 0.8 ? 'casual (uses contractions)' : 'formal (few contractions)');
  if (facts.exclaim >= 0.4) tone.push('friendly, with exclamation marks');
  lines.push(`Tone: ${tone.join(', ')}.`);
  const teach = [];
  if (facts.examples >= 0.5) teach.push('gives small examples');
  if (facts.analogies >= 0.25) teach.push('uses everyday analogies');
  if (facts.endsWithPrompt >= 0.4) teach.push('usually ends by asking a question or giving something to try');
  if (teach.length) lines.push(`Approach: ${teach.join(', ')}.`);
  if (language.hinglish) lines.push('Language: a mix of Hindi in English letters (Hinglish) and English. Keep the same mix.');
  else if (language.devanagari) lines.push('Language: includes Hindi in Devanagari script. Keep the same language.');
  return { lines, facts };
}

// Picks AI replies that look typical (near the median length, with structure) to show as samples.
export function pickSamples(aiMessages, count, words) {
  if (count <= 0) return [];
  const msgs = aiMessages.filter((m) => wordCount(stripMarkdown(m.markdown)) >= 25);
  if (!msgs.length) return [];
  const med = median(msgs.map((m) => wordCount(stripMarkdown(m.markdown))));
  const scored = msgs.map((m) => {
    const w = wordCount(stripMarkdown(m.markdown));
    const structure = headingLines(m.markdown).length || countBullets(m.markdown) ? 0.3 : 0;
    return { m, score: -Math.abs(w - med) / Math.max(1, med) + structure + (m.index / 1000) };
  });
  return scored.sort((a, b) => b.score - a.score).slice(0, count).sort((a, b) => a.m.index - b.m.index).map(({ m }) => ({
    index: m.index,
    excerpt: truncateMarkdown(m.markdown, Math.ceil((words * 4) / 3), { tail: 0 }).text,
  }));
}
