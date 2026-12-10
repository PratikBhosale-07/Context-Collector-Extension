// Perplexity (perplexity.ai). Only partly sourced from a public exporter script;
// Perplexity changes its page often. The generic reader is the fallback.
(function () {
  'use strict';
  const kit = globalThis.CC.readerKit;
  kit.register({
    id: 'perplexity',
    name: 'Perplexity',
    sites: ['perplexity'],
    confidence: 'partial',
    strategies: [
      {
        name: 'query-and-prose',
        find: () => kit.gather([
          { css: '.whitespace-pre-line.text-pretty.break-words', role: (el) => (el.closest('[contenteditable="true"]') ? null : 'user') },
          { css: '[data-testid="answer"], .prose.text-pretty', role: 'assistant' },
        ]),
      },
    ],
    title: () => kit.cleanTitle(document.title, ['Perplexity']),
  });
})();
