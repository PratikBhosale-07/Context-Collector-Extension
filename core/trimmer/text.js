// Text helpers for the smart trimmer: markdown clean-up, sentence splitting, and
// TF-IDF + TextRank sentence ranking. Everything here is plain JavaScript with no AI.
import { estimateTokens } from '../tokens.js';

const STOP_EN = 'a an the and or but if then else of to in on at by for with from as is are was were be been being it its this that these those i you he she we they me my your our their them his her do does did done have has had not no yes so than too very can could will would shall should may might just also into over under about up down out off more most some any each all there here what which who whom when where why how'.split(' ');
const STOP_HI = 'hai hain tha thi the ka ki ke ko se me mein par aur ya bhi toh to yeh ye woh wo is us isko usko isme kya kaise kyun kyu hum aap tum main mai mera meri mere hamare tumhare apna apni raha rahi rha rhi wala wali hoga hogi karo kro kar kr karna krna'.split(' ');
export const STOP = new Set([...STOP_EN, ...STOP_HI]);

export const wordCount = (text) => (String(text).match(/[\p{L}\p{N}_]+/gu) || []).length;

const ABBREV = /\b(e\.g|i\.e|etc|vs|approx|dr|mr|mrs|ms|fig|no)\./gi;

// Markdown to plain prose for ranking and measuring: code and tables are left out.
export function stripMarkdown(md) {
  return String(md || '')
    .replace(/^\s*(```|~~~)[^\n]*\n[\s\S]*?\n\s*\1\s*$/gm, ' ')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*\|.*\|\s*$/gm, ' ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*([-*+]|\d+[.)])\s+/gm, '')
    .replace(/(\*\*|__|~~)/g, '')
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_]/g, '$1$2')
    .replace(/\[#\d+\]/g, ' ')
    .replace(/[ \t]+/g, ' ');
}

// One sentence per list item or line, and sentences split at . ! ? followed by a space.
export function splitSentences(plain) {
  const out = [];
  for (const rawLine of String(plain).split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const protectedLine = line.replace(ABBREV, (m) => m.replace(/\./g, '\u0000'));
    for (const part of protectedLine.split(/(?<=[.!?])\s+/)) {
      const s = part.replace(/\u0000/g, '.').trim();
      if (s.length >= 3) out.push(s);
    }
  }
  return out;
}

export function tokenize(sentence) {
  return (String(sentence).toLowerCase().match(/[\p{L}\p{N}_]+/gu) || []).filter((t) => t.length > 1 && !STOP.has(t));
}

function vectors(sentences) {
  const docs = sentences.map((s) => tokenize(s));
  const df = new Map();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) || 0) + 1);
  const n = docs.length;
  return docs.map((d) => {
    const tf = new Map();
    for (const t of d) tf.set(t, (tf.get(t) || 0) + 1);
    const v = new Map();
    let norm = 0;
    for (const [t, c] of tf) {
      const w = (1 + Math.log(c)) * (Math.log((n + 1) / ((df.get(t) || 0) + 1)) + 1);
      v.set(t, w);
      norm += w * w;
    }
    return { v, norm: Math.sqrt(norm) };
  });
}

function cosine(a, b) {
  if (!a.norm || !b.norm) return 0;
  const [small, big] = a.v.size < b.v.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [t, w] of small.v) { const o = big.v.get(t); if (o) dot += w * o; }
  return dot / (a.norm * b.norm);
}

// TextRank: sentences that are similar to many other sentences score higher. Scores are 0..1.
export function rankSentences(sentences, { maxSentences = 300 } = {}) {
  const n = Math.min(sentences.length, maxSentences);
  const scores = new Array(sentences.length).fill(0);
  if (n === 0) return scores;
  const vecs = vectors(sentences.slice(0, n));
  const w = Array.from({ length: n }, () => new Float64Array(n));
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const c = cosine(vecs[i], vecs[j]);
      if (c > 0.05) { w[i][j] = c; w[j][i] = c; out[i] += c; out[j] += c; }
    }
  }
  let rank = new Float64Array(n).fill(1 / n);
  for (let iter = 0; iter < 25; iter++) {
    const next = new Float64Array(n).fill(0.15 / n);
    for (let j = 0; j < n; j++) {
      if (!out[j]) continue;
      for (let i = 0; i < n; i++) if (w[j][i]) next[i] += (0.85 * rank[j] * w[j][i]) / out[j];
    }
    rank = next;
  }
  const max = Math.max(...rank) || 1;
  for (let i = 0; i < n; i++) scores[i] = rank[i] / max;
  return scores;
}

export function jaccard(a, b) {
  const A = new Set(tokenize(a));
  const B = new Set(tokenize(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

export function clip(text, maxChars) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (t.length <= maxChars) return t;
  const cut = t.slice(0, maxChars);
  const space = cut.lastIndexOf(' ');
  return (space > maxChars * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:(-]+$/, '') + '…';
}

export const tokensOf = estimateTokens;
