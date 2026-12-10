// Recognises and reads a Context Collector brief that was pasted into a new chat, so a
// second handover builds on it instead of shortening a shortened text again.

export const isBrief = (md) => /^#\s*Context:/m.test(md) && /^##\s*How to respond/im.test(md);

const clean = (line) => line.replace(/\s*\[#\d+(?:-\d+)?\]/g, '').replace(/^\s*[-*]\s+/, '').trim();

// Returns { title, sections: { 'goal': [lines], ... } } with message numbers removed,
// because those numbers belonged to the earlier chat.
export function parseBrief(md) {
  const sections = {};
  let current = null;
  let title = '';
  let fence = false;
  for (const raw of String(md).split('\n')) {
    if (/^\s*(```|~~~)/.test(raw)) fence = !fence;
    if (!fence) {
      const t = raw.match(/^#\s*Context:\s*(.*)$/);
      if (t) { title = t[1].trim(); continue; }
      const h = raw.match(/^##\s+(.*?)\s*$/);
      if (h) { current = h[1].toLowerCase().replace(/\s*\(.*\)\s*$/, ''); sections[current] = []; continue; }
    }
    if (current && raw.trim()) sections[current].push(fence ? raw : clean(raw));
  }
  return { title, sections };
}
