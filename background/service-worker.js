// Background service worker. It:
//  - makes the toolbar icon open the side panel,
//  - hands saved settings to the chat-page script,
//  - opens the side panel or settings page when the floating button asks,
//  - builds and saves the transcript of a collected chat.
import { getSettings, addHistoryEntry } from '../shared/storage.js';
import { makeEntry } from '../core/history.js';
import { buildCollected } from '../core/collected.js';

// Builds the context for a collected chat (a short brief, or the full transcript in "raw" mode) and saves it.
async function saveCollected(payload) {
  const now = new Date();
  const settings = await getSettings();
  const built = buildCollected({ payload, settings, now });
  if (!built) return { ok: false, error: 'no-messages' };
  const entry = makeEntry({ title: built.title, site: String(payload.siteName || 'Chat').slice(0, 40), mode: built.mode, preset: built.preset, markdown: built.markdown, now });
  let saved = true;
  try { await addHistoryEntry(entry); } catch { saved = false; } // for example, browser storage is full
  return { ok: true, entry, saved, quickCheck: built.quickCheck, messagesRead: built.messageCount, scope: built.scope };
}

function enableSidePanelOnIconClick() {
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }
}

enableSidePanelOnIconClick();
chrome.runtime.onInstalled.addListener(enableSidePanelOnIconClick);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !message || typeof message.type !== 'string') return false;

  switch (message.type) {
    case 'cc:getSettings':
      getSettings()
        .then((settings) => sendResponse({ ok: true, settings }))
        .catch((error) => sendResponse({ ok: false, error: String(error) }));
      return true; // answer arrives later

    case 'cc:openSidePanel': {
      const tabId = sender.tab && sender.tab.id;
      if (tabId == null || !chrome.sidePanel || !chrome.sidePanel.open) {
        sendResponse({ ok: false, error: 'The side panel cannot be opened from here.' });
        return false;
      }
      // Chrome only opens the panel in response to a user action, so call it right away.
      chrome.sidePanel
        .open({ tabId })
        .then(() => sendResponse({ ok: true }))
        .catch((error) => sendResponse({ ok: false, error: String(error) }));
      return true;
    }

    case 'cc:saveCollected':
      saveCollected(message.payload)
        .then(sendResponse)
        .catch((error) => sendResponse({ ok: false, error: String(error) }));
      return true;

    case 'cc:openSettings':
      chrome.runtime
        .openOptionsPage()
        .then(() => sendResponse({ ok: true }))
        .catch((error) => sendResponse({ ok: false, error: String(error) }));
      return true;

    default:
      return false;
  }
});
