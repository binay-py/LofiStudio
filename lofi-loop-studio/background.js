// the toolbar button opens the studio; if a studio tab is already open it comes to the front instead of a second one starting
chrome.action.onClicked.addListener(async () => {
  try {
    const [open] = await chrome.runtime.getContexts({ contextTypes: ["TAB"] });
    if (open) { await chrome.tabs.update(open.tabId, { active: true }); await chrome.windows.update(open.windowId, { focused: true }); return; }
  } catch (_) { }
  chrome.tabs.create({ url: chrome.runtime.getURL("app.html") });
});
