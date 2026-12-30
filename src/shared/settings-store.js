// ─────────────────────────────────────────────────────────────────────────────
//  Where settings are saved. Loaded by the service worker, content scripts, popup
//  and Wrapped page; all of them must read and write settings through this.
//
//  Settings live in chrome.storage.sync, which rejects anything over about 8 KB.
//  Such a save goes to chrome.storage.local instead, so either copy may be the
//  current one: settings.savedAt tells which.
// ─────────────────────────────────────────────────────────────────────────────
self.ao3eSettingsStore = {
  // The newer copy, or undefined if nothing was saved yet. Copies from versions
  // without savedAt can't be compared; sync wins then, as it did in those versions.
  async load() {
    const [{ settings: synced }, { settings: local }] = await Promise.all([
      chrome.storage.sync.get('settings'),
      chrome.storage.local.get('settings')
    ]);
    if (!synced || !local) return synced || local;
    return (local.savedAt || 0) > (synced.savedAt || 0) ? local : synced;
  },

  // `automatic`: not a change by the user (e.g. new-work counts). It only just
  // outranks the copy it was based on, so that a routine check on another device
  // can't outrank settings the user changed here.
  async save(settings, { automatic = false } = {}) {
    const next = (settings.savedAt || 0) + 1;
    settings.savedAt = automatic ? next : Math.max(Date.now(), next);
    try {
      await chrome.storage.sync.set({ settings });
    } catch {
      // Too big for sync, or sync is unavailable
      await chrome.storage.local.set({ settings });
    }
  }
};
