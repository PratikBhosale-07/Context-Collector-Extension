// Shortening and layout helpers.
import { estimateTokens } from '../tokens.js';
import { splitUnits, sections, withoutCode } from './blocks.js';
import { splitSentences, stripMarkdown, clip } from './text.js';

const OMITTED = '[... shortened ...]';

// Keeps the start and the end of a message and drops the middle. Code blocks are never
// cut in the middle of a fence, and a closing question at the end is kept.
export function truncateMarkdown(md, maxTokens, { tail = 0.3 } = {}) {
  const text = String(md || '').trim();
  if (estimateTokens(text) <= maxTokens) return { text, shortened: false };
  const maxChars = Math.max(80, maxTokens * 4);
  const headBudget = Math.floor(maxChars * (1 - tail));
  const tailBudget = Math.floor(maxChars * tail);
  const units = splitUnits(text);

  const shrinkUnit = (u, budget, fromEnd) => {
    if (u.text.length <= budget) return u.text;
    if (u.type === 'code') {
      const lines = u.text.split('\n');
      const open = lines[0];
      const close = /^\s*(`{3,}|~{3,})\s*$/.test(lines[lines.length - 1]) ? lines[lines.length - 1] : '```';
      const body = lines.slice(1, /^\s*(`{3,}|~{3,})\s*$/.test(lines[lines.length - 1]) ? -1 : undefined);
      const keep = [];
      let used = open.length;
      for (const line of fromEnd ? [...body].reverse() : body) { if (used + line.length + 1 > budget) break; keep.push(line); used += line.length + 1; }
      if (fromEnd) keep.reverse();
      return [open, ...(fromEnd ? ['...'] : []), ...keep, ...(fromEnd ? [] : ['...']), close].join('\n');
    }
    const cut = fromEnd ? u.text.slice(-budget) : u.text.slice(0, budget);
    return fromEnd ? '…' + cut.replace(/^\S*\s/, '') : cut.replace(/\s\S*$/, '') + '…';
  };

  const head = [];
  let used = 0;
  let i = 0;
  for (; i < units.length; i++) {
    const room = headBudget - used;
    if (room <= 40) break;
    if (units[i].text.length > room) { head.push(shrinkUnit(units[i], room, false)); i++; break; }
    head.push(units[i].text);
    used += units[i].text.length + 2;
  }
  const tailParts = [];
  used = 0;
  let j = units.length - 1;
  for (; j >= i; j--) {
    const room = tailBudget - used;
    if (room <= 40) break;
    if (units[j].text.length > room) { tailParts.unshift(shrinkUnit(units[j], room, true)); j--; break; }
    tailParts.unshift(units[j].text);
    used += units[j].text.length + 2;
  }
  const middleDropped = j >= i;
  const parts = [...head, ...(middleDropped || tailParts.length ? [OMITTED] : []), ...tailParts];
  return { text: parts.join('\n\n'), shortened: true };
}

// Keeps whole lines of code up to a limit, with a note about what was left out.
export function truncateCode(code, maxLines) {
  const lines = String(code).split('\n');
  if (lines.length <= maxLines) return { text: code, omitted: 0 };
  const head = Math.ceil(maxLines * 0.7);
  const tail = Math.max(0, maxLines - head);
  const omitted = lines.length - head - tail;
  return { text: [...lines.slice(0, head), `// ... ${omitted} lines left out ...`, ...lines.slice(lines.length - tail)].join('\n'), omitted };
}

export const fenceFor = (code) => '`'.repeat(Math.max(3, (String(code).match(/`+/g) || ['']).reduce((m, r) => Math.max(m, r.length), 0) + 1));

export const bullets = (items) => items.map((t) => `- ${t}`).join('\n');
export const quote = (md) => String(md).split('\n').map((l) => `> ${l}`).join('\n');

// For a long reply made of many headed sections: keeps every heading with its first
// sentence, and the last section in more detail, so nothing important is missing from the
// outline. Returns null when the reply has too few headings for this to make sense.
export function outlineMarkdown(md, maxTokens) {
  const parts = sections(md);
  const headed = parts.filter((x) => x.heading);
  if (headed.length < 4) return null;
  const budgetChars = Math.max(160, maxTokens * 4);
  const perSection = Math.max(50, Math.floor((budgetChars * 0.7) / headed.length) - 30);
  const lines = [];
  let intro = parts[0] && !parts[0].heading ? parts[0].body : '';
  if (intro) lines.push(clip(splitSentences(stripMarkdown(withoutCode(intro))).slice(0, 2).join(' '), Math.min(260, perSection * 2)));
  headed.forEach((x, i) => {
    const isLast = i === headed.length - 1;
    const sentences = splitSentences(stripMarkdown(withoutCode(x.body)));
    const first = isLast ? sentences.slice(-3).join(' ') : sentences.slice(0, 1).join(' ');
    lines.push(`${'#'.repeat(Math.min(6, x.heading.level))} ${clip(x.heading.text, 70)}${first ? '\n' + clip(first, isLast ? Math.floor(budgetChars * 0.25) : perSection) : ''}`);
  });
  return { text: lines.join('\n\n'), shortened: true };
}
