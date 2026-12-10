// Picking the message to start from: double-click a message on the page, or choose it in
// the side panel list. The message gets a highlight so you can see what is selected.
// Everything is drawn in its own Shadow DOM and never changes the chat page's content.
(function () {
  'use strict';
  const CC = (globalThis.CC = globalThis.CC || {});
  const HOST_ID = 'cc-selection-root';
  const FLOATING_ID = 'cc-context-collector-root';

  const CSS = `
    .box { position: fixed; box-sizing: border-box; display: none; border-radius: 10px; pointer-events: none; }
    .hover { border: 2px dashed rgb(51 85 230 / .75); background: rgb(51 85 230 / .05); }
    .picked { border: 3px solid #3355e6; background: rgb(51 85 230 / .09); }
    .tag {
      position: absolute; top: 0; left: 10px; transform: translateY(-85%); padding: 2px 9px; border-radius: 999px;
      background: #3355e6; color: #fff; font: 600 12px/1.4 "Segoe UI Variable", "Segoe UI", system-ui, -apple-system, Roboto, sans-serif;
    }
    .box[data-flip] .tag { top: 6px; transform: none; }
    .bar {
      position: fixed; top: 12px; left: 50%; transform: translateX(-50%); display: none; align-items: center; gap: 12px;
      width: max-content; max-width: min(720px, 92vw); padding: 10px 12px 10px 16px; border-radius: 14px;
      background: #15192b; color: #fff; box-shadow: 0 10px 30px rgb(0 0 0 / .35); pointer-events: none;
      font: 14px/1.35 "Segoe UI Variable", "Segoe UI", system-ui, -apple-system, Roboto, sans-serif;
    }
    .text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    button { pointer-events: auto; font: inherit; padding: 6px 12px; border-radius: 9px; cursor: pointer; border: 1px solid rgb(255 255 255 / .4); background: transparent; color: #fff; }
    button.primary { background: #fff; color: #15192b; border-color: #fff; font-weight: 600; }
    button[hidden] { display: none; }
    button:focus-visible { outline: 3px solid rgb(143 166 255 / .9); outline-offset: 2px; }
  `;

  let host = null;
  let els = {};
  let picking = false;
  let selected = null; // { desc, el }
  let busy = false;
  let status = '';
  let flash = '';
  let flashTimer = 0;
  let cache = { at: 0, list: [] };
  let hoverEl = null;
  let raf = 0;
  let relocateAt = 0;
  let moveAt = 0;
  let poll = 0;
  let listening = false;

  const siteId = () => { const s = CC.sites.detectSite(); return s ? s.id : undefined; };

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }

  function ensureHost() {
    if (host && host.isConnected) return;
    host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'all: initial; position: fixed; left: 0; top: 0; z-index: 2147483645; pointer-events: none;';
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    const hover = el('div', 'box hover');
    const picked = el('div', 'box picked');
    const hoverTag = el('span', 'tag', 'Double-click to start here');
    const pickedTag = el('span', 'tag', 'Start here');
    hover.append(hoverTag);
    picked.append(pickedTag);
    const text = el('div', 'text');
    text.setAttribute('role', 'status');
    const go = el('button', 'primary', 'Collect from here');
    const again = el('button', '', 'Pick another');
    const cancelButton = el('button', '', 'Cancel');
    go.type = again.type = cancelButton.type = 'button';
    go.addEventListener('click', confirm);
    again.addEventListener('click', () => { selected = null; hoverEl = null; render(); draw(); notify(); });
    cancelButton.addEventListener('click', cancel);
    const bar = el('div', 'bar');
    bar.append(text, Object.assign(el('div', 'actions'), {}));
    bar.querySelector('.actions').append(go, again, cancelButton);
    shadow.append(style, hover, picked, bar);
    els = { hover, picked, bar, text, go, again, cancel: cancelButton };
    document.documentElement.appendChild(host);
  }

  // ---------- messages on the page ----------

  function entries(force) {
    const now = performance.now();
    if (force || now - cache.at > 350) cache = { at: now, list: CC.collector.currentEntries(siteId()) };
    return cache.list;
  }

  function entryFor(target) {
    let best = null;
    for (const e of entries()) {
      if (e.el.contains(target) && (!best || best.el.contains(e.el))) best = e;
    }
    return best;
  }

  const ownUi = (event) => {
    const path = event.composedPath ? event.composedPath() : [];
    const floating = document.getElementById(FLOATING_ID);
    return path.includes(host) || (floating && path.includes(floating));
  };

  // ---------- drawing ----------

  function rectOf(node) {
    const r = node.getBoundingClientRect();
    const top = Math.max(0, r.top);
    const left = Math.max(0, r.left);
    const bottom = Math.min(window.innerHeight, r.bottom);
    const right = Math.min(window.innerWidth, r.right);
    return right > left && bottom > top ? { top, left, width: right - left, height: bottom - top } : null;
  }

  function place(box, node) {
    const r = node && node.isConnected ? rectOf(node) : null;
    if (!r) { box.style.display = 'none'; return; }
    box.style.display = 'block';
    box.style.top = r.top + 'px';
    box.style.left = r.left + 'px';
    box.style.width = r.width + 'px';
    box.style.height = r.height + 'px';
    box.toggleAttribute('data-flip', r.top < 26); // no room above: put the label inside
  }

  // The site may remove a message from the page and add it back later: find it again by its signature.
  function relocate() {
    const now = performance.now();
    if (now - relocateAt < 400 || !selected) return;
    relocateAt = now;
    const list = CC.collector.currentEntries(siteId());
    const at = CC.collector.matchIndex(list, selected.desc);
    if (at !== -1) selected.el = list[at].el;
  }

  function draw() {
    if (!host) return;
    if (selected && (!selected.el || !selected.el.isConnected)) relocate();
    place(els.picked, selected && selected.el);
    const showHover = picking && hoverEl && !(selected && selected.el === hoverEl);
    place(els.hover, showHover ? hoverEl : null);
  }

  function scheduleDraw() {
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); });
  }

  function render() {
    if (!host) return;
    const visible = picking || status || flash;
    els.bar.style.display = visible ? 'flex' : 'none';
    const who = selected && selected.desc.role === 'user' ? 'your' : "the AI's";
    els.text.textContent = flash || status || (selected
      ? `Starting from ${who} message: “${selected.desc.preview}”`
      : 'Double-click the message you want to start from. Press Esc to cancel.');
    const choosing = picking && !status && !flash;
    els.go.hidden = !(choosing && selected);
    els.again.hidden = !(choosing && selected);
    els.cancel.hidden = busy || !!status;
  }

  function say(text) {
    flash = text;
    render();
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { flash = ''; render(); }, 2600);
  }

  // ---------- events ----------

  function onMouseDown(event) {
    // Stops the browser selecting a word when you double-click a message.
    if (picking && event.detail > 1 && !ownUi(event)) event.preventDefault();
  }

  function onDblClick(event) {
    if (!picking || busy || ownUi(event)) return;
    const entry = entryFor(event.target);
    if (!entry) { say('That is not a message. Double-click on the text of a message.'); return; }
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    try { window.getSelection().removeAllRanges(); } catch { /* ignore */ }
    selected = { desc: CC.collector.descriptorOf(entry, entries()), el: entry.el };
    hoverEl = null;
    render();
    draw();
    notify();
  }

  function onMove(event) {
    if (!picking || busy) return;
    const now = performance.now();
    if (now - moveAt < 90) return;
    moveAt = now;
    if (ownUi(event)) { hoverEl = null; draw(); return; }
    const entry = entryFor(event.target);
    hoverEl = entry ? entry.el : null;
    draw();
  }

  function onKey(event) {
    if (event.key === 'Escape' && picking && !busy) { event.stopPropagation(); cancel(); }
  }

  function listen(on) {
    if (on === listening) return;
    listening = on;
    const method = on ? 'addEventListener' : 'removeEventListener';
    document[method]('mousedown', onMouseDown, true);
    document[method]('dblclick', onDblClick, true);
    document[method]('mousemove', onMove, { capture: true, passive: true });
    document[method]('keydown', onKey, true);
    window[method]('scroll', scheduleDraw, { capture: true, passive: true });
    window[method]('resize', scheduleDraw);
    clearInterval(poll);
    if (on) poll = setInterval(scheduleDraw, 800);
  }

  function notify() {
    try { chrome.runtime.sendMessage({ type: 'cc:selectionChanged', picking, selection: selected ? selected.desc : null }).catch(() => {}); } catch { /* extension was reloaded */ }
  }

  // ---------- actions ----------

  async function confirm() {
    if (!selected || busy) return;
    busy = true;
    status = 'Reading the chat. The page will scroll for a moment…';
    render();
    const out = await CC.actions.runCollect({
      scope: selected.desc,
      onProgress: (pct) => { status = `Reading the chat… ${pct}%`; render(); },
    });
    busy = false;
    picking = false;
    status = out.text;
    render();
    notify();
    setTimeout(() => { if (!busy && !picking) clearAll(); }, 9000);
  }

  function clearAll() {
    picking = false;
    busy = false;
    selected = null;
    hoverEl = null;
    status = '';
    flash = '';
    if (host) { render(); draw(); }
    listen(false);
    notify();
  }

  function start() {
    if (busy) return;
    ensureHost();
    picking = true;
    status = '';
    listen(true);
    entries(true);
    render();
    draw();
    notify();
  }

  function cancel() { clearAll(); }

  // Picks a message chosen in the side panel list: finds it on the page, scrolls to it and highlights it.
  async function set(desc) {
    if (!desc) { clearAll(); return false; }
    ensureHost();
    selected = { desc, el: null };
    listen(true);
    render();
    notify();
    const found = await CC.collector.locate(siteId(), desc);
    if (!found || !selected || selected.desc !== desc) return !!found;
    selected.el = found.entry.el;
    found.entry.el.scrollIntoView({ block: 'center', behavior: 'auto' });
    render();
    draw();
    scheduleDraw();
    return true;
  }

  CC.selection = { start, cancel, set, state: () => ({ picking, selection: selected ? selected.desc : null }) };
})();
