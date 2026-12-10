// Developer-only browser check. It loads the real content scripts into a headless
// Chromium page with a small stand-in for the extension API, and tries them on
// mock chat pages. It needs Playwright, so it is not part of `node --test`.
// Run with: node tests/browser/check.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { makeEntry } from '../../core/history.js';
import { buildCollected } from '../../core/collected.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
const scripts = manifest.content_scripts[0].js;

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + detail}`);
}

const stub = `
  window.__sent = [];
  window.__copied = [];
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied.push(t); } }, configurable: true });
  window.chrome = {
    runtime: {
      id: 'test-extension',
      getManifest: () => ({ version: '0.3.0' }),
      onMessage: { addListener: () => {} },
      sendMessage: async (m) => {
        window.__sent.push(m.type);
        if (m.type === 'cc:getSettings') return { ok: true, settings: { theme: 'clean', showFloating: true, preset: 'balanced' } };
        if (m.type === 'cc:saveCollected') return window.__saveRaw(m.payload);
        return { ok: true };
      },
    },
    storage: { onChanged: { addListener: () => {} } },
  };
`;

async function openPage(browser, host, html, { mode = 'raw' } = {}) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.exposeFunction('__saveRaw', async (payload) => {
    const now = new Date();
    const built = buildCollected({ payload, settings: { mode: mode === 'smart' ? 'smart' : 'raw', preset: 'balanced', standingInstructions: '' }, now });
    if (!built) return { ok: false, error: 'no-messages' };
    return { ok: true, saved: true, quickCheck: built.quickCheck, scope: built.scope, entry: makeEntry({ title: built.title, site: payload.siteName, mode: built.mode, markdown: built.markdown, now }) };
  });
  await page.addInitScript(stub);
  await page.route(`https://${host}/**`, (route) => route.fulfill({ contentType: 'text/html', body: html }));
  await page.goto(`https://${host}/chat/test`);
  for (const file of scripts) await page.addScriptTag({ path: join(root, file) });
  page.errors = errors;
  return page;
}

const shell = (body, css = '') => `<!doctype html><html><head><title>Test chat - Test</title><style>
  body{margin:0;font-family:sans-serif} .whitespace-pre-wrap{white-space:pre-wrap} #scroller{height:700px;overflow-y:auto} .msg{padding:12px 20px;border-bottom:1px solid #ddd} ${css}
</style></head><body>${body}</body></html>`;

const aiBody = (n) => `<p>Answer number ${n} with <strong>bold</strong> and <code>code()</code>.</p><ul><li>First point</li><li>Second point<ul><li>Nested point</li></ul></li></ul>`;

const browser = await chromium.launch();

// ---------- 1. Markdown converter ----------
{
  const page = await openPage(browser, 'claude.ai', shell('<div id="t"></div>'));
  const md = await page.evaluate(() => {
    const box = document.getElementById('t');
    box.appendChild(Object.assign(document.createElement('div'), { }));
    const html = `
      <h2>Heading two</h2>
      <p>Text with <em>italics</em>, <strong>bold</strong>, <del>gone</del>, <code>inline</code> and a <a href="https://example.com/x">link</a>.</p>
      <p class="sr-only">Claude responded:</p>
      <button>Copy</button>
      <ul><li>One</li><li>Two<ol><li>Two A</li><li>Two B</li></ol></li></ul>
      <ol start="3"><li>Third</li></ol>
      <blockquote><p>Quoted line</p></blockquote>
      <pre><div class="hdr"><span>python</span><button>Copy code</button></div><code>def f():\n    return 1\n\n\nprint(f())</code></pre>
      <pre><code class="language-js">const a = \`x\`;</code></pre>
      <table><thead><tr><th>Name</th><th>Qty</th></tr></thead><tbody><tr><td>Pen | blue</td><td>2</td></tr></tbody></table>
      <p>Math: <span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>x</mi></mrow><annotation encoding="application/x-tex">x^2</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">x2</span></span></p>
      <div class="katex-display"><span class="katex"><annotation encoding="application/x-tex">E=mc^2</annotation></span></div>
      <p>Image: <img alt="A chart" width="200" height="100"></p>
      <hr><p hidden>Hidden text</p><p>Last</p>`;
    box.innerHTML = html;
    const pre = document.createElement('div');
    pre.style.whiteSpace = 'pre-wrap';
    pre.textContent = 'Line one\nLine two';
    box.appendChild(pre);
    return CC.markdown.toMarkdown(box);
  });
  check('markdown: headings, inline styles and links', md.includes('## Heading two') && md.includes('*italics*') && md.includes('**bold**') && md.includes('~~gone~~') && md.includes('`inline`') && md.includes('[link](https://example.com/x)'), md);
  check('markdown: screen-reader text, buttons and hidden text are left out', !md.includes('Claude responded') && !md.includes('Copy') && !md.includes('Hidden text'), md);
  check('markdown: nested lists keep their levels', md.includes('- One\n- Two\n  1. Two A\n  2. Two B'), md);
  check('markdown: ordered list start number', md.includes('3. Third'), md);
  check('markdown: blockquote', md.includes('> Quoted line'), md);
  check('markdown: code block keeps language, blank lines and indentation', md.includes('```python\ndef f():\n    return 1\n\n\nprint(f())\n```'), md);
  check('markdown: backticks inside code get a longer fence', md.includes('```js\nconst a = `x`;\n```'), md);
  check('markdown: table with escaped pipe', md.includes('| Name | Qty |') && md.includes('| --- | --- |') && md.includes('| Pen \\| blue | 2 |'), md);
  check('markdown: math from KaTeX', md.includes('$x^2$') && md.includes('$$\nE=mc^2\n$$'), md);
  check('markdown: image placeholder and horizontal rule', md.includes('[Image: A chart]') && md.includes('---'), md);
  check('markdown: pre-wrap text keeps its line breaks', /Line one {2}\nLine two/.test(md), md);
  await page.close();
}

