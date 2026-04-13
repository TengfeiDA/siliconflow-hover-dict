// Background service worker.
// Currently only provides a helper for the popup to toggle the enabled origin list.
// Content scripts read `enabledOrigins` directly from chrome.storage.local.

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['enabledOrigins', 'model', 'temperature'], (cfg) => {
    const patch = {};
    if (!Array.isArray(cfg.enabledOrigins)) patch.enabledOrigins = [];
    if (!cfg.model) patch.model = 'Qwen/Qwen2.5-72B-Instruct';
    if (cfg.temperature == null) patch.temperature = 0.2;
    if (Object.keys(patch).length) chrome.storage.local.set(patch);
  });
});
