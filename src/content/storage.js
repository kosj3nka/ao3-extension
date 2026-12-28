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

// Merge saved settings over the defaults. Also used by the popup.
//
// Safari returns every stored empty array as the SAME array object, so pushing to
// one list (e.g. wordReplacer) would also push to every other empty list. Building
// a new array per list prevents that; the filters drop entries that older versions
// already saved to the wrong list.
ao3e.normalizeSettings = saved => {
  const s = JSON.parse(JSON.stringify({ ...ao3e.DEFAULT_SETTINGS, ...(saved || {}) }));
  const list = (value, isValid) => (Array.isArray(value) ? value : []).filter(isValid);
  const isText = v => typeof v === 'string';

  s.wordReplacer  = list(s.wordReplacer,  p => isText(p?.find) && isText(p?.replace));
  s.savedSearches = list(s.savedSearches, q => isText(q?.url));
  s.blocked = Object.fromEntries(Object.keys(ao3e.DEFAULT_SETTINGS.blocked)
    .map(key => [key, list(s.blocked?.[key], isText)]));
  return s;
};

ao3e.storage = {
  _settings: null,

  async getSettings() {
    if (this._settings) return this._settings;
    const result = await chrome.storage.sync.get('settings');
    this._settings = ao3e.normalizeSettings(result.settings);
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