// ---------- 2. Site pages ----------
function chatgptPage(n) {
  const rows = [];
  for (let i = 1; i <= n; i++) {
    rows.push(`<article data-testid="conversation-turn-${2 * i - 1}"><div data-message-author-role="user" data-message-id="u${i}"><div class="whitespace-pre-wrap">Question ${i}\nsecond line</div></div></article>`);
    rows.push(`<article data-testid="conversation-turn-${2 * i}"><div data-message-author-role="assistant" data-message-id="a${i}"><div class="markdown">${aiBody(i)}</div></div></article>`);
  }
  return shell(`<div id="scroller">${rows.join('')}<div id="prompt-textarea" contenteditable="true" style="min-height:40px;width:400px;border:1px solid #888"></div></div>`);
}
{
  const page = await openPage(browser, 'chatgpt.com', chatgptPage(6));
  const report = await page.evaluate(() => CC.actions.siteCheck());
  check('ChatGPT page: reader, 12 messages, chat box found', report.reader === 'chatgpt' && report.total === 12 && report.users === 6 && report.input.startsWith('found'), JSON.stringify(report));
  check('site check report has no message text', !report.text.includes('Question 1') && !report.text.includes('Answer number'), report.text);
  const res = await page.evaluate(() => CC.actions.collectWhole());
  const md = res.entry && res.entry.markdown || '';
  check('ChatGPT page: collects 12 messages in order', res.ok && res.total === 12 && md.indexOf('Question 1') < md.indexOf('Answer number 1') && md.indexOf('Answer number 6') > md.indexOf('Question 6'), JSON.stringify(res).slice(0, 300));
  check('ChatGPT page: user line breaks and lists survive', md.includes('Question 2  \nsecond line') && md.includes('- First point\n- Second point\n  - Nested point'), md.slice(0, 600));
  check('ChatGPT page: title comes from the first question', res.entry.title.startsWith('ChatGPT: Test chat') || res.entry.title.startsWith('ChatGPT: Question'), res.entry.title);
  check('ChatGPT page: no script errors', page.errors.length === 0, page.errors.join('; '));
  await page.close();
}
{
  const rows = [];
  for (let i = 1; i <= 3; i++) {
    rows.push(`<div class="msg"><div data-testid="user-message"><p>Claude question ${i}</p></div></div>`);
    rows.push(`<div class="msg"><div class="font-claude-response"><h2 class="sr-only">Claude responded:</h2><div class="standard-markdown"><p>Claude answer ${i}</p><pre><code class="language-python">print(${i})</code></pre></div></div></div>`);
  }
  const page = await openPage(browser, 'claude.ai', shell(`<div id="scroller">${rows.join('')}</div>`));
  const res = await page.evaluate(() => CC.actions.collectWhole());
  check('Claude page: 6 messages, code language kept, hidden label removed', res.ok && res.total === 6 && res.entry.markdown.includes('```python\nprint(2)\n```') && !res.entry.markdown.includes('Claude responded'), JSON.stringify(res).slice(0, 300));
  await page.close();
}
{
  const rows = [];
  for (let i = 1; i <= 3; i++) {
    rows.push(`<div class="conversation-container"><user-query><div class="query-text"><span class="cdk-visually-hidden">You said</span>Gemini question ${i}</div></user-query><model-response><message-content><div class="markdown"><p>Gemini answer ${i}</p></div></message-content></model-response></div>`);
  }
  const page = await openPage(browser, 'gemini.google.com', shell(`<div id="scroller">${rows.join('')}<div class="ql-editor" contenteditable="true" style="width:400px;min-height:30px"></div></div>`));
  const report = await page.evaluate(() => CC.actions.siteCheck());
  const res = await page.evaluate(() => CC.actions.collectWhole());
  check('Gemini page: reader found 6 messages and the chat box', report.reader === 'gemini' && report.total === 6 && report.input.includes('div.ql-editor'), JSON.stringify(report));
  check('Gemini page: collected in order', res.ok && res.entry.markdown.indexOf('Gemini question 1') < res.entry.markdown.indexOf('Gemini answer 1'), JSON.stringify(res).slice(0, 200));
  await page.close();
}
{
  const rows = [];
  for (let i = 1; i <= 2; i++) {
    rows.push(`<div data-content="user-message">Copilot question ${i}</div><div data-content="ai-message"><p>Copilot answer ${i}</p></div>`);
  }
  const page = await openPage(browser, 'copilot.microsoft.com', shell(`<div id="scroller">${rows.join('')}</div>`));
  const report = await page.evaluate(() => CC.actions.siteCheck());
  check('Copilot page: partial reader finds 4 messages', report.reader === 'copilot' && report.total === 4 && report.confidence.includes('partly'), JSON.stringify(report));
  await page.close();
}
{
  const rows = [];
  for (let i = 1; i <= 2; i++) {
    rows.push(`<div class="whitespace-pre-line text-pretty break-words">PPLX question ${i}</div><div data-testid="answer"><p>PPLX answer ${i}</p></div>`);
  }
  const page = await openPage(browser, 'www.perplexity.ai', shell(`<div id="scroller">${rows.join('')}</div>`));
  const report = await page.evaluate(() => CC.actions.siteCheck());
  check('Perplexity page: partial reader finds 4 messages', report.reader === 'perplexity' && report.total === 4, JSON.stringify(report));
  await page.close();
}
{
  const rows = [];
  for (let i = 1; i <= 2; i++) {
    rows.push(`<div data-virtual-list-item-key="${2 * i - 1}"><div class="fbb737a4">DeepSeek question ${i}</div></div>`);
    rows.push(`<div data-virtual-list-item-key="${2 * i}"><div class="think"><div class="ds-markdown"><p>Thinking ${i}</p></div></div><div class="ds-markdown"><p>DeepSeek answer ${i}</p></div></div>`);
  }
  const page = await openPage(browser, 'chat.deepseek.com', shell(`<div id="scroller">${rows.join('')}</div>`));
  const res = await page.evaluate(() => CC.actions.collectWhole());
  check('DeepSeek page: thinking and answer merge into one reply', res.ok && res.total === 4 && res.entry.markdown.includes('Thinking 1') && res.entry.markdown.includes('DeepSeek answer 1'), JSON.stringify(res).slice(0, 300));
  await page.close();
}
{
  const page = await openPage(browser, 'grok.com', shell(`<div id="scroller"><div data-testid="user-message">Grok question</div><div data-testid="assistant-message">Grok answer</div></div>`));
  const report = await page.evaluate(() => CC.actions.siteCheck());
  const res = await page.evaluate(() => CC.actions.collectWhole());
  check('Grok page: generic reader is used and says so', report.reader === 'generic' && res.ok && res.total === 2 && report.warnings.some((w) => w.includes('generic')), JSON.stringify(report));
  await page.close();
}
{
  const page = await openPage(browser, 'claude.ai', shell('<div id="scroller"><p>Nothing here yet</p></div>'));
  const res = await page.evaluate(() => CC.actions.collectWhole());
  const report = await page.evaluate(() => CC.actions.siteCheck());
  check('empty page: says no messages and the site check explains', !res.ok && res.error === 'no-messages' && report.warnings.some((w) => w.includes('No messages')), JSON.stringify({ res, report }));
  await page.close();
}

