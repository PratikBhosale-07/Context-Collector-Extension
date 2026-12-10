// Finds the chat box of the page. Used by the site check now and by Dump later.
(function () {
  'use strict';
  const CC = (globalThis.CC = globalThis.CC || {});

  function usable(el) {
    if (!el || el.closest('#cc-context-collector-root')) return false;
    if (el.disabled || el.readOnly || el.getAttribute('aria-disabled') === 'true') return false;
    const r = el.getBoundingClientRect();
    if (r.width < 120 || r.height < 18) return false;
    const style = getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none';
  }

  // Returns { el, how } or null.
  function find(reader) {
    for (const css of (reader && reader.inputSelectors) || []) {
      for (const el of document.querySelectorAll(css)) {
        if (usable(el)) return { el, how: `site selector ${css}` };
      }
    }
    const candidates = [...document.querySelectorAll('textarea, [contenteditable="true"], [contenteditable=""], [role="textbox"]')].filter(usable);
    if (!candidates.length) return null;
    // The chat box is normally the widest editable area nearest the bottom of the window.
    candidates.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return rb.bottom - ra.bottom || rb.width - ra.width;
    });
    return { el: candidates[0], how: 'generic search' };
  }

  CC.inputFinder = { find };
})();
