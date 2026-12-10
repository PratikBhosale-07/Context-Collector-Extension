import { h } from '../shared/dom.js';
import {
  getSettings, updateSettings, getHistory,
  addHistoryEntry, renameHistoryEntry, deleteHistoryEntry,
} from '../shared/storage.js';
import { makeEntry } from '../core/history.js';
import { formatDate, formatTokens, fileNameFor } from '../shared/format.js';
import { applyTheme } from '../shared/theme-bridge.js';

const $ = (id) => document.getElementById(id);

const SAMPLE_MARKDOWN = `# Context: Sample entry for testing
Source: Claude · From message #1

(This is a sample entry. Real contexts are filled in from your chats in later milestones.)

## How to respond
1. First reply: 3-5 lines on your understanding of the goal and next step.
2. If anything is missing, unclear or contradictory, ask me (max 3 short questions) before continuing. Otherwise proceed.
3. Don't redo finished work. If I contradict this context, point it out.
4. Follow the Style guide below.

## Goal
Plan a four-day trip within a fixed budget.

## Decisions made (with reasons)
- Travel by train, because it is cheaper than flying for this distance. [#4]
- Stay in one hotel for all four days, to avoid moving bags. [#7]

## Recent messages
**User:** Can you suggest what to do on day three?
**AI:** Here are three options for day three...

## Where we left off
Choose the activities for day three and then fix the order of the four days.
`;

let settings;
let history = [];
let currentSite = null;
let renamingId = null;
let armedDeleteId = null;
let armTimer = 0;
let noteTimer = 0;
let statusTimer = 0;
let previewEntry = null;
let sampleCount = 0;
let collecting = false;
let lastReport = '';
let picked = null; // { sig, prevSig, nextSig, role, preview, index? } of the chosen starting message
let picking = false; // double-click picking is on, on the page
let pickList = [];
let loadingList = false;
let listTabId = null;

// ---------- small helpers ----------

function setNote(text) {
  const note = $('history-note');
  note.textContent = text;
  clearTimeout(noteTimer);
  if (text) noteTimer = setTimeout(() => { note.textContent = ''; }, 5000);
}

function flash(button, text) {
  const old = button.textContent;
  button.textContent = text;
  setTimeout(() => { button.textContent = old; }, 1600);
}

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
    flash(button, 'Copied');
  } catch {
    setNote('Could not copy automatically. Open Preview, select the text and copy it by hand.');
  }
}

function download(entry) {
  const blob = new Blob([entry.markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: fileNameFor(entry.title, entry.createdAt) });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- status of the current tab ----------

async function refreshStatus() {
  const status = $('status');
  let reply = null;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.id != null) reply = await chrome.tabs.sendMessage(tab.id, { type: 'cc:ping' });
  } catch {
    reply = null; // no content script in this tab
  }
  if (reply && reply.ok) {
    currentSite = reply.site;
    status.dataset.state = 'on';
    status.textContent = reply.site ? `Connected to ${reply.site.name}.` : 'Connected to this chat.';
  } else {
    currentSite = null;
    status.dataset.state = 'off';
    status.textContent =
      'Open a chat on Claude, ChatGPT, Gemini, Grok, DeepSeek, Perplexity or Copilot to use this tab. If one is already open, reload it once.';
  }
  if (reply && reply.ok) {
    try {
      const sel = await chrome.tabs.sendMessage(await activeTabId(), { type: 'cc:getSelection' });
      if (sel && sel.ok) {
        picking = !!sel.picking;
        picked = sel.selection ? { ...sel.selection, index: (pickList.find((x) => x.sig === sel.selection.sig) || {}).index } : null;
      }
      const tabId = await activeTabId();
      if (tabId !== listTabId && pickList.length) { pickList = []; renderMessageList(); }
    } catch { /* ignore */ }
  } else {
    picking = false;
    picked = null;
    pickList = [];
  }
  updatePickUi();
  updateCollectState();
  await applyTheme(settings);
}

const scopeValue = () => document.querySelector('input[name="scope"]:checked').value;

function updateCollectState() {
  const connected = $('status').dataset.state === 'on';
  const fromMessage = scopeValue() === 'message';
  $('collect').disabled = collecting || !connected || (fromMessage && !picked);
  $('collect').textContent = fromMessage ? 'Collect from this message' : 'Collect whole chat';
  $('check-run').disabled = !connected;
  $('collect-hint').textContent = !connected
    ? 'Open a supported chat to collect it.'
    : fromMessage && !picked
      ? 'Pick a starting message first.'
      : fromMessage
        ? 'The chat is read, then a brief is built from the message you picked. Everything before it is summarised.'
        : 'A short brief is built from the chat, in the size chosen above. The page scrolls while the chat is read.';
}

