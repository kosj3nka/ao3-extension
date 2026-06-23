window.ao3e = window.ao3e || {};

ao3e.DEFAULT_SETTINGS = {
  defaultLanguage: '',
  readingSpeedWpm: 238,
  useBrowserHistory: false,
  wordReplacer: [],
  blocked: {
    tags: [],
    characters: [],
    relationships: [],
    authors: []
  },
  blockedTagsScope: 'all',
  savedSearches: []
};

ao3e.storage = {
  _settings: null,

  async getSettings() {
    if (this._settings) return this._settings;
    const result = await chrome.storage.sync.get('settings');
    const saved = result.settings || {};
    this._settings = {
      ...ao3e.DEFAULT_SETTINGS,
      ...saved,
      blocked: { ...ao3e.DEFAULT_SETTINGS.blocked, ...(saved.blocked || {}) }
    };
    return this._settings;
  },

  async saveSettings(settings) {
    this._settings = settings;
    try {
      await chrome.storage.sync.set({ settings });
    } catch (e) {
      // Sync quota exceeded — fall back to local
      await chrome.storage.local.set({ settings });
    }
  },

  async getLocal(key) {
    const result = await chrome.storage.local.get(key);
    return result[key];
  },

  async setLocal(key, value) {
    await chrome.storage.local.set({ [key]: value });
  }
};
