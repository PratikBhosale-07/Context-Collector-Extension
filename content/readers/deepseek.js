// DeepSeek (chat.deepseek.com). Only partly sourced: the user-message class is a
// generated name that DeepSeek may change. The generic reader is the fallback.
(function () {
  'use strict';
  const kit = globalThis.CC.readerKit;
  const listKey = (el) => {
    const item = el.closest('[data-virtual-list-item-key]');
    return item ? item.getAttribute('data-virtual-list-item-key') : undefined;
  };
  kit.register({
    id: 'deepseek',
    name: 'DeepSeek',
    sites: ['deepseek'],
    confidence: 'partial',
    mergeConsecutive: true, // thinking and answer blocks of one reply become one message
    strategies: [
      {
        name: 'ds-classes',
        find: () => kit.gather([
          { css: 'div.fbb737a4', role: 'user', key: listKey },
          { css: '.ds-markdown', role: 'assistant', key: listKey },
        ]),
      },
    ],
    title: () => kit.cleanTitle(document.title, ['DeepSeek']),
  });
})();
