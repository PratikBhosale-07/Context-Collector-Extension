// Gemini (gemini.google.com). Selectors come from public exporter scripts; not yet tested on the live site.
(function () {
  'use strict';
  const kit = globalThis.CC.readerKit;
  const userContent = (el) => [el.querySelector('.query-text') || el];
  const answerContent = (el) => [el.querySelector('.markdown, message-content, .model-response-text') || el];
  kit.register({
    id: 'gemini',
    name: 'Gemini',
    sites: ['gemini'],
    confidence: 'sourced',
    strategies: [
      {
        name: 'conversation-container',
        find: () => {
          const out = [];
          for (const box of document.querySelectorAll('.conversation-container')) {
            const q = box.querySelector('user-query');
            const a = box.querySelector('model-response');
            if (q) out.push({ role: 'user', el: q, contentEls: userContent(q) });
            if (a) out.push({ role: 'assistant', el: a, contentEls: answerContent(a) });
          }
          return out;
        },
      },
      {
        name: 'custom-elements',
        find: () => kit.gather([
          { css: 'user-query', role: 'user', content: userContent },
          { css: 'model-response', role: 'assistant', content: answerContent },
        ]),
      },
    ],
    inputSelectors: ['div.ql-editor'],
    title: () => kit.cleanTitle(document.title, ['Gemini', 'Google Gemini']),
  });
})();
