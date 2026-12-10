// Starts the floating button on the chat page and answers the side panel.
(function () {
  'use strict';
  const CC = globalThis.CC;
  if (!CC || !CC.ui || window.top !== window || CC.started) return;
  CC.started = true;

  const site = CC.sites.detectSite();
  CC.ui.start(site);

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message.type !== 'string') return false;

    if (message.type === 'cc:ping') {
      sendResponse({
        ok: true,
        site: site ? { id: site.id, name: site.name } : null,
        version: chrome.runtime.getManifest().version,
      });
    } else if (message.type === 'cc:getPageTheme') {
      sendResponse({ ok: true, colors: CC.pageTheme.readPageColors() });
    } else if (message.type === 'cc:collectWhole') {
      const onProgress = (pct) => { chrome.runtime.sendMessage({ type: 'cc:progress', pct }).catch(() => {}); };
      CC.actions.collectWhole({ onProgress, scope: message.scope }).then(sendResponse);
      return true; // the answer arrives when reading is done
    } else if (message.type === 'cc:listMessages') {
      const onProgress = (pct) => { chrome.runtime.sendMessage({ type: 'cc:progress', pct }).catch(() => {}); };
      CC.actions.listMessages({ onProgress }).then(sendResponse);
      return true;
    } else if (message.type === 'cc:startSelection') {
      CC.selection.start();
      sendResponse({ ok: true });
    } else if (message.type === 'cc:cancelSelection') {
      CC.selection.cancel();
      sendResponse({ ok: true });
    } else if (message.type === 'cc:selectMessage') {
      CC.selection.set(message.selection).then((found) => sendResponse({ ok: true, found }));
      return true;
    } else if (message.type === 'cc:getSelection') {
      sendResponse({ ok: true, ...CC.selection.state() });
    } else if (message.type === 'cc:siteCheck') {
      try { sendResponse({ ok: true, report: CC.actions.siteCheck() }); }
      catch (error) { sendResponse({ ok: false, error: String(error && error.message ? error.message : error) }); }
    }
    return false;
  });
})();
