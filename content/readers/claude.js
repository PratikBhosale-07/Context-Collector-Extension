// Claude (claude.ai). Selectors come from public exporter scripts; not yet tested on the live site.
(function () {
  'use strict';
  const kit = globalThis.CC.readerKit;
  kit.register({
    id: 'claude',
    name: 'Claude',
    sites: ['claude'],
    confidence: 'sourced',
    strategies: [
      {
        name: 'testid',
        find: () => kit.gather([
          { css: '[data-testid="user-message"]', role: 'user' },
          { css: '.font-claude-response, [data-testid="assistant-message"]', role: 'assistant' },
        ]),
      },
      {
        name: 'standard-markdown',
        find: () => kit.gather([
          { css: '[data-testid="user-message"]', role: 'user' },
          { css: '.standard-markdown', role: 'assistant' },
        ]),
      },
    ],
    mergeConsecutive: false,
    title: () => kit.cleanTitle(document.title, ['Claude']),
  });
})();
