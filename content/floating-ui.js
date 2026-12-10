// The floating button and its menu. Everything lives inside a Shadow DOM so the
// chat site's own styles cannot change it. Page text is never inserted as HTML.
(function () {
  'use strict';
  const CC = (globalThis.CC = globalThis.CC || {});
  const HOST_ID = 'cc-context-collector-root';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const ICONS = {
    fab: ['M14 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8', 'M8 9h3', 'M8 13h2', 'M12 12h9', 'M17 8l4 4-4 4'],
    collect: ['M12 16V4', 'M8 8l4-4 4 4', 'M4 20h16'],
    pick: ['M12 3v4', 'M12 17v4', 'M3 12h4', 'M17 12h4', 'M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0'],
    dump: ['M12 4v10', 'M8 10l4 4 4-4', 'M4 17h16v3H4z'],
    panel: ['M4 5h16v14H4z', 'M14 5v14'],
    settings: ['M4 7h10', 'M18 7h2', 'M4 17h2', 'M10 17h10', 'M16 5v4', 'M8 15v4'],
  };

  const MENU = [
    { id: 'collect-all', label: 'Collect whole chat', icon: 'collect' },
    { id: 'collect-from', label: 'Collect from a message', icon: 'pick' },
    { id: 'dump', label: 'Dump into this chat', icon: 'dump' },
    { id: 'sep' },
    { id: 'panel', label: 'Open side panel', icon: 'panel' },
    { id: 'settings', label: 'Settings', icon: 'settings' },
  ];

  const NOT_YET = {
    dump: 'Dumping into the chat box is not built yet. It arrives in milestone M5.',
  };

  const CSS = `
    :host {
      --bg: #ffffff; --fg: #15192b; --accent: #3355e6; --accent-fg: #ffffff;
      --muted: color-mix(in srgb, var(--fg) 58%, var(--bg));
      --line: color-mix(in srgb, var(--fg) 14%, var(--bg));
    }
    @media (prefers-color-scheme: dark) {
      :host(:not([data-theme="site"])) { --bg: #1d2030; --fg: #eceef6; --accent: #8fa6ff; --accent-fg: #10142a; }
    }
    :host([data-theme="site"]) {
      --bg: var(--site-bg, #ffffff); --fg: var(--site-fg, #15192b);
      --accent: var(--fg); --accent-fg: var(--bg);
    }
    @media print { :host { display: none !important; } }
    .wrap { display: flex; flex-direction: column; align-items: flex-end; gap: 10px; font-family: "Segoe UI Variable", "Segoe UI", system-ui, -apple-system, Roboto, sans-serif; font-size: 14px; line-height: 1.4; }
    .fab {
      width: 52px; height: 52px; border: 0; border-radius: 16px; cursor: pointer;
      display: grid; place-items: center; background: var(--accent); color: var(--accent-fg);
      box-shadow: 0 6px 18px rgb(0 0 0 / .28); transition: transform .15s ease;
    }
    .fab:hover { transform: translateY(-1px); }
    .fab:focus-visible, .item:focus-visible { outline: 3px solid color-mix(in srgb, var(--accent) 55%, transparent); outline-offset: 2px; }
    .menu {
      min-width: 244px; padding: 6px; border-radius: 14px; background: var(--bg); color: var(--fg);
      border: 1px solid var(--line); box-shadow: 0 14px 36px rgb(0 0 0 / .24);
    }
    .menu[hidden], .toast[hidden] { display: none; }
    .head { display: flex; justify-content: space-between; align-items: baseline; gap: 14px; padding: 8px 10px 6px; }
    .head strong { font-weight: 600; }
    .head span { color: var(--muted); font-size: 12px; }
    .item {
      display: flex; align-items: center; gap: 10px; width: 100%; padding: 9px 10px; border: 0; border-radius: 9px;
      background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer;
    }
    .item:hover, .item:focus-visible { background: color-mix(in srgb, var(--fg) 8%, var(--bg)); }
    .item svg { flex: none; opacity: .85; }
    .sep { height: 1px; margin: 6px 4px; background: var(--line); }
    .toast {
      max-width: 290px; padding: 9px 12px; border-radius: 10px; font-size: 13px;
      background: var(--fg); color: var(--bg); box-shadow: 0 8px 22px rgb(0 0 0 / .25);
    }
    @media (prefers-reduced-motion: reduce) { .fab { transition: none; } }
  `;

  let host = null;
  let els = {};
  let settings = null;
  let site = null;
  let toastTimer = 0;
  let themeTimer = 0;
  let themeObserver = null;
  let lastColors = '';

  function alive() {
    try { return !!(chrome.runtime && chrome.runtime.id); } catch { return false; }
  }

  async function send(message) {
    if (!alive()) return null;
    try { return await chrome.runtime.sendMessage(message); } catch { return null; }
  }

  function svg(paths, size) {
    const s = document.createElementNS(SVG_NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('width', String(size));
    s.setAttribute('height', String(size));
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '2');
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true');
    for (const d of paths) {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      s.appendChild(p);
    }
    return s;
  }

  function el(tag, attrs, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    for (const kid of kids) node.append(kid);
    return node;
  }

  function build() {
    host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'all: initial; position: fixed; right: 20px; bottom: 96px; z-index: 2147483646;';
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = CSS;

    const toast = el('div', { class: 'toast', role: 'status', 'aria-live': 'polite', hidden: '' });
    const menu = el('div', { class: 'menu', role: 'menu', 'aria-label': 'Context Collector', hidden: '' });
    menu.append(
      el('div', { class: 'head' }, el('strong', {}, site ? site.name : 'AI chat'), el('span', {}, 'Context Collector'))
    );
    for (const item of MENU) {
      if (item.id === 'sep') { menu.append(el('div', { class: 'sep', role: 'separator' })); continue; }
      const btn = el('button', { class: 'item', type: 'button', role: 'menuitem', 'data-id': item.id });
      btn.append(svg(ICONS[item.icon], 18), document.createTextNode(item.label));
      btn.addEventListener('click', () => runAction(item.id));
      menu.append(btn);
    }

    const fab = el('button', {
      class: 'fab', type: 'button', 'aria-label': 'Context Collector',
      'aria-haspopup': 'menu', 'aria-expanded': 'false',
    });
    fab.append(svg(ICONS.fab, 24));
    fab.addEventListener('click', () => (menu.hidden ? openMenu() : closeMenu()));
    menu.addEventListener('keydown', onMenuKey);

    shadow.append(style, el('div', { class: 'wrap' }, toast, menu, fab));
    els = { toast, menu, fab };
    document.documentElement.appendChild(host);
  }

  function removeHost() {
    if (themeObserver) { themeObserver.disconnect(); themeObserver = null; }
    clearTimeout(themeTimer);
    if (host) { host.remove(); host = null; els = {}; }
  }

  function openMenu() {
    els.menu.hidden = false;
    els.fab.setAttribute('aria-expanded', 'true');
    const first = els.menu.querySelector('.item');
    if (first) first.focus();
  }

  function closeMenu() {
    if (!els.menu || els.menu.hidden) return;
    els.menu.hidden = true;
    els.fab.setAttribute('aria-expanded', 'false');
  }

  function onMenuKey(event) {
    const items = [...els.menu.querySelectorAll('.item')];
    const at = items.indexOf(host.shadowRoot.activeElement);
    if (event.key === 'ArrowDown') { items[(at + 1) % items.length].focus(); event.preventDefault(); }
    else if (event.key === 'ArrowUp') { items[(at - 1 + items.length) % items.length].focus(); event.preventDefault(); }
  }

  function toast(text, options = {}) {
    if (!els.toast) return;
    els.toast.textContent = text;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    if (!options.sticky) toastTimer = setTimeout(() => { if (els.toast) els.toast.hidden = true; }, options.long ? 9000 : 4500);
  }

  async function collectWhole() {
    if (CC.actions.isBusy()) { toast('Already reading this chat.'); return; }
    toast('Reading the chat. The page will scroll for a moment…', { sticky: true });
    const out = await CC.actions.runCollect({ onProgress: (pct) => toast(`Reading the chat… ${pct}%`, { sticky: true }) });
    toast(out.text, { long: true });
  }

  async function runAction(id) {
    closeMenu();
    if (id === 'panel') {
      const reply = await send({ type: 'cc:openSidePanel' });
      if (!reply || !reply.ok) toast('Click the Context Collector icon in the browser toolbar to open the side panel.');
    } else if (id === 'settings') {
      const reply = await send({ type: 'cc:openSettings' });
      if (!reply || !reply.ok) toast('Could not open settings. Open them from the side panel instead.');
    } else if (id === 'collect-all') {
      await collectWhole();
    } else if (id === 'collect-from') {
      CC.selection.start();
    } else {
      toast(NOT_YET[id]);
    }
  }

  // "Match the AI site": copy the page's colors onto the button, and keep them
  // current when the site switches between light and dark.
  function updateSiteColors() {
    if (!host || !settings || settings.theme !== 'site') return;
    const colors = CC.pageTheme.readPageColors();
    const key = colors.bg + '|' + colors.fg;
    if (key === lastColors) return;
    lastColors = key;
    host.style.setProperty('--site-bg', colors.bg);
    host.style.setProperty('--site-fg', colors.fg);
  }

  function scheduleThemeUpdate() {
    clearTimeout(themeTimer);
    themeTimer = setTimeout(updateSiteColors, 250);
  }

  function applyTheme() {
    if (settings.theme === 'site') {
      host.dataset.theme = 'site';
      lastColors = '';
      updateSiteColors();
      if (!themeObserver) {
        themeObserver = new MutationObserver(scheduleThemeUpdate);
        const options = { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-mode', 'data-color-mode', 'data-bs-theme'] };
        themeObserver.observe(document.documentElement, options);
        if (document.body) themeObserver.observe(document.body, options);
      }
    } else {
      delete host.dataset.theme;
      host.style.removeProperty('--site-bg');
      host.style.removeProperty('--site-fg');
      if (themeObserver) { themeObserver.disconnect(); themeObserver = null; }
    }
  }

  function render() {
    if (!alive()) { removeHost(); return; }
    if (!settings || settings.showFloating === false) { removeHost(); return; }
    if (!host) build();
    applyTheme();
  }

  async function refreshSettings() {
    const reply = await send({ type: 'cc:getSettings' });
    if (reply && reply.ok) settings = reply.settings;
    render();
  }

  function onStorageChanged(changes, area) {
    if (area === 'local') refreshSettings();
  }

  function onDocumentClick(event) {
    if (host && !event.composedPath().includes(host)) closeMenu();
  }

  function onDocumentKey(event) {
    if (event.key === 'Escape' && els.menu && !els.menu.hidden) {
      closeMenu();
      els.fab.focus();
    }
  }

  function start(detectedSite) {
    site = detectedSite;
    chrome.storage.onChanged.addListener(onStorageChanged);
    document.addEventListener('click', onDocumentClick, true);
    document.addEventListener('keydown', onDocumentKey, true);
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', scheduleThemeUpdate);
    refreshSettings();
  }

  CC.ui = { start };
})();
