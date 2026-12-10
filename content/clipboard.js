// Copies text to the clipboard from the chat page.
(function () {
  'use strict';
  const CC = (globalThis.CC = globalThis.CC || {});

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch { /* fall back below */ }
    const previous = document.activeElement;
    try {
      const box = document.createElement('textarea');
      box.value = text;
      box.setAttribute('readonly', '');
      box.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(box);
      box.select();
      const ok = document.execCommand('copy');
      box.remove();
      return ok;
    } catch {
      return false;
    } finally {
      if (previous && previous.focus) previous.focus();
    }
  }

  CC.clipboard = { copy };
})();