// ---------- picking the starting message ----------

function describePicked() {
  if (!picked) return 'No message picked yet.';
  const who = picked.role === 'user' ? 'your' : "the AI's";
  const num = picked.index ? ` (#${picked.index})` : '';
  return `Starting from ${who} message${num}: “${picked.preview}”`;
}

function updatePickUi() {
  const fromMessage = scopeValue() === 'message';
  $('pick-box').hidden = !fromMessage;
  $('pick-current').textContent = picking && !picked ? 'Double-click the message on the page. Press Esc there to cancel.' : describePicked();
  $('pick-clear').hidden = !picked && !picking;
  $('pick-page').textContent = picking ? 'Stop picking' : 'Pick on the page';
  $('pick-list').disabled = loadingList || $('status').dataset.state !== 'on';
  $('pick-page').disabled = $('status').dataset.state !== 'on';
  for (const radio of document.querySelectorAll('input[name="startmsg"]')) {
    const item = pickList[Number(radio.dataset.at)];
    radio.checked = !!(picked && item && item.sig === picked.sig && (item.prevSig === picked.prevSig || item.nextSig === picked.nextSig));
  }
}

async function sendToPage(message) {
  try { return await chrome.tabs.sendMessage(await activeTabId(), message); } catch { return null; }
}

function renderMessageList() {
  const list = $('message-list');
  list.replaceChildren();
  list.hidden = pickList.length === 0;
  pickList.forEach((item, at) => {
    const radio = h('input', { type: 'radio', name: 'startmsg', 'data-at': String(at), 'aria-label': `Message ${item.index}` });
    radio.addEventListener('change', async () => {
      picked = { sig: item.sig, prevSig: item.prevSig, nextSig: item.nextSig, at: item.at, role: item.role, preview: item.preview, index: item.index };
      updatePickUi();
      updateCollectState();
      await sendToPage({ type: 'cc:selectMessage', selection: picked });
    });
    list.append(h('li', {}, h('label', { class: 'msg-row' }, radio,
      h('div', {},
        h('div', { class: 'msg-head' }, h('span', { class: 'msg-who' }, item.role === 'user' ? 'You' : 'AI'), h('span', {}, `#${item.index}`), item.attachments ? h('span', {}, `${item.attachments} attached`) : null),
        h('div', { class: 'msg-preview' }, item.preview || '(empty)')))));
  });
  updatePickUi();
}

async function showList() {
  loadingList = true;
  updatePickUi();
  $('pick-hint').textContent = 'Reading the chat… the page will scroll for a moment.';
  listTabId = await activeTabId();
  const reply = await sendToPage({ type: 'cc:listMessages' });
  loadingList = false;
  if (!reply || !reply.ok) {
    $('pick-hint').textContent = reply && reply.error === 'no-messages'
      ? 'No messages were found on this page. Run Site check below.'
      : 'Could not read the chat. Reload the page once and try again.';
    updatePickUi();
    return;
  }
  pickList = reply.messages;
  $('pick-hint').textContent = `${pickList.length} messages. Choose the one to start from; it is highlighted on the page.`;
  renderMessageList();
}

function scheduleStatus() {
  clearTimeout(statusTimer);
  statusTimer = setTimeout(refreshStatus, 150);
}

// ---------- collect tab ----------

function showResult(text, kind = '') {
  const box = $('collect-result');
  box.textContent = text;
  if (kind) box.dataset.kind = kind; else delete box.dataset.kind;
}

async function activeTabId() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab && tab.id != null ? tab.id : null;
}

const FAILURES = {
  'no-messages': 'No messages were found on this page. Run Site check below and send me the report.',
  busy: 'This chat is already being read.',
  'save-failed': 'Could not save the chat. Please try again.',
  'read-failed': 'Something went wrong while reading the chat. Run Site check below and send me the report.',
};

