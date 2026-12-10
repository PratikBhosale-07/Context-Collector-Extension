// Used by the side panel. In "Match the AI site" mode it asks the chat page
// (via its content script) for its colors and borrows them.
export async function getActiveTabColors() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || tab.id == null) return null;
    const reply = await chrome.tabs.sendMessage(tab.id, { type: 'cc:getPageTheme' });
    return reply && reply.ok ? reply.colors : null;
  } catch {
    return null; // not an AI chat tab, so there is no content script to ask
  }
}

export async function applyTheme(settings, root = document.documentElement) {
  if (settings.theme === 'site') {
    const colors = await getActiveTabColors();
    if (colors) {
      root.dataset.theme = 'site';
      root.style.setProperty('--site-bg', colors.bg);
      root.style.setProperty('--site-fg', colors.fg);
      root.style.colorScheme = colors.dark ? 'dark' : 'light';
      return true;
    }
  }
  delete root.dataset.theme;
  root.style.removeProperty('--site-bg');
  root.style.removeProperty('--site-fg');
  root.style.colorScheme = '';
  return false;
}
