// ChatGPT (chatgpt.com). Selectors come from public exporter scripts; not yet tested on the live site.
(function () {
  'use strict';
  const kit = globalThis.CC.readerKit;
  const roleOf = (el) => {
    const r = el.getAttribute('data-message-author-role');
    return r === 'user' || r === 'assistant' ? r : null;
  };
  kit.register({
    id: 'chatgpt',
    name: 'ChatGPT',
    sites: ['chatgpt'],
    confidence: 'sourced',
    strategies: [
      {
        name: 'author-role',
        find: () => kit.gather([{
          css: '[data-message-author-role]',
          role: roleOf,
          key: (el) => el.getAttribute('data-message-id') || undefined,
          content: (el) => {
            const inner = el.getAttribute('data-message-author-role') === 'user'
              ? el.querySelector('.whitespace-pre-wrap')
              : el.querySelector('.markdown, [data-message-content]');
            return [inner || el];
          },
        }]),
      },
      {
        name: 'turn-section',
        find: () => kit.gather([{
          css: 'section[data-turn]',
          role: (el) => (el.getAttribute('data-turn') === 'user' || el.getAttribute('data-turn') === 'assistant' ? el.getAttribute('data-turn') : null),
        }]),
      },
    ],
    inputSelectors: ['#prompt-textarea', 'textarea[name="prompt-textarea"]'],
    title: () => kit.cleanTitle(document.title, ['ChatGPT']),
  });
})();
