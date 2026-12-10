// Fallback reader for any chat page (including Grok, which has no sourced selectors yet).
// It only trusts clear markers in the page's own attributes. If none exist it finds nothing,
// rather than guessing who wrote what.
(function () {
  'use strict';
  const kit = globalThis.CC.readerKit;

  const USER = /\b(user|human|me|you|query|prompt)\b/i;
  const AI = /\b(assistant|ai|bot|model|response|answer|grok|gpt)\b/i;
  function roleFromValue(value) {
    const v = String(value || '');
    if (USER.test(v) && !AI.test(v)) return 'user';
    if (AI.test(v)) return 'assistant';
    return null;
  }

  kit.register({
    id: 'generic',
    name: 'Generic reader',
    sites: ['*'],
    confidence: 'generic',
    strategies: [
      {
        name: 'role-attributes',
        find: () => kit.gather([
          { css: '[data-message-author-role], [data-author-role], [data-role], [data-sender], [data-author]', role: (el) =>
            roleFromValue(el.getAttribute('data-message-author-role') || el.getAttribute('data-author-role') || el.getAttribute('data-role') || el.getAttribute('data-sender') || el.getAttribute('data-author')) },
        ]),
      },
      {
        name: 'names-in-attributes',
        find: () => kit.gather([
          { css: '[data-testid*="user-message" i], [data-testid*="human-message" i], [class*="user-message" i], [class*="human-message" i], [class*="userMessage"]', role: 'user' },
          { css: '[data-testid*="assistant-message" i], [data-testid*="ai-message" i], [data-testid*="bot-message" i], [class*="assistant-message" i], [class*="ai-message" i], [class*="bot-message" i], [class*="model-response" i], [class*="assistantMessage"]', role: 'assistant' },
        ]),
      },
    ],
    title: () => kit.cleanTitle(document.title, []),
  });
})();
