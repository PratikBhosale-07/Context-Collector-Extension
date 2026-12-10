export function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}

export function formatTokens(n) {
  if (!Number.isFinite(n) || n <= 0) return '0 tokens';
  if (n < 1000) return `about ${n} tokens`;
  return `about ${(n / 1000).toFixed(1)}k tokens`;
}

export function fileNameFor(title, iso) {
  const slug =
    String(title || 'context')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'context';
  const d = new Date(iso);
  const day = Number.isNaN(d.getTime()) ? '' : '-' + d.toISOString().slice(0, 10);
  return `${slug}${day}.md`;
}