async function collectWholeChat() {
  const tabId = await activeTabId();
  if (tabId == null) return;
  collecting = true;
  updateCollectState();
  showResult('Reading the chat… the page will scroll for a moment.');
  let reply = null;
  try {
    const scope = scopeValue() === 'message' && picked ? { type: 'from', sig: picked.sig, prevSig: picked.prevSig, nextSig: picked.nextSig, at: picked.at } : undefined;
    reply = await chrome.tabs.sendMessage(tabId, { type: 'cc:collectWhole', scope });
  } catch {
    reply = null;
  }
  collecting = false;
  updateCollectState();
  if (!reply || !reply.ok) {
    showResult((reply && FAILURES[reply.error]) || 'Could not reach the chat page. Reload it once and try again.', 'error');
    return;
  }
  let copied = true;
  try { await navigator.clipboard.writeText(reply.entry.markdown); } catch { copied = false; }
  history = await getHistory();
  renderHistory();
  const what = reply.entry.mode === 'raw' ? 'the full transcript' : 'a short brief';
  const where = reply.from ? ` starting at message #${reply.from}` : '';
  const size = `${what}${where}, ${formatTokens(reply.entry.tokens)}, from ${reply.total} messages`;
  const parts = [copied ? `Copied ${size}.` : `Collected ${size}, but copying was blocked. Use Copy in History.`];
  parts.push(reply.saved ? 'Saved to History.' : 'It could not be saved to History because browser storage is full.');
  if (reply.warnings && reply.warnings.length) parts.push(reply.warnings[0]);
  showResult(parts.join(' '), copied && reply.saved ? '' : 'error');
}

async function runSiteCheck() {
  const tabId = await activeTabId();
  const output = $('check-output');
  output.hidden = false;
  output.textContent = 'Checking…';
  let reply = null;
  try { reply = await chrome.tabs.sendMessage(tabId, { type: 'cc:siteCheck' }); } catch { reply = null; }
  if (!reply || !reply.ok) {
    lastReport = '';
    output.textContent = 'Could not check this page. Reload it once and try again.';
    $('check-copy').hidden = true;
    return;
  }
  lastReport = reply.report.text;
  output.textContent = lastReport;
  $('check-copy').hidden = false;
}

function syncControls() {
  for (const input of document.querySelectorAll('input[name="preset"]')) {
    input.checked = input.value === settings.preset;
  }
  $('mode').value = settings.mode;
}

function showTab(name) {
  for (const id of ['collect', 'history']) {
    const selected = id === name;
    $(`tab-${id}`).setAttribute('aria-selected', String(selected));
    $(`view-${id}`).hidden = !selected;
  }
}

// ---------- history tab ----------

function renderHistory() {
  const list = $('history-list');
  list.replaceChildren();
  $('history-empty').hidden = history.length > 0;
  for (const entry of history) list.append(renderEntry(entry));
}

function renderEntry(entry) {
  const li = h('li', { class: 'entry' });

  if (renamingId === entry.id) {
    const input = h('input', { type: 'text', value: entry.title, maxlength: '120', 'aria-label': 'Title' });
    input.value = entry.title;
    const save = async () => {
      history = await renameHistoryEntry(entry.id, input.value);
      renamingId = null;
      renderHistory();
    };
    const cancel = () => { renamingId = null; renderHistory(); };
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') save();
      if (event.key === 'Escape') cancel();
    });
    li.append(
      h('div', { class: 'rename' },
        input,
        h('div', { class: 'rename-buttons' },
          h('button', { class: 'btn btn-primary', type: 'button', onclick: save }, 'Save title'),
          h('button', { class: 'btn', type: 'button', onclick: cancel }, 'Cancel'))));
    setTimeout(() => { input.focus(); input.select(); }, 0);
    return li;
  }

  const armed = armedDeleteId === entry.id;
  const copyButton = h('button', { class: 'btn-link', type: 'button' }, 'Copy');
  copyButton.addEventListener('click', () => copyText(entry.markdown, copyButton));

  li.append(
    h('div', { class: 'entry-title' }, entry.title),
    h('div', { class: 'entry-meta' },
      entry.site ? h('span', {}, entry.site) : null,
      h('time', { datetime: entry.createdAt }, formatDate(entry.createdAt)),
      h('span', {}, formatTokens(entry.tokens))),
    h('div', { class: 'entry-actions' },
      h('button', { class: 'btn-link', type: 'button', onclick: () => openPreview(entry) }, 'Preview'),
      copyButton,
      h('button', { class: 'btn-link', type: 'button', disabled: true, title: 'Dumping arrives in milestone M5' }, 'Dump'),
      h('button', { class: 'btn-link', type: 'button', onclick: () => download(entry) }, 'Download'),
      h('button', { class: 'btn-link', type: 'button', onclick: () => { renamingId = entry.id; renderHistory(); } }, 'Rename'),
      h('button', {
        class: 'btn-link danger', type: 'button',
        onclick: async () => {
          if (!armed) {
            armedDeleteId = entry.id;
            clearTimeout(armTimer);
            armTimer = setTimeout(() => { armedDeleteId = null; renderHistory(); }, 4000);
            renderHistory();
            return;
          }
          armedDeleteId = null;
          history = await deleteHistoryEntry(entry.id);
          renderHistory();
        },
      }, armed ? 'Click again to delete' : 'Delete')));
  return li;
}