// ---------- 2b. The same pages in smart mode ----------
{
  const page = await openPage(browser, 'chatgpt.com', chatgptPage(6), { mode: 'smart' });
  const res = await page.evaluate(() => CC.actions.collectWhole());
  const md = res.entry ? res.entry.markdown : '';
  check('smart mode: the brief has the goal, style guide, numbered messages and where we left off', res.ok && md.includes('## Goal') && md.includes('## Where we left off') && md.includes('[#12]') && md.includes('## How to respond'), md.slice(0, 500));
  await page.evaluate(() => document.getElementById('cc-context-collector-root').shadowRoot.querySelector('.fab').click());
  await page.evaluate(() => document.getElementById('cc-context-collector-root').shadowRoot.querySelector('[data-id="collect-all"]').click());
  await page.waitForFunction(() => /Copied/.test(document.getElementById('cc-context-collector-root').shadowRoot.querySelector('.toast').textContent), null, { timeout: 15000 }).catch(() => {});
  const toast = await page.evaluate(() => document.getElementById('cc-context-collector-root').shadowRoot.querySelector('.toast').textContent);
  check('smart mode: the toast says a short brief was copied', /Copied a short brief, about [\d.]+k? tokens, from 12 messages\. Saved to History/.test(toast), toast);
  await page.close();
}

