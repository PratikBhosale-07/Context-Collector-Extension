// Finds the structure inside a message's Markdown: code blocks, headings, paragraphs.

// Splits Markdown into lines tagged as inside or outside a code fence.
function scan(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let fence = null;
  for (const line of lines) {
    const m = line.match(/^\s*(`{3,}|~{3,})\s*([^\s`]*)/);
    if (fence) {
      const closes = m && m[1][0] === fence.ch && m[1].length >= fence.len && line.trim() === m[1];
      out.push({ line, code: true, fenceLine: closes });
      if (closes) fence = null;
    } else if (m) {
      fence = { ch: m[1][0], len: m[1].length, lang: (m[2] || '').toLowerCase() };
      out.push({ line, code: true, fenceLine: true, lang: fence.lang });
    } else {
      out.push({ line, code: false });
    }
  }
  return out;
}

export function extractCodeBlocks(md) {
  const blocks = [];
  let current = null;
  for (const l of scan(md)) {
    if (l.code && l.fenceLine && !current) { current = { lang: l.lang || '', lines: [] }; continue; }
    if (current && l.code && l.fenceLine) { blocks.push({ lang: current.lang, text: current.lines.join('\n') }); current = null; continue; }
    if (current) current.lines.push(l.line);
  }
  if (current) blocks.push({ lang: current.lang, text: current.lines.join('\n') });
  return blocks;
}

// The Markdown with every code block removed.
export function withoutCode(md) {
  return scan(md).filter((l) => !l.code).map((l) => l.line).join('\n');
}

export function headingLines(md) {
  const found = [];
  for (const l of scan(md)) {
    if (l.code) continue;
    const m = l.line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (m) found.push({ level: m[1].length, text: m[2].replace(/[*_`]/g, '').trim() });
  }
  return found;
}

// Paragraphs outside code, split at blank lines.
export function paragraphs(md) {
  return withoutCode(md).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
}

export const countTables = (md) => scan(md).filter((l) => !l.code && /^\s*\|\s*:?-{2,}/.test(l.line)).length;
export const countBullets = (md) => scan(md).filter((l) => !l.code && /^\s*([-*+]|\d+[.)])\s+/.test(l.line)).length;

// Splits Markdown into units that must not be cut in half: a whole code block, or one
// paragraph (text up to the next blank line).
export function splitUnits(md) {
  const units = [];
  let text = [];
  let code = null;
  const flush = () => { if (text.length) { units.push({ type: 'text', text: text.join('\n') }); text = []; } };
  for (const l of scan(md)) {
    if (l.code) {
      if (!code) { flush(); code = []; }
      code.push(l.line);
      if (l.fenceLine && code.length > 1) { units.push({ type: 'code', text: code.join('\n') }); code = null; }
    } else if (!l.line.trim()) {
      flush();
    } else {
      text.push(l.line);
    }
  }
  flush();
  if (code) units.push({ type: 'code', text: code.join('\n') + '\n```' });
  return units;
}

// Splits Markdown at headings (outside code): [{ heading: { level, text } | null, body }].
export function sections(md) {
  const out = [{ heading: null, lines: [] }];
  for (const l of scan(md)) {
    const m = !l.code && l.line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (m) out.push({ heading: { level: m[1].length, text: m[2].replace(/[*_`]/g, '').trim() }, lines: [] });
    else out[out.length - 1].lines.push(l.line);
  }
  return out.map((x) => ({ heading: x.heading, body: x.lines.join('\n').trim() })).filter((x) => x.heading || x.body);
}
