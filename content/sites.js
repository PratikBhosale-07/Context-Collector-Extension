// Knows which AI chat site the page belongs to.
// Addresses are checked again when each site's reader is built (milestone M2).
(function () {
  'use strict';
  const SITES = [
    { id: 'claude', name: 'Claude', hosts: ['claude.ai'] },
    { id: 'chatgpt', name: 'ChatGPT', hosts: ['chatgpt.com', 'chat.openai.com'] },
    { id: 'gemini', name: 'Gemini', hosts: ['gemini.google.com'] },
    { id: 'grok', name: 'Grok', hosts: ['grok.com'] },
    { id: 'deepseek', name: 'DeepSeek', hosts: ['chat.deepseek.com'] },
    { id: 'perplexity', name: 'Perplexity', hosts: ['www.perplexity.ai', 'perplexity.ai'] },
    { id: 'copilot', name: 'Copilot', hosts: ['copilot.microsoft.com', 'copilot.com', 'www.copilot.com'] },
  ];

  function detectSite(hostname = location.hostname) {
    return SITES.find((site) => site.hosts.includes(hostname)) || null;
  }

  const CC = (globalThis.CC = globalThis.CC || {});
  CC.sites = { SITES, detectSite };
})();
