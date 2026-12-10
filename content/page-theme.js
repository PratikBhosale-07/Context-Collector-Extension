// Reads the colors of the chat page so "Match the AI site" can borrow them.
(function () {
  'use strict';
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  // Converts any CSS color the browser understands into red, green, blue, alpha.
  function toRgba(css) {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
  }

  const luma = (c) => (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
  const css = (c) => `rgb(${c.r}, ${c.g}, ${c.b})`;

  function readPageColors() {
    const start = document.body || document.documentElement;
    let bg = null;
    for (let el = start; el && !bg; el = el.parentElement) {
      const c = toRgba(getComputedStyle(el).backgroundColor);
      if (c.a >= 0.5) bg = c;
    }
    if (!bg) {
      const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      bg = dark ? { r: 24, g: 24, b: 28, a: 1 } : { r: 255, g: 255, b: 255, a: 1 };
    }
    let fg = toRgba(getComputedStyle(start).color);
    // If the text color is missing or too close to the background, pick a readable one.
    if (fg.a < 0.5 || Math.abs(luma(bg) - luma(fg)) < 0.4) {
      fg = luma(bg) > 0.5 ? { r: 20, g: 22, b: 30, a: 1 } : { r: 240, g: 241, b: 245, a: 1 };
    }
    return { bg: css(bg), fg: css(fg), dark: luma(bg) < 0.5 };
  }

  const CC = (globalThis.CC = globalThis.CC || {});
  CC.pageTheme = { readPageColors };
})();
