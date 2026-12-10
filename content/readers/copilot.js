// Microsoft Copilot (copilot.microsoft.com). Only partly sourced from an exporter
// script written in 2025; Copilot may have changed since. The generic reader is the fallback.
(function () {
  'use strict';
  const kit = globalThis.CC.readerKit;
  kit.register({
    id: 'copilot',
    name: 'Copilot',
    sites: ['copilot'],
    confidence: 'partial',
    strategies: [
      {
        name: 'data-content',
        find: () => kit.gather([
          { css: '[data-content="user-message"]', role: 'user' },
          { css: '[data-content="ai-message"]', role: 'assistant' },
        ]),
      },
    ],
    title: () => kit.cleanTitle(document.title, ['Copilot', 'Microsoft Copilot']),
  });
})();
