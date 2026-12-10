// Reads a whole chat, including older messages that load only when you scroll up
// and messages that the site removes from the page when they scroll out of view.
(function () {
  'use strict';
  const CC = (globalThis.CC = globalThis.CC || {});
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const MAX_MS = 90000;

  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }

  function signature(entry) {
    if (entry.key) return 'k:' + entry.key;
    const t = (entry.el.textContent || '').trim();
    return `${entry.role}:${t.length}:${hash(t.slice(0, 120) + '|' + t.slice(-120))}`;
  }

  function findScroller(el) {
    for (let p = el && el.parentElement; p; p = p.parentElement) {
      const overflow = getComputedStyle(p).overflowY;
      if (/(auto|scroll|overlay)/.test(overflow) && p.scrollHeight > p.clientHeight + 8) return p;
    }
    return document.scrollingElement || document.documentElement;
  }

  function describeScroller(el) {
    return el ? `${CC.readerKit.describe(el)} (height ${el.scrollHeight}, visible ${el.clientHeight})` : 'none';
  }

  // Adds the part of `snap` that is new to `list`. Both are in page order.
  function stitch(list, snap) {
    if (!snap.length) return [];
    if (!list.length) { list.push(...snap); return snap; }
    const sigs = list.map((m) => m.sig);
    const snapSigs = snap.map((m) => m.sig);
    const joined = '\u0001' + sigs.join('\u0001') + '\u0001';
    if (joined.includes('\u0001' + snapSigs.join('\u0001') + '\u0001')) return []; // already have all of it
    for (let k = Math.min(list.length, snap.length); k >= 1; k--) {
      let same = true;
      for (let i = 0; i < k; i++) if (list[list.length - k + i].sig !== snap[i].sig) { same = false; break; }
      if (same) { const add = snap.slice(k); list.push(...add); return add; }
    }
    list.push(...snap); // no overlap: something may have been skipped
    return Object.assign([...snap], { gap: true });
  }

  function attachmentsOf(entry) {
    const found = [];
    for (const img of entry.el.querySelectorAll('img')) {
      const w = img.naturalWidth || img.width || 0;
      if (w && w < 48) continue;
      const alt = (img.getAttribute('alt') || '').trim();
      let name = alt;
      if (!name) { try { name = decodeURIComponent(new URL(img.src, location.href).pathname.split('/').pop() || ''); } catch { name = ''; } }
      found.push({ kind: 'image', label: name.slice(0, 80) });
    }
    for (const chip of entry.el.querySelectorAll('[data-testid*="file" i], [data-testid*="attachment" i]')) {
      const label = (chip.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80);
      if (label) found.push({ kind: 'file', label });
    }
    return found.slice(0, 12);
  }

  function convert(entry) {
    const els = entry.contentEls && entry.contentEls.length ? entry.contentEls : [entry.el];
    return els.map((el) => CC.markdown.toMarkdown(el)).filter(Boolean).join('\n\n');
  }

  // Reads the chat now, scrolling as needed. Resolves with
  // { ok, messages: [{ index, role, markdown, attachments }], warnings, readerId, strategy, title }.
  async function readChat({ siteId, onProgress } = {}) {
    const progress = (n) => { try { onProgress && onProgress(Math.max(0, Math.min(100, Math.round(n)))); } catch { /* ignore */ } };
    const warnings = [];
    const started = Date.now();
    const first = CC.readerKit.readNow(siteId);
    if (!first.messages.length) {
      return { ok: false, error: 'no-messages', messages: [], warnings, readerId: first.reader && first.reader.id, strategy: null, title: '' };
    }

    const reader = first.reader;
    const makeSnap = () => {
      const r = CC.readerKit.readNow(siteId);
      return r.messages.map((m) => ({ ...m, sig: signature(m) }));
    };

    const list = [];
    const records = []; // converted messages, same order as list
    const take = (added) => {
      for (const entry of added) {
        records.push({ role: entry.role, markdown: convert(entry), attachments: attachmentsOf(entry), sig: entry.sig });
      }
    };

    const scroller = findScroller(first.messages[0].el);
    const savedTop = scroller.scrollTop;
    const savedBehavior = scroller.style.scrollBehavior;
    scroller.style.scrollBehavior = 'auto';
    const jump = (y) => { scroller.scrollTop = y; };

    try {
      // 1. Go to the top until no older messages appear.
      let stable = 0;
      let lastHeight = -1;
      let lastCount = -1;
      for (let round = 0; round < 30 && stable < 2; round++) {
        jump(0);
        await sleep(350);
        const count = CC.readerKit.readNow(siteId).messages.length;
        stable = scroller.scrollHeight === lastHeight && count === lastCount ? stable + 1 : 0;
        lastHeight = scroller.scrollHeight;
        lastCount = count;
        progress(Math.min(10, round * 2));
        if (Date.now() - started > MAX_MS) { warnings.push('Loading older messages took too long, so the start of the chat may be missing.'); break; }
      }

      // 2. If the whole chat is on the page at once, one look is enough.
      const top = makeSnap();
      jump(scroller.scrollHeight);
      await sleep(300);
      const bottom = makeSnap();
      const wholeChatOnPage = top.length > 0 && bottom.some((m) => m.sig === top[0].sig) && bottom.length >= top.length;
      if (wholeChatOnPage) {
        take(stitch(list, bottom));
      } else {
        // 3. The site drops messages that scroll out of view: walk down and collect as we go.
        jump(0);
        await sleep(250);
        const step = Math.max(200, Math.floor(scroller.clientHeight * 0.8));
        let y = 0;
        for (let steps = 0; steps < 800; steps++) {
          const added = stitch(list, makeSnap());
          if (added.gap) warnings.push('Some messages may have been skipped while scrolling.');
          take(added);
          const atEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
          progress(10 + (90 * (scroller.scrollTop + scroller.clientHeight)) / Math.max(1, scroller.scrollHeight));
          if (atEnd) break;
          if (Date.now() - started > MAX_MS) { warnings.push('Reading stopped early because it took too long. The end of the chat may be missing.'); break; }
          y += step;
          jump(y);
          await sleep(160);
        }
        take(stitch(list, makeSnap()));
      }
    } finally {
      jump(savedTop);
      scroller.style.scrollBehavior = savedBehavior;
    }

    progress(100);
    const messages = records
      .map((r, i) => ({ index: i + 1, ...r }))
      .filter((m) => m.markdown || m.attachments.length);
    messages.forEach((m, i) => { m.index = i + 1; });
    let title = '';
    try { title = (reader && reader.title && reader.title()) || ''; } catch { title = ''; }
    return { ok: true, messages, warnings, readerId: reader && reader.id, strategy: first.strategy, title };
  }

  const previewOf = (entry, max = 90) => {
    const t = (entry.el.textContent || '').replace(/\s+/g, ' ').trim();
    return t.length > max ? t.slice(0, max).replace(/\s\S*$/, '') + '…' : t;
  };

  // The messages on the page right now, each with its signature and its neighbours' signatures.
  function currentEntries(siteId) {
    const list = CC.readerKit.readNow(siteId).messages.map((m) => ({ ...m, sig: signature(m) }));
    list.forEach((m, i) => { m.prevSig = i ? list[i - 1].sig : ''; m.nextSig = i < list.length - 1 ? list[i + 1].sig : ''; });
    return list;
  }

  // How far down the chat a message sits (0 to 1), measured against the last message on the page.
  // It only breaks ties between identical messages.
  function positionRatio(el, list) {
    const sc = findScroller(el);
    const wholePage = sc === document.scrollingElement || sc === document.documentElement || sc === document.body;
    const top = wholePage ? 0 : sc.getBoundingClientRect().top;
    const y = (node, edge) => node.getBoundingClientRect()[edge] - top + sc.scrollTop;
    const last = list && list.length ? y(list[list.length - 1].el, 'bottom') : sc.scrollHeight;
    return Math.max(0, Math.min(1, Math.round((y(el, 'top') / Math.max(1, last)) * 1000) / 1000));
  }

  // What is remembered about a picked message (no message text beyond a short preview).
  const descriptorOf = (entry, list) => ({ sig: entry.sig, prevSig: entry.prevSig, nextSig: entry.nextSig, role: entry.role, preview: previewOf(entry), at: positionRatio(entry.el, list) });

  // Finds the picked message in a list. If the same text appears more than once,
  // the neighbouring messages decide which one it is.
  // With `full` (the whole chat is in the list), the position in the chat breaks any remaining tie.
  function matchIndex(list, target, { full = false } = {}) {
    let hits = [];
    list.forEach((m, i) => { if (m.sig === target.sig) hits.push(i); });
    if (hits.length <= 1) return hits.length ? hits[0] : -1;
    const around = hits.filter((i) => (list[i].prevSig || (i ? list[i - 1].sig : '')) === target.prevSig && (list[i].nextSig || (i < list.length - 1 ? list[i + 1].sig : '')) === target.nextSig);
    if (around.length) hits = around;
    if (hits.length > 1 && full && typeof target.at === 'number') {
      const span = Math.max(1, list.length - 1);
      hits = [hits.reduce((best, i) => (Math.abs(i / span - target.at) < Math.abs(best / span - target.at) ? i : best), hits[0])];
    }
    return hits[0];
  }

  // After reading the whole chat: the number (index) of the picked message, or 0 if it is not there.
  function resolve(messages, target) {
    const i = matchIndex(messages.map((m, k) => ({ sig: m.sig, prevSig: k ? messages[k - 1].sig : '', nextSig: k < messages.length - 1 ? messages[k + 1].sig : '' })), target, { full: true });
    return i === -1 ? 0 : messages[i].index;
  }

  // Finds the picked message's element. If the site has removed it from the page, scrolls
  // through the chat until it appears. Resolves with { entry } or null.
  async function locate(siteId, target) {
    let list = currentEntries(siteId);
    let at = matchIndex(list, target);
    if (at !== -1) return { entry: list[at] };
    if (!list.length) return null;
    const scroller = findScroller(list[0].el);
    const savedTop = scroller.scrollTop;
    const savedBehavior = scroller.style.scrollBehavior;
    scroller.style.scrollBehavior = 'auto';
    try {
      scroller.scrollTop = 0;
      await sleep(300);
      const step = Math.max(200, Math.floor(scroller.clientHeight * 0.8));
      for (let y = 0, n = 0; n < 800; n++) {
        list = currentEntries(siteId);
        at = matchIndex(list, target);
        if (at !== -1) return { entry: list[at] };
        if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) break;
        y += step;
        scroller.scrollTop = y;
        await sleep(140);
      }
      scroller.scrollTop = savedTop;
      return null;
    } finally {
      scroller.style.scrollBehavior = savedBehavior;
    }
  }

  CC.collector = { readChat, findScroller, describeScroller, signature, stitch, currentEntries, descriptorOf, previewOf, matchIndex, resolve, locate };
})();