function openPreview(entry) {
  previewEntry = entry;
  $('preview-title').textContent = entry.title;
  $('preview-meta').textContent = [entry.site, formatDate(entry.createdAt), formatTokens(entry.tokens)].filter(Boolean).join(', ');
  $('preview-text').textContent = entry.markdown;
  $('preview').showModal();
}

// ---------- start ----------

function wire() {
  const tabs = $('tab-collect').parentElement;
  $('tab-collect').addEventListener('click', () => showTab('collect'));
  $('tab-history').addEventListener('click', () => showTab('history'));
  tabs.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const next = $('tab-collect').getAttribute('aria-selected') === 'true' ? 'history' : 'collect';
    showTab(next);
    $(`tab-${next}`).focus();
  });

  $('open-settings').addEventListener('click', () => chrome.runtime.openOptionsPage());

  for (const input of document.querySelectorAll('input[name="preset"]')) {
    input.addEventListener('change', () => updateSettings({ preset: input.value }));
  }
  $('mode').addEventListener('change', (event) => updateSettings({ mode: event.target.value }));

  for (const input of document.querySelectorAll('input[name="scope"]')) input.addEventListener('change', () => { updatePickUi(); updateCollectState(); });
  $('pick-page').addEventListener('click', async () => {
    if (picking) { await sendToPage({ type: 'cc:cancelSelection' }); picking = false; picked = null; }
    else { await sendToPage({ type: 'cc:startSelection' }); picking = true; }
    updatePickUi();
    updateCollectState();
  });
  $('pick-list').addEventListener('click', showList);
  $('pick-clear').addEventListener('click', async () => {
    await sendToPage({ type: 'cc:cancelSelection' });
    picking = false;
    picked = null;
    updatePickUi();
    updateCollectState();
  });
  $('collect').addEventListener('click', collectWholeChat);
  $('check-run').addEventListener('click', runSiteCheck);
  $('check-copy').addEventListener('click', (event) => copyText(lastReport, event.currentTarget));
  chrome.runtime.onMessage.addListener((message) => {
    if (!message) return;
    if (message.type === 'cc:progress' && collecting) showResult(`Reading the chat… ${message.pct}%`);
    else if (message.type === 'cc:progress' && loadingList) $('pick-hint').textContent = `Reading the chat… ${message.pct}%`;
    else if (message.type === 'cc:selectionChanged') {
      picking = !!message.picking;
      picked = message.selection ? { ...message.selection, index: (pickList.find((x) => x.sig === message.selection.sig) || {}).index } : null;
      updatePickUi();
      updateCollectState();
    }
  });

  $('add-sample').addEventListener('click', async () => {
    sampleCount += 1;
    const entry = makeEntry({
      title: `Sample context for testing (${sampleCount})`,
      site: currentSite ? currentSite.name : 'Claude',
      mode: settings.mode,
      preset: settings.preset,
      markdown: SAMPLE_MARKDOWN,
    });
    history = await addHistoryEntry(entry);
    renderHistory();
    setNote('Sample entry added. Only the 10 newest entries are kept.');
  });

  const dialog = $('preview');
  $('preview-close').addEventListener('click', () => dialog.close());
  $('preview-copy').addEventListener('click', (event) => previewEntry && copyText(previewEntry.markdown, event.currentTarget));
  $('preview-download').addEventListener('click', () => previewEntry && download(previewEntry));

  chrome.tabs.onActivated.addListener(scheduleStatus);
  chrome.tabs.onUpdated.addListener((tabId, info) => { if (info.status === 'complete') scheduleStatus(); });
  window.addEventListener('focus', scheduleStatus);

  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== 'local') return;
    settings = await getSettings();
    history = await getHistory();
    syncControls();
    renderHistory();
    applyTheme(settings);
  });
}

async function init() {
  [settings, history] = await Promise.all([getSettings(), getHistory()]);
  syncControls();
  renderHistory();
  wire();
  await refreshStatus();
}

init();
