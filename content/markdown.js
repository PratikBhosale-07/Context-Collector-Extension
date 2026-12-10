// Turns the formatted HTML of a chat message into clean Markdown.
// Nothing is inserted as HTML: the page is only read.
(function () {
  'use strict';
  const CC = (globalThis.CC = globalThis.CC || {});

  const SKIP = new Set([
    'button', 'svg', 'script', 'style', 'noscript', 'select', 'option', 'input', 'textarea',
    'iframe', 'canvas', 'video', 'audio', 'template', 'link', 'meta',
  ]);
  const BLOCK = new Set([
    'p', 'div', 'section', 'article', 'main', 'header', 'footer', 'aside', 'nav', 'figure',
    'figcaption', 'details', 'summary', 'form', 'dl', 'dt', 'dd', 'address',
  ]);
  const LABEL_WORDS = new Set(['copy', 'copied', 'edit', 'download', 'run', 'code', 'share', 'retry']);

  function longestRun(text, ch) {
    let best = 0;
    let run = 0;
    for (const c of text) {
      run = c === ch ? run + 1 : 0;
      if (run > best) best = run;
    }
    return best;
  }

  function wrap(text, mark) {
    const m = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
    return m[2] ? m[1] + mark + m[2] + mark + m[3] : text;
  }

  function inlineCode(text) {
    const s = text.replace(/\n/g, ' ');
    if (!s.trim()) return '';
    const fence = '`'.repeat(longestRun(s, '`') + 1);
    const pad = s.startsWith('`') || s.endsWith('`') ? ' ' : '';
    return fence + pad + s + pad + fence;
  }

  function texOf(el) {
    const ann = el.querySelector && el.querySelector('annotation[encoding="application/x-tex"]');
    return ann ? ann.textContent.trim() : '';
  }

  function guessLang(pre, code) {
    const cls = (code && code.className && String(code.className)) || '';
    const m = cls.match(/(?:language|lang)-([\w+#.-]+)/i);
    if (m) return m[1].toLowerCase();
    const attr = pre.getAttribute('data-language') || (code && code.getAttribute('data-language'));
    if (attr) return attr.toLowerCase();
    for (const el of pre.querySelectorAll('span, div')) {
      if (code && code.contains(el)) continue;
      if (el.children.length) continue;
      const t = el.textContent.trim();
      if (/^[A-Za-z][A-Za-z0-9+#.-]{0,19}$/.test(t) && !LABEL_WORDS.has(t.toLowerCase())) return t.toLowerCase();
    }
    return '';
  }

  function fenced(code, lang) {
    const body = code.replace(/\r\n/g, '\n').replace(/\n+$/, '');
    const fence = '`'.repeat(Math.max(3, longestRun(body, '`') + 1));
    return `\n\n${fence}${lang || ''}\n${body}\n${fence}\n\n`;
  }

  // Keeps blank lines inside code fences and collapses them everywhere else.
  function tidy(text) {
    const out = [];
    let fence = null;
    let blank = 0;
    for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
      const m = line.match(/^\s*(`{3,}|~{3,})/);
      if (fence) {
        out.push(line);
        if (m && m[1][0] === fence[0] && m[1].length >= fence.length && line.trim() === m[1]) fence = null;
        continue;
      }
      if (m) { fence = m[1]; blank = 0; out.push(line); continue; }
      if (!line.trim()) { blank += 1; if (blank <= 1) out.push(''); continue; }
      blank = 0;
      out.push(line);
    }
    return out.join('\n').trim();
  }

  function toMarkdown(root) {
    const whitespaceCache = new Map();

    function keepsWhitespace(el) {
      if (whitespaceCache.has(el)) return whitespaceCache.get(el);
      let keep = false;
      try { keep = getComputedStyle(el).whiteSpace.startsWith('pre'); } catch { keep = false; }
      whitespaceCache.set(el, keep);
      return keep;
    }

    function visible(el) {
      try { return typeof el.checkVisibility === 'function' ? el.checkVisibility() : true; } catch { return true; }
    }

    const block = (text) => { const t = text.trim(); return t ? `\n\n${t}\n\n` : ''; };
    const inline = (el) => children(el).replace(/\s*\n\s*/g, ' ').trim();

    function children(el) {
      let out = '';
      for (const child of el.childNodes) out += node(child);
      return out;
    }

    function text(n) {
      const value = n.nodeValue || '';
      const parent = n.parentElement;
      if (parent && keepsWhitespace(parent)) return value.replace(/\r\n/g, '\n').replace(/\n/g, '  \n');
      return value.replace(/\s+/g, ' ');
    }

    function codeFromEditor(editor) {
      const content = editor.querySelector('.cm-content') || editor;
      const lines = [...content.querySelectorAll('.cm-line')].map((l) => l.textContent);
      const body = lines.length ? lines.join('\n') : content.textContent;
      let lang = '';
      for (let p = editor.parentElement, depth = 0; p && depth < 4 && !lang; p = p.parentElement, depth++) {
        const prev = p.previousElementSibling;
        const t = prev && prev.textContent ? prev.textContent.trim() : '';
        if (/^[A-Za-z][A-Za-z0-9+#.-]{0,19}$/.test(t) && !LABEL_WORDS.has(t.toLowerCase())) lang = t.toLowerCase();
      }
      return fenced(body, lang);
    }

    function pre(el) {
      const editor = el.querySelector('.cm-editor, .cm-content');
      if (editor) return codeFromEditor(editor);
      const code = el.querySelector('code');
      return fenced((code || el).textContent, guessLang(el, code));
    }

    // The text of one list item. A list nested inside it follows directly, without a blank line.
    function itemText(li) {
      let out = '';
      for (const child of li.childNodes) {
        const isList = child.nodeType === 1 && /^(ul|ol)$/i.test(child.localName) && !child.hasAttribute('hidden');
        out += isList ? '\n' + listItems(child, child.localName.toLowerCase() === 'ol') : node(child);
      }
      return out;
    }

    function listItems(el, ordered) {
      const start = ordered ? parseInt(el.getAttribute('start') || '1', 10) || 1 : 1;
      const items = [];
      let i = start;
      for (const li of el.children) {
        if (li.localName.toLowerCase() !== 'li') continue;
        const marker = ordered ? `${i}. ` : '- ';
        i += 1;
        const lines = itemText(li).trim().split('\n');
        const pad = ' '.repeat(marker.length);
        items.push(marker + lines[0] + lines.slice(1).map((l) => (l ? '\n' + pad + l : '\n')).join(''));
      }
      return items.join('\n');
    }

    function list(el, ordered) {
      return block(listItems(el, ordered));
    }

    function table(el) {
      const rows = [...el.querySelectorAll('tr')].map((tr) =>
        [...tr.children]
          .filter((c) => /^(td|th)$/i.test(c.localName))
          .map((c) => inline(c).replace(/\|/g, '\\|'))
      ).filter((r) => r.length);
      if (!rows.length) return '';
      const width = Math.max(...rows.map((r) => r.length));
      const pad = (r) => [...r, ...Array(width - r.length).fill('')];
      const line = (r) => '| ' + pad(r).join(' | ') + ' |';
      return block([line(rows[0]), '| ' + Array(width).fill('---').join(' | ') + ' |', ...rows.slice(1).map(line)].join('\n'));
    }

    function link(el) {
      const label = children(el).trim();
      const href = el.href || '';
      if (!/^(https?:|mailto:)/i.test(href)) return label;
      if (!label || label === href) return href;
      return `[${label}](${href})`;
    }

    function image(el) {
      const w = el.naturalWidth || el.width || 0;
      if (w && w < 24) return '';
      const alt = (el.getAttribute('alt') || '').trim();
      return alt ? `[Image: ${alt}]` : '[Image]';
    }

    function node(n) {
      if (n.nodeType === 3) return text(n);
      if (n.nodeType !== 1) return '';
      const tag = n.localName.toLowerCase();
      if (SKIP.has(tag)) return '';

      if (n.classList.contains('katex-display')) {
        const tex = texOf(n);
        return tex ? `\n\n$$\n${tex}\n$$\n\n` : '';
      }
      if (n.classList.contains('katex')) {
        const tex = texOf(n);
        return tex ? `$${tex}$` : '';
      }
      if (n.hasAttribute('hidden') || n.getAttribute('aria-hidden') === 'true') return '';
      if (n.classList.contains('sr-only') || n.classList.contains('visually-hidden')) return '';
      if (!visible(n)) return '';
      if (n.classList.contains('cm-editor')) return codeFromEditor(n);

      switch (tag) {
        case 'br': return '  \n';
        case 'hr': return '\n\n---\n\n';
        case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': {
          const t = inline(n);
          return t ? `\n\n${'#'.repeat(Number(tag[1]))} ${t}\n\n` : '';
        }
        case 'strong': case 'b': return wrap(children(n), '**');
        case 'em': case 'i': return wrap(children(n), '*');
        case 'del': case 's': return wrap(children(n), '~~');
        case 'code': return inlineCode(n.textContent);
        case 'pre': return pre(n);
        case 'a': return link(n);
        case 'img': return image(n);
        case 'blockquote': return block(children(n).trim().split('\n').map((l) => '> ' + l).join('\n'));
        case 'ul': return list(n, false);
        case 'ol': return list(n, true);
        case 'table': return table(n);
        case 'math': { const tex = texOf(n); return tex ? `$${tex}$` : n.textContent; }
        default: {
          const inner = children(n);
          return BLOCK.has(tag) ? block(inner) : inner;
        }
      }
    }

    return tidy(node(root));
  }

  CC.markdown = { toMarkdown };
})();
