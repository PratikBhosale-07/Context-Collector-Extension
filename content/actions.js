// What the buttons do: collect the whole chat, and check how well this page can be read.
(function () {
  'use strict';
  const CC = (globalThis.CC = globalThis.CC || {});
  let busy = false;

  async function send(message) {
    try { return await chrome.runtime.sendMessage(message); } catch { return null; }
  }

  // Reads the chat, builds the context and saves it to History. The caller copies the text.
  // scope: { sig, prevSig, nextSig } of a picked starting message, or nothing for the whole chat.
  async function collectWhole({ onProgress, scope } = {}) {
    if (busy) return { ok: false, error: 'busy' };
    busy = true;
    try {
      const site = CC.sites.detectSite();
      const result = await CC.collector.readChat({ siteId: site && site.id, onProgress });
      if (!result.ok) return { ok: false, error: result.error };
      let sendScope = { type: 'all' };
      const warnings = [...result.warnings];
      if (scope && scope.sig) {
        const index = CC.collector.resolve(result.messages, scope);
        if (index) sendScope = { type: 'from', index };
        else warnings.push('The message you picked was not found when the chat was read, so the whole chat was collected.');
      }
      const reply = await send({
        type: 'cc:saveCollected',
        payload: {
          siteId: site ? site.id : 'other',
          siteName: site ? site.name : location.hostname,
          title: result.title,
          messages: result.messages,
          warnings,
          scope: sendScope,
        },
      });
      if (!reply || !reply.ok) return { ok: false, error: 'save-failed' };
      return { ok: true, entry: reply.entry, saved: reply.saved !== false, total: result.messages.length, warnings, quickCheck: reply.quickCheck || null, from: reply.scope && reply.scope.type === 'from' ? reply.scope.index : null };
    } catch (error) {
      return { ok: false, error: 'read-failed', detail: String(error && error.message ? error.message : error) };
    } finally {
      busy = false;
    }
  }

  // A report with no message text: it only says what was found and how.
  function siteCheck() {
    const site = CC.sites.detectSite();
    const found = CC.readerKit.readNow(site && site.id);
    const reader = found.reader;
    const messages = found.messages;
    const users = messages.filter((m) => m.role === 'user').length;
    const input = CC.inputFinder.find(reader);
    const scroller = messages.length ? CC.collector.findScroller(messages[0].el) : null;
    const warnings = [];
    if (reader && reader.id === 'generic' && messages.length) warnings.push('Only the generic reader worked here, so roles come from attribute names in the page.');
    if (!messages.length) warnings.push('No messages were found on this page.');
    if (messages.length && !users) warnings.push('No messages from you were found.');
    if (messages.length && users === messages.length) warnings.push('No AI replies were found.');
    if (!input) warnings.push('The chat box was not found.');

    const confidence = {
      sourced: 'selectors taken from public exporter scripts, not yet tested by the developer on the live site',
      partial: 'partly based on public scripts and may be out of date',
      generic: 'no site-specific selectors, generic detection only',
    }[reader && reader.confidence] || 'unknown';

    const report = {
      version: chrome.runtime.getManifest().version,
      host: location.hostname,
      site: site ? site.name : null,
      reader: reader ? reader.id : null,
      confidence,
      strategy: found.strategy,
      total: messages.length,
      users,
      assistants: messages.length - users,
      order: messages.slice(0, 40).map((m) => (m.role === 'user' ? 'U' : 'A')).join(' ') + (messages.length > 40 ? ' ...' : ''),
      first: messages.length ? CC.readerKit.describe(messages[0].el) : 'none',
      last: messages.length ? CC.readerKit.describe(messages[messages.length - 1].el) : 'none',
      scroller: CC.collector.describeScroller(scroller),
      input: input ? `found (${CC.readerKit.describe(input.el)}, via ${input.how})` : 'not found',
      warnings,
    };
    report.text = [
      'Context Collector site check',
      `Version: ${report.version}`,
      `Page: ${report.host} (the path is not included)`,
      `Site: ${report.site || 'not one of the listed sites'}`,
      `Reader: ${report.reader || 'none'} (${report.confidence})`,
      `Way of finding messages: ${report.strategy || 'none worked'}`,
      `Messages found: ${report.total} (yours ${report.users}, AI ${report.assistants})`,
      `Order of speakers: ${report.order || 'none'}`,
      `First message element: ${report.first}`,
      `Last message element: ${report.last}`,
      `Scrolling area: ${report.scroller}`,
      `Chat box: ${report.input}`,
      `Warnings: ${warnings.length ? warnings.join(' ') : 'none'}`,
      'This report contains no message text.',
    ].join('\n');
    return report;
  }

  const FAILURES = {
    'no-messages': 'No messages were found on this page. Open the side panel and run Site check.',
    busy: 'Already reading this chat.',
    'save-failed': 'Could not save the chat. Please try again.',
  };

  const tokensLabel = (n) => (n >= 1000 ? `about ${(n / 1000).toFixed(1)}k tokens` : `about ${n} tokens`);

  // Reads, builds, saves and copies. Returns { ok, text } where text is the sentence to show the person.
  async function runCollect({ onProgress, scope } = {}) {
    if (busy) return { ok: false, text: FAILURES.busy };
    const result = await collectWhole({ onProgress, scope });
    if (!result.ok) return { ok: false, text: FAILURES[result.error] || 'Could not read this chat. Open the side panel and run Site check.', result };
    const copied = await CC.clipboard.copy(result.entry.markdown);
    const what = result.entry.mode === 'raw' ? 'the full transcript' : 'a short brief';
    const where = result.from ? ` starting at message #${result.from}` : '';
    const size = `${what}${where}, ${tokensLabel(result.entry.tokens)}, from ${result.total} messages`;
    const note = result.warnings.length ? ' ' + result.warnings[0] : '';
    let text;
    if (copied && result.saved) text = `Copied ${size}. Saved to History.${note}`;
    else if (copied) text = `Copied ${size}, but it could not be saved to History because browser storage is full.${note}`;
    else text = `Saved ${size} to History, but copying was blocked. Open the side panel, then History, then Copy.${note}`;
    return { ok: true, text, result };
  }

  // Reads the whole chat and lists its messages, so the side panel can offer them for picking.
  async function listMessages({ onProgress } = {}) {
    if (busy) return { ok: false, error: 'busy' };
    busy = true;
    try {
      const site = CC.sites.detectSite();
      const result = await CC.collector.readChat({ siteId: site && site.id, onProgress });
      if (!result.ok) return { ok: false, error: result.error };
      const clipText = (t) => { const x = String(t).replace(/\s+/g, ' ').trim(); return x.length > 110 ? x.slice(0, 110).replace(/\s\S*$/, '') + '…' : x; };
      const m = result.messages;
      return {
        ok: true,
        messages: m.map((x, i) => ({
          index: x.index, role: x.role, sig: x.sig, prevSig: i ? m[i - 1].sig : '', nextSig: i < m.length - 1 ? m[i + 1].sig : '', at: m.length > 1 ? Math.round((i / (m.length - 1)) * 1000) / 1000 : 0,
          preview: clipText(x.markdown.replace(/[#*_`>|-]/g, ' ')) || (x.attachments.length ? '(attachment only)' : ''), attachments: x.attachments.length,
        })),
      };
    } catch (error) {
      return { ok: false, error: 'read-failed', detail: String(error && error.message ? error.message : error) };
    } finally {
      busy = false;
    }
  }

  CC.actions = { collectWhole, runCollect, listMessages, siteCheck, isBusy: () => busy };
})();
