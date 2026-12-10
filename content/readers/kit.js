// Shared tools for the site readers. A reader knows how to find the messages of
// one AI site. Each reader lists "strategies" (ways of finding messages) and the
// first one that finds something wins, so a site redesign often only breaks one.
(function () {
  'use strict';
  const CC = (globalThis.CC = globalThis.CC || {});
  const readers = [];

  // reader = { id, name, sites: ['claude'], confidence, strategies: [{ name, find() }],
  //            mergeConsecutive?, inputSelectors?, title?() }
  // A found message = { role: 'user' | 'assistant', el, contentEls?, key? }
  function register(reader) { readers.push(reader); }

  function byDomOrder(a, b) {
    if (a.el === b.el) return 0;
    return a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  }

  // Removes messages that sit inside another message of the same kind.
  function dropNested(list) {
    return list.filter((m) => !list.some((o) => o !== m && o.role === m.role && o.el !== m.el && o.el.contains(m.el)));
  }

  // Finds elements for several selectors at once, in page order.
  // selectors: [{ css, role, key?(el), content?(el) }]
  function gather(selectors, root = document) {
    const found = [];
    for (const s of selectors) {
      for (const el of root.querySelectorAll(s.css)) {
        if (el.closest('#cc-context-collector-root')) continue;
        const role = typeof s.role === 'function' ? s.role(el) : s.role;
        if (!role) continue;
        found.push({
          role,
          el,
          key: s.key ? s.key(el) : undefined,
          contentEls: s.content ? s.content(el) : undefined,
        });
      }
    }
    return dropNested(found.sort(byDomOrder));
  }

  function merge(list) {
    const out = [];
    for (const m of list) {
      const last = out[out.length - 1];
      if (last && last.role === m.role) {
        last.contentEls = [...(last.contentEls || [last.el]), ...(m.contentEls || [m.el])];
      } else {
        out.push({ ...m, contentEls: m.contentEls || [m.el] });
      }
    }
    return out;
  }

  function runStrategies(reader) {
    for (const strategy of reader.strategies || []) {
      let found = [];
      try { found = strategy.find(document) || []; } catch { found = []; }
      if (found.length) {
        const list = reader.mergeConsecutive ? merge(found) : found;
        return { reader, strategy: strategy.name, messages: list };
      }
    }
    return { reader, strategy: null, messages: [] };
  }

  function forSite(siteId) {
    return readers.find((r) => r.sites.includes(siteId)) || null;
  }

  // Tries the site's own reader first, then the generic one.
  function readNow(siteId) {
    const generic = readers.find((r) => r.sites.includes('*'));
    const tried = [forSite(siteId), generic].filter(Boolean);
    for (const reader of tried) {
      const result = runStrategies(reader);
      if (result.messages.length) return result;
    }
    return { reader: tried[0] || null, strategy: null, messages: [] };
  }

  // Short, text-free description of an element, for the site check report.
  function describe(el) {
    if (!el) return 'none';
    const tag = el.localName.toLowerCase();
    const attrs = [...el.attributes]
      .filter((a) => /^data-(testid|role|content|message-author-role|turn)$/.test(a.name))
      .map((a) => `[${a.name}="${a.value.slice(0, 30)}"]`)
      .join('');
    const classes = [...el.classList].slice(0, 5).map((c) => '.' + c).join('');
    return tag + attrs + classes;
  }

  function cleanTitle(raw, names) {
    let t = String(raw || '').trim();
    for (const name of names) t = t.replace(new RegExp(`\\s*[-–|·]\\s*${name}\\s*$`, 'i'), '');
    const generic = ['chatgpt', 'claude', 'gemini', 'google gemini', 'grok', 'deepseek', 'perplexity', 'copilot', 'microsoft copilot', 'new chat'];
    return generic.includes(t.toLowerCase()) ? '' : t;
  }

  CC.readerKit = { register, gather, runStrategies, readNow, forSite, describe, cleanTitle, readers };
})();
