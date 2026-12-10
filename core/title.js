// Makes a readable title for a saved context, with no AI.
const GENERIC = new Set(['chatgpt', 'claude', 'gemini', 'google gemini', 'grok', 'deepseek', 'perplexity', 'copilot', 'microsoft copilot', 'new chat', 'untitled']);

export function topicFrom(text, max = 60) {
  const line = String(text || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
  const t = line.replace(/[`*_#>[\]]/g, '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return (space > 30 ? cut.slice(0, space) : cut).replace(/[.,;:!?-]+$/, '') + '…';
}

// Uses the page's own chat title when it has one, otherwise the first thing you asked.
export function makeTitle({ siteName = 'Chat', pageTitle = '', messages = [] } = {}) {
  const page = String(pageTitle || '').trim();
  const useful = page && !GENERIC.has(page.toLowerCase());
  const firstUser = messages.find((m) => m.role === 'user' && m.markdown);
  const topic = useful ? topicFrom(page) : topicFrom(firstUser && firstUser.markdown);
  return topic ? `${siteName}: ${topic}` : `${siteName} chat`;
}
