// Builds the plain transcript saved by "Collect" before the smart trimming exists (milestone M3).

export function formatWhen(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d);
}

// Headings inside a message move down two levels so they never look like message headings.
export function demoteHeadings(markdown) {
  let fence = null;
  return String(markdown).split('\n').map((line) => {
    const f = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) { if (f && f[1][0] === fence[0] && line.trim() === f[1]) fence = null; return line; }
    if (f) { fence = f[1]; return line; }
    const h = line.match(/^(#{1,6})(\s+.*)$/);
    return h ? '#'.repeat(Math.min(6, h[1].length + 2)) + h[2] : line;
  }).join('\n');
}

export function buildRawMarkdown({ title, siteName, createdAt, messages, warnings = [] }) {
  const lines = [
    `# Chat transcript: ${title}`,
    `Source: ${siteName} · ${formatWhen(createdAt)} · ${messages.length} messages (raw, not shortened)`,
    '',
  ];
  for (const w of warnings) lines.push(`Note: ${w}`);
  if (warnings.length) lines.push('');
  for (const m of messages) {
    lines.push(`## ${m.role === 'user' ? 'User' : 'AI'} [#${m.index}]`, '');
    if (m.markdown) lines.push(demoteHeadings(m.markdown), '');
    if (m.attachments && m.attachments.length) {
      lines.push('_Attached: ' + m.attachments.map((a) => (a.label ? `${a.kind} "${a.label}"` : a.kind)).join(', ') + '_', '');
    }
  }
  return lines.join('\n').trim() + '\n';
}