// ---------- 3. Older messages that load while scrolling up ----------
{
  const body = `<div id="scroller"></div>
  <script>
    const total = 40; let first = 31; // newest 10 are shown first
    const box = document.getElementById('scroller');
    const make = (i) => { const d = document.createElement('div'); d.className = 'msg'; d.setAttribute('data-message-author-role', i % 2 ? 'user' : 'assistant'); d.setAttribute('data-message-id', 'm' + i); d.style.height = '120px'; d.textContent = 'Message ' + i; return d; };
    for (let i = first; i <= total; i++) box.appendChild(make(i));
    box.scrollTop = box.scrollHeight;
    box.addEventListener('scroll', () => {
      if (box.scrollTop < 5 && first > 1) {
        const old = box.scrollHeight; const start = Math.max(1, first - 10);
        for (let i = first - 1; i >= start; i--) box.insertBefore(make(i), box.firstChild);
        first = start; box.scrollTop = box.scrollHeight - old + 5;
      }
    });
  </script>`;
  const page = await openPage(browser, 'chatgpt.com', shell(body));
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => document.getElementById('scroller').scrollTop);
  const res = await page.evaluate(() => CC.actions.collectWhole());
  const after = await page.evaluate(() => document.getElementById('scroller').scrollTop);
  const nums = (res.entry ? res.entry.markdown.match(/Message (\d+)/g) : []) || [];
  check('lazy history: all 40 messages are read, in order', res.ok && res.total === 40 && nums.map((s) => +s.split(' ')[1]).every((n, i) => n === i + 1), `${res.total} ${nums.slice(0, 5)}`);
  check('lazy history: the page is scrolled back to where it was', Math.abs(after - before) < 130, `${before} -> ${after}`);
  await page.close();
}

// ---------- 4. A list that removes messages scrolled out of view ----------
for (const withKeys of [true, false]) {
  const body = `<div id="scroller" style="position:relative"></div>
  <script>
    const total = 60, h = 100, box = document.getElementById('scroller');
    const spacer = document.createElement('div'); spacer.style.height = (total * h) + 'px'; box.appendChild(spacer);
    // Every 7th message repeats the text of the one before it, to test repeated messages.
    const text = (i) => (i % 7 === 0 ? 'Message ' + (i - 1) : 'Message ' + i);
    function render() {
      box.querySelectorAll('.item').forEach((e) => e.remove());
      const from = Math.max(1, Math.floor(box.scrollTop / h) - 1), to = Math.min(total, Math.ceil((box.scrollTop + box.clientHeight) / h) + 1);
      for (let i = from; i <= to; i++) {
        const d = document.createElement('div'); d.className = 'item';
        d.setAttribute('data-message-author-role', i % 2 ? 'user' : 'assistant');
        ${withKeys ? "d.setAttribute('data-message-id', 'id' + i);" : ''}
        d.style.cssText = 'position:absolute;left:0;right:0;height:' + h + 'px;top:' + ((i - 1) * h) + 'px';
        d.textContent = text(i) + ' (turn ' + i + ')'.replace(/ \\(turn \\d+\\)/, ''); box.appendChild(d);
      }
    }
    box.addEventListener('scroll', render); render();
  </script>`;
  const page = await openPage(browser, 'chatgpt.com', shell(body));
  const res = await page.evaluate(() => CC.actions.collectWhole());
  const found = res.entry ? [...res.entry.markdown.matchAll(/## (User|AI) \[#(\d+)\]\n\nMessage (\d+)/g)].map((m) => +m[3]) : [];
  const expected = Array.from({ length: 60 }, (_, k) => { const i = k + 1; return i % 7 === 0 ? i - 1 : i; });
  check(`virtual list (${withKeys ? 'with ids' : 'without ids'}): all 60 messages, none doubled or lost`, res.ok && JSON.stringify(found) === JSON.stringify(expected), `${res.total}: ${found.join(',')}`);
  await page.close();
}

// ---------- 5. Floating button ----------
{
  const page = await openPage(browser, 'chatgpt.com', chatgptPage(3));
  await page.waitForTimeout(200);
  const hasHost = await page.evaluate(() => !!document.getElementById('cc-context-collector-root'));
  check('floating button is added to the page', hasHost);
  await page.evaluate(() => document.getElementById('cc-context-collector-root').shadowRoot.querySelector('.fab').click());
  const menuOpen = await page.evaluate(() => !document.getElementById('cc-context-collector-root').shadowRoot.querySelector('.menu').hidden);
  const labels = await page.evaluate(() => [...document.getElementById('cc-context-collector-root').shadowRoot.querySelectorAll('.item')].map((b) => b.textContent));
  check('menu opens with the five actions', menuOpen && labels.length === 5, labels.join(' | '));
  await page.evaluate(() => document.getElementById('cc-context-collector-root').shadowRoot.querySelector('[data-id="collect-all"]').click());
  await page.waitForFunction(() => /Copied/.test(document.getElementById('cc-context-collector-root').shadowRoot.querySelector('.toast').textContent), null, { timeout: 15000 }).catch(() => {});
  const toast = await page.evaluate(() => document.getElementById('cc-context-collector-root').shadowRoot.querySelector('.toast').textContent);
  const copied = await page.evaluate(() => window.__copied.length);
  check('collect from the menu copies the transcript and says so', /Copied the full transcript, about \d+ tokens, from 6 messages\. Saved to History/.test(toast) && copied === 1, toast);
  await page.keyboard.press('Escape');
  await page.close();
}

// ---------- 5b. Picking the starting message ----------
const root$ = `document.getElementById('cc-selection-root').shadowRoot`;
{
  const page = await openPage(browser, 'chatgpt.com', chatgptPage(6), { mode: 'smart' });
  await page.evaluate(() => CC.selection.start());
  const bar = () => page.evaluate(`(() => { const b = ${root$}.querySelector('.bar'); return { shown: getComputedStyle(b).display !== 'none', text: ${root$}.querySelector('.text').textContent }; })()`);
  const boxes = () => page.evaluate(`(() => ({ picked: ${root$}.querySelector('.picked').style.display, hover: ${root$}.querySelector('.hover').style.display }))()`);
  let b = await bar();
  check('picking: a bar tells you to double-click a message', b.shown && b.text.includes('Double-click the message'), JSON.stringify(b));

  await page.mouse.move(200, 120);
  await page.hover('[data-message-id="a1"]');
  await page.waitForTimeout(150);
  check('picking: the message under the pointer gets a dashed outline', (await boxes()).hover === 'block');

  await page.dblclick('[data-message-id="u2"] .whitespace-pre-wrap');
  let st = await page.evaluate(() => CC.selection.state());
  const selectedText = await page.evaluate(() => String(window.getSelection()));
  check('picking: double-click selects the message (yours) without selecting a word', st.selection && st.selection.role === 'user' && st.selection.preview.includes('Question 2') && selectedText === '', JSON.stringify(st) + selectedText);
  check('picking: the chosen message is highlighted', (await boxes()).picked === 'block');
  b = await bar();
  check('picking: the bar shows the choice and the buttons', b.text.includes('Starting from your message') && b.text.includes('Question 2'), b.text);

  await page.dblclick('[data-message-id="a3"] .markdown p');
  st = await page.evaluate(() => CC.selection.state());
  check('picking: double-clicking another message (the AI\'s) moves the highlight', st.selection.role === 'assistant' && st.selection.preview.includes('Answer number 3'), JSON.stringify(st));

  await page.evaluate(`${root$}.querySelector('.primary').click()`);
  await page.waitForFunction(`${root$}.querySelector('.text').textContent.includes('Copied')`, null, { timeout: 15000 }).catch(() => {});
  b = await bar();
  const copied = await page.evaluate(() => window.__copied[window.__copied.length - 1] || '');
  check('collect from here: says where it started and copies a brief from that message', /starting at message #6/.test(b.text) && copied.includes('from message #6') && copied.includes('## Messages from #6'), b.text + ' | ' + copied.slice(0, 200));
  await page.close();
}
{
  const page = await openPage(browser, 'chatgpt.com', chatgptPage(4), { mode: 'smart' });
  await page.evaluate(() => CC.selection.start());
  await page.dblclick('[data-message-id="a1"] .markdown p');
  await page.keyboard.press('Escape');
  const st = await page.evaluate(() => CC.selection.state());
  const shown = await page.evaluate(`getComputedStyle(${root$}.querySelector('.bar')).display + '/' + ${root$}.querySelector('.picked').style.display`);
  check('picking: Esc cancels and removes the highlight', !st.picking && !st.selection && shown === 'none/none', JSON.stringify(st) + shown);
  await page.evaluate(() => CC.selection.start());
  await page.dblclick('#prompt-textarea');
  const text = await page.evaluate(`${root$}.querySelector('.text').textContent`);
  check('picking: double-clicking something that is not a message is explained', text.includes('not a message'), text);
  await page.keyboard.press('Escape');
  const page2 = page;
  // outside picking mode, a double-click does nothing special
  await page2.dblclick('[data-message-id="a1"] .markdown p');
  check('double-click does nothing unless picking is on', (await page2.evaluate(() => CC.selection.state())).selection === null);
  await page.close();
}
{
  const page = await openPage(browser, 'chatgpt.com', chatgptPage(5));
  const list = await page.evaluate(() => CC.actions.listMessages());
  check('list: all 10 messages come with a number, speaker and short preview', list.ok && list.messages.length === 10 && list.messages[0].role === 'user' && list.messages[0].preview.startsWith('Question 1') && list.messages[1].role === 'assistant' && list.messages.every((m, i) => m.index === i + 1), JSON.stringify(list).slice(0, 300));
  const chosen = list.messages[6];
  const found = await page.evaluate((sel) => CC.selection.set(sel), { sig: chosen.sig, prevSig: chosen.prevSig, nextSig: chosen.nextSig, role: chosen.role, preview: chosen.preview });
  const box = await page.evaluate(`${root$}.querySelector('.picked').style.display`);
  check('list: choosing a message finds it on the page and highlights it', found === true && box === 'block', `${found} ${box}`);
  await page.close();
}
{
  // The same text repeated: the neighbours decide which one was picked.
  const rows = ['Start', 'ok', 'Sure, next?', 'ok', 'Sure, next?', 'ok', 'Done'].map((t, i) => `<div class="msg" data-message-author-role="${i % 2 ? 'assistant' : 'user'}" data-message-id="">${t}</div>`);
  const html = shell(`<div id="scroller">${rows.map((r, i) => r.replace('data-message-id=""', i === 0 ? '' : '')).join('')}</div>`);
  const page = await openPage(browser, 'chatgpt.com', html, { mode: 'raw' });
  const list = await page.evaluate(() => CC.actions.listMessages());
  const third = list.messages[4]; // the 5th message, "Sure, next?" repeated
  const res = await page.evaluate((sel) => CC.actions.collectWhole({ scope: sel }), { sig: third.sig, prevSig: third.prevSig, nextSig: third.nextSig, at: third.at });
  const firstHeading = res.entry ? (res.entry.markdown.match(/## (User|AI) \[#(\d+)\]/) || [])[2] : null;
  // the same, picked by double-clicking the fifth message on the page
  await page.evaluate(() => CC.selection.start());
  await page.dblclick('.msg:nth-child(5)');
  const viaClick = await page.evaluate(() => CC.selection.state().selection);
  const res2 = await page.evaluate((sel) => CC.actions.collectWhole({ scope: sel }), viaClick);
  check('repeated messages: a double-clicked copy is also resolved to the right place', res2.ok && res2.from === 5, JSON.stringify({ from: res2.from, at: viaClick && viaClick.at }));
  check('repeated messages: the right copy is picked using its neighbours and position', res.ok && res.from === 5 && firstHeading === '5', JSON.stringify({ from: res.from, firstHeading }));
  await page.close();
}
for (const withKeys of [true, false]) {
  const body = `<div id="scroller" style="position:relative"></div>
  <script>
    const total = 60, h = 100, box = document.getElementById('scroller');
    const spacer = document.createElement('div'); spacer.style.height = (total * h) + 'px'; box.appendChild(spacer);
    function render() {
      box.querySelectorAll('.item').forEach((e) => e.remove());
      const from = Math.max(1, Math.floor(box.scrollTop / h) - 1), to = Math.min(total, Math.ceil((box.scrollTop + box.clientHeight) / h) + 1);
      for (let i = from; i <= to; i++) {
        const d = document.createElement('div'); d.className = 'item';
        d.setAttribute('data-message-author-role', i % 2 ? 'user' : 'assistant');
        ${withKeys ? "d.setAttribute('data-message-id', 'id' + i);" : ''}
        d.style.cssText = 'position:absolute;left:0;right:0;height:' + h + 'px;top:' + ((i - 1) * h) + 'px';
        d.textContent = 'Message ' + i; box.appendChild(d);
      }
    }
    box.addEventListener('scroll', render); render();
  </script>`;
  const page = await openPage(browser, 'chatgpt.com', shell(body), { mode: 'raw' });
  await page.evaluate(() => { const b = document.getElementById('scroller'); b.scrollTop = 39 * 100 - 100; });
  await page.waitForTimeout(200);
  await page.evaluate(() => CC.selection.start());
  await page.dblclick('[data-message-author-role] >> text=Message 40');
  const picked = await page.evaluate(() => CC.selection.state().selection);
  await page.evaluate(() => { document.getElementById('scroller').scrollTop = 0; });
  await page.waitForTimeout(200);
  const res = await page.evaluate((sel) => CC.actions.collectWhole({ scope: sel }), picked);
  const first = res.entry ? (res.entry.markdown.match(/## (User|AI) \[#(\d+)\]/) || [])[2] : null;
  const count = res.entry ? (res.entry.markdown.match(/## (User|AI) \[#\d+\]/g) || []).length : 0;
  check(`virtual list (${withKeys ? 'with ids' : 'without ids'}): a message picked earlier is found after scrolling away`, res.ok && res.from === 40 && first === '40' && count === 21, JSON.stringify({ from: res.from, first, count }));
  await page.evaluate(() => { document.getElementById('scroller').scrollTop = 0; });
  await page.waitForTimeout(200);
  const found = await page.evaluate((sel) => CC.selection.set(sel), picked);
  const top = await page.evaluate(() => document.getElementById('scroller').scrollTop);
  check(`virtual list (${withKeys ? 'with ids' : 'without ids'}): picking from the list scrolls to the message and highlights it`, found === true && top > 3000 && top < 4200, `${found} ${top}`);
  await page.close();
}

// ---------- 6. Side panel and settings page (served from a local web server) ----------
{
  const http = await import('node:http');
  const { readFile } = await import('node:fs/promises');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
  const server = http.createServer(async (req, res) => {
    try {
      const file = join(root, decodeURIComponent(req.url.split('?')[0]));
      const data = await readFile(file);
      res.writeHead(200, { 'content-type': types[file.slice(file.lastIndexOf('.'))] || 'text/plain' });
      res.end(data);
    } catch { res.writeHead(404); res.end('not found'); }
  });
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;

  const panelStub = `
    const store = {}; const listeners = [];
    window.__copied = []; window.__opened = 0;
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied.push(t); } }, configurable: true });
    const notify = (changes) => listeners.forEach((l) => l(changes, 'local'));
    window.chrome = {
      storage: {
        local: {
          get: async (k) => { const keys = typeof k === 'string' ? [k] : k; const out = {}; for (const x of keys) if (x in store) out[x] = structuredClone(store[x]); return out; },
          set: async (o) => { const changes = {}; for (const [k, v] of Object.entries(o)) { changes[k] = { newValue: v }; store[k] = structuredClone(v); } notify(changes); },
          remove: async (ks) => { const changes = {}; for (const k of [].concat(ks)) { delete store[k]; changes[k] = {}; } notify(changes); },
        },
        onChanged: { addListener: (fn) => listeners.push(fn) },
      },
      tabs: {
        query: async () => [{ id: 1, active: true }],
        sendMessage: async (id, msg) => {
          const reply = await window.__tabMessage(msg);
          if (msg.type === 'cc:collectWhole' && reply.ok) {
            const cur = (await chrome.storage.local.get('cc.history'))['cc.history'] || [];
            await chrome.storage.local.set({ 'cc.history': [reply.entry, ...cur] });
          }
          return reply;
        },
        onActivated: { addListener() {} },
        onUpdated: { addListener() {} },
      },
      runtime: { id: 'x', getManifest: () => ({ version: '0.3.0' }), onMessage: { addListener: (fn) => { (window.__rt = window.__rt || []).push(fn); } }, openOptionsPage: async () => { window.__opened += 1; } },
    };
  `;

  async function panelPage(path) {
    const page = await browser.newPage({ viewport: { width: 420, height: 800 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.exposeFunction('__tabMessage', async (msg) => {
      if (msg.type === 'cc:ping') return { ok: true, site: { id: 'claude', name: 'Claude' } };
      if (msg.type === 'cc:siteCheck') return { ok: true, report: { text: 'Context Collector site check\nMessages found: 6' } };
      if (msg.type === 'cc:getPageTheme') return { ok: true, colors: { bg: 'rgb(20, 20, 30)', fg: 'rgb(240, 240, 245)', dark: true } };
      if (msg.type === 'cc:getSelection') return { ok: true, picking: false, selection: null };
      if (msg.type === 'cc:listMessages') return { ok: true, messages: [
        { index: 1, role: 'user', sig: 's1', prevSig: '', nextSig: 's2', preview: 'First question about trips', attachments: 0 },
        { index: 2, role: 'assistant', sig: 's2', prevSig: 's1', nextSig: 's3', preview: 'Here is a plan for two days', attachments: 0 },
        { index: 3, role: 'user', sig: 's3', prevSig: 's2', nextSig: '', preview: 'Add a hotel suggestion', attachments: 1 },
      ] };
      if (['cc:startSelection', 'cc:cancelSelection'].includes(msg.type)) { globalThis.__pageCalls.push(msg.type); return { ok: true }; }
      if (msg.type === 'cc:selectMessage') { globalThis.__pageCalls.push('select:' + msg.selection.sig); return { ok: true, found: true }; }
      if (msg.type === 'cc:collectWhole') {
        globalThis.__lastScope = msg.scope || null;
        const now = new Date();
        const markdown = '# Chat transcript: Claude: Demo\n\n## User [#1]\n\nHello\n';
        return { ok: true, total: 6, saved: true, warnings: [], from: msg.scope ? 2 : null, entry: makeEntry({ title: 'Claude: Demo chat', site: 'Claude', mode: 'raw', markdown, now }) };
      }
      return { ok: false };
    });
    await page.addInitScript(panelStub);
    await page.goto(base + path);
    page.errors = errors;
    return page;
  }

  globalThis.__pageCalls = [];
  const panel = await panelPage('/sidepanel/index.html');
  await panel.waitForFunction(() => document.getElementById('status').textContent.includes('Connected to Claude'));
  check('side panel: shows the connected site and enables Collect', await panel.isEnabled('#collect'));
  await panel.click('#collect');
  await panel.waitForFunction(() => /Copied/.test(document.getElementById('collect-result').textContent));
  const resultText = await panel.textContent('#collect-result');
  check('side panel: Collect copies the transcript and reports size and saving', /Copied the full transcript, about \d+ tokens, from 6 messages\. Saved to History\./.test(resultText) && (await panel.evaluate(() => window.__copied.length)) === 1, resultText);
  await panel.click('#tab-history');
  check('side panel: History lists the collected chat with its title', (await panel.textContent('#history-list')).includes('Claude: Demo chat'));
  for (let i = 0; i < 11; i++) await panel.click('#add-sample');
  check('side panel: History keeps only the last 10', (await panel.locator('#history-list > li').count()) === 10);
  await panel.locator('#history-list > li').first().getByText('Rename').click();
  await panel.fill('#history-list input', 'My renamed chat');
  await panel.press('#history-list input', 'Enter');
  check('side panel: rename saves the new title', (await panel.locator('#history-list > li').first().textContent()).includes('My renamed chat'));
  await panel.locator('#history-list > li').first().getByText('Delete').click();
  const armedLabel = await panel.locator('#history-list > li').first().getByText('Click again to delete').count();
  await panel.locator('#history-list > li').first().getByText('Click again to delete').click();
  check('side panel: delete needs a second click', armedLabel === 1 && (await panel.locator('#history-list > li').count()) === 9);
  await panel.locator('#history-list > li').first().getByText('Preview').click();
  check('side panel: preview shows the Markdown', (await panel.locator('#preview[open]').count()) === 1 && (await panel.textContent('#preview-text')).includes('Sample entry'));
  await panel.click('#preview-close');
  await panel.click('#tab-collect');
  await panel.click('.check summary');
  await panel.click('#check-run');
  await panel.waitForFunction(() => document.getElementById('check-output').textContent.includes('site check'));
  check('side panel: Site check shows the report and a Copy button', await panel.isVisible('#check-copy'));
  await panel.check('input[name="scope"][value="message"]');
  check('side panel: choosing "from a message" shows the picker and asks for a message first', (await panel.isVisible('#pick-box')) && (await panel.isDisabled('#collect')) && (await panel.textContent('#collect-hint')).includes('Pick a starting message first'));
  await panel.click('#pick-list');
  await panel.waitForFunction(() => document.querySelectorAll('#message-list input').length === 3);
  const rows = await panel.locator('#message-list li').allTextContents();
  check('side panel: the list shows number, speaker and preview of every message', rows.length === 3 && rows[0].includes('You') && rows[0].includes('#1') && rows[1].includes('AI') && rows[2].includes('1 attached'), rows.join(' | '));
  await panel.locator('#message-list input').nth(1).check();
  check('side panel: choosing a list item tells the page to highlight it and enables Collect', (await panel.isEnabled('#collect')) && (await panel.textContent('#collect')) === 'Collect from this message' && (await panel.textContent('#pick-current')).includes('#2') && globalThis.__pageCalls.includes('select:s2'), globalThis.__pageCalls.join(','));
  await panel.click('#collect');
  await panel.waitForFunction(() => /starting at message #2/.test(document.getElementById('collect-result').textContent));
  check('side panel: Collect sends the picked message and reports where it started', globalThis.__lastScope && globalThis.__lastScope.type === 'from' && globalThis.__lastScope.sig === 's2', JSON.stringify(globalThis.__lastScope));
  await panel.evaluate(() => window.__rt.forEach((l) => l({ type: 'cc:selectionChanged', picking: false, selection: { sig: 's3', prevSig: 's2', nextSig: '', role: 'user', preview: 'Add a hotel suggestion' } })));
  check('side panel: a message double-clicked on the page appears in the panel and in the list', (await panel.textContent('#pick-current')).includes('Add a hotel suggestion') && (await panel.locator('#message-list input').nth(2).isChecked()));
  await panel.click('#pick-clear');
  check('side panel: Clear removes the choice and Collect waits for a new one', (await panel.isDisabled('#collect')) && globalThis.__pageCalls.includes('cancelSelection'.replace('cancelSelection', 'cc:cancelSelection')));
  await panel.click('#pick-page');
  check('side panel: "Pick on the page" starts picking', globalThis.__pageCalls.includes('cc:startSelection') && (await panel.textContent('#pick-page')) === 'Stop picking');
  check('side panel: no script errors', panel.errors.length === 0, panel.errors.join('; '));
  await panel.close();

  const themed = await panelPage('/sidepanel/index.html');
  await themed.evaluate(() => chrome.storage.local.set({ 'cc.settings': { theme: 'site' } }));
  await themed.waitForFunction(() => document.documentElement.dataset.theme === 'site');
  const bg = await themed.evaluate(() => getComputedStyle(document.body).backgroundColor === 'rgba(0, 0, 0, 0)' ? getComputedStyle(document.documentElement).backgroundColor : getComputedStyle(document.body).backgroundColor);
  check('side panel: "Match the AI site" borrows the page colors', bg === 'rgb(20, 20, 30)', bg);
  await themed.close();

  const settings = await panelPage('/settings/settings.html');
  await settings.waitForFunction(() => document.querySelector('input[name="theme"]:checked'));
  await settings.check('input[name="theme"][value="site"]');
  await settings.uncheck('#showFloating');
  await settings.waitForTimeout(100);
  const saved = await settings.evaluate(async () => (await chrome.storage.local.get('cc.settings'))['cc.settings']);
  check('settings: theme and floating-button choices are saved', saved.theme === 'site' && saved.showFloating === false, JSON.stringify(saved));
  await settings.evaluate(() => chrome.storage.local.set({ 'cc.history': [{ id: 'a', markdown: 'x', title: 't' }] }));
  await settings.click('#clear-history');
  const armed = await settings.textContent('#clear-history');
  await settings.click('#clear-history');
  await settings.waitForTimeout(100);
  const left = await settings.evaluate(async () => ((await chrome.storage.local.get('cc.history'))['cc.history'] || []).length);
  check('settings: Clear history needs a second click', armed.includes('again') && left === 0, `${armed} / ${left}`);
  check('settings: no script errors', settings.errors.length === 0, settings.errors.join('; '));
  await settings.close();
  server.close();
}

await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} of ${results.length} browser checks passed`);
process.exit(failed ? 1 : 0);
