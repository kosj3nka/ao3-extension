// ── Helpers ───────────────────────────────────────────────────────────────

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let _settings = null;
let _saveTimer = null;

async function loadSettings() {
  _settings = ao3e.normalizeSettings(await ao3eSettingsStore.load()); // from content/storage.js
  return _settings;
}

function scheduleSave() {
  clearTimeout(_saveTimer);
  _saveTimer = setTimeout(() => ao3eSettingsStore.save(_settings), 250);
}

// ── Tabs ──────────────────────────────────────────────────────────────────

function initTabs() {
  const tabs = $$('#tabs li');
  tabs.forEach(li => {
    li.querySelector('a').addEventListener('click', e => {
      e.preventDefault();
      switchTab(li.dataset.tab);
    });
  });
}

function switchTab(name) {
  $$('#tabs li').forEach(li => {
    const isActive = li.dataset.tab === name;
    li.classList.toggle('current', isActive);
    li.querySelector('a').tabIndex = isActive ? 0 : -1;
  });
  $$('.tab-content').forEach(el => {
    el.hidden = el.id !== `tab-${name}`;
  });
}

// ── Tab 1: Preferences ────────────────────────────────────────────────────

async function initLanguageDropdown() {
  const select = $('#default-language');

  // Prefer AO3's real language names harvested from a search-page visit (F4);
  // fall back to the bundled list for first run. We key on NAME, not id, because
  // AO3's option ids aren't guaranteed to match our bundled list.
  let languages = [];
  const cached = await chrome.storage.local.get('languageOptions');
  if (Array.isArray(cached.languageOptions) && cached.languageOptions.length) {
    languages = cached.languageOptions;
  } else {
    try {
      const resp = await fetch(chrome.runtime.getURL('data/languages.json'));
      languages = await resp.json();
    } catch {
      // languages.json unavailable — dropdown only has the "(none)" option
    }
  }

  languages.forEach(({ name }) => {
    const opt = document.createElement('option');
    opt.value = name;          // the name is matched against AO3's own <select> by F4
    opt.textContent = name;
    select.appendChild(opt);
  });

  select.value = _settings.defaultLanguage || '';
  select.addEventListener('change', () => {
    _settings.defaultLanguage = select.value;
    scheduleSave();
  });
}

function initReadingSpeed() {
  const slider = $('#reading-speed');
  const numInput = $('#reading-speed-value');
  slider.value = _settings.readingSpeedWpm;
  numInput.value = _settings.readingSpeedWpm;
  slider.addEventListener('input', () => {
    numInput.value = slider.value;
    _settings.readingSpeedWpm = Number(slider.value);
    scheduleSave();
  });
  numInput.addEventListener('input', () => {
    const v = Math.min(600, Math.max(100, Number(numInput.value) || 238));
    slider.value = v;
    _settings.readingSpeedWpm = v;
    scheduleSave();
  });
  numInput.addEventListener('blur', () => {
    numInput.value = _settings.readingSpeedWpm;
  });
}

function initBrowserHistory() {
  // Safari has no history API. Check the URL scheme rather than chrome.history,
  // which is also missing in Chrome/Firefox until the permission is granted.
  if (location.protocol === 'safari-web-extension:') {
    $('#browser-history-option').hidden = true;
    $('#browser-history-note').hidden = true;
    return;
  }

  const cb = $('#browser-history');
  cb.checked = _settings.useBrowserHistory;
  cb.addEventListener('change', async () => {
    if (cb.checked) {
      const granted = await chrome.permissions.request({ permissions: ['history'] });
      if (!granted) {
        cb.checked = false;
        return;
      }
    }
    _settings.useBrowserHistory = cb.checked;
    scheduleSave();
  });
}

async function initCacheStatus() {
  const statusEl = $('#cache-status');
  const syncedEl = $('#cache-synced'); // second line, before the Refresh link
  const refreshLink = $('#refresh-cache');

  function ago(ms) {
    const mins = Math.floor((Date.now() - ms) / 60000);
    if (mins < 1)  return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24)  return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  }

  let pollTimer = null;

  // Returns true while a crawl is running, here or in a History tab.
  async function renderStatus() {
    const { readWorkIds, historySync, historyCache, historyCrawl } = await chrome.storage.local.get(
      ['readWorkIds', 'historySync', 'historyCache', 'historyCrawl']);
    const count = readWorkIds ? Object.keys(readWorkIds).length : 0;

    const cooldown = await ao3eLimits.cooldown();

    // Either the service worker or the History page can finish the job; the History
    // page stops at 200 pages, which may not be the end.
    const finished = historySync?.backfillDone
                  || (historyCache?.complete && historyCache.lastPageFetched < 200);
    const running  = !cooldown && historyCrawl?.until > Date.now();
    const progress = finished ? '' : running ? ' (indexing…)' : ' (not finished)';
    statusEl.textContent = count
      ? `${count} read work${count === 1 ? '' : 's'}${progress}`
      : 'Not synced yet — open AO3 while logged in';

    if (cooldown) {
      const { why, left } = ao3eLimits.describe(cooldown);
      syncedEl.textContent = `${why}, try again in ${left} — `;
    } else {
      syncedEl.textContent = count && historySync?.lastRunAt ? `synced ${ago(historySync.lastRunAt)} — ` : '';
    }
    return running;
  }

  // While a crawl is running, re-read every 3s so the count climbs live.
  function watchProgress() {
    if (pollTimer) return;
    pollTimer = setInterval(async () => {
      if (!await renderStatus()) { clearInterval(pollTimer); pollTimer = null; }
    }, 3000);
  }

  if (await renderStatus()) watchProgress();

  refreshLink.addEventListener('click', async e => {
    e.preventDefault();
    if (await ao3eLimits.cooldown()) { renderStatus(); return; } // nothing would be sent
    chrome.runtime.sendMessage({ type: 'REFRESH_HISTORY_CACHE' });
    syncedEl.textContent = 'syncing… — ';
    watchProgress();
  });

  const infoBtn = $('#cache-info-btn');
  infoBtn.addEventListener('click', () => {
    const info = $('#cache-info');
    info.hidden = !info.hidden;
    infoBtn.setAttribute('aria-expanded', String(!info.hidden));
  });
}

// ── Tab 1: Block lists ────────────────────────────────────────────────────

function initBlockedTagsScope() {
  const radios = $$('input[name="blocked-tags-scope"]');
  radios.forEach(r => {
    r.checked = r.value === (_settings.blockedTagsScope || 'all');
    r.addEventListener('change', () => {
      _settings.blockedTagsScope = r.value;
      scheduleSave();
    });
  });
}

function renderChipList(containerId, items, onRemove) {
  const container = $(`#${containerId}`);
  container.innerHTML = '';
  items.forEach((item, i) => {
    const chip = document.createElement('span');
    chip.className = 'ao3e-chip';
    chip.innerHTML = `<span title="${escHtml(item)}">${escHtml(item)}</span>
      <button class="ao3e-chip-remove" aria-label="Remove ${escHtml(item)}">×</button>`;
    chip.querySelector('button').addEventListener('click', () => onRemove(i));
    container.appendChild(chip);
  });
}

function initBlockList({ inputId, addBtnId, dropdownId, listId, blockKey, autocompleteEndpoint }) {
  const input = $(`#${inputId}`);
  const addBtn = $(`#${addBtnId}`);
  const dropdown = dropdownId ? $(`#${dropdownId}`) : null;
  let acTimer = null;

  function renderList() {
    renderChipList(listId, _settings.blocked[blockKey], idx => {
      _settings.blocked[blockKey].splice(idx, 1);
      scheduleSave();
      renderList();
    });
  }
  renderList();

  input.addEventListener('input', () => {
    const val = input.value.trim();
    addBtn.disabled = !val;

    if (!dropdown || !autocompleteEndpoint || val.length < 2) {
      if (dropdown) dropdown.hidden = true;
      return;
    }

    clearTimeout(acTimer);
    acTimer = setTimeout(() => fetchAutocomplete(val, autocompleteEndpoint, dropdown), 250);
  });

  function commitAdd(value) {
    const trimmed = value.trim();
    if (!trimmed) return;
    if (!_settings.blocked[blockKey].includes(trimmed)) {
      _settings.blocked[blockKey].push(trimmed);
      scheduleSave();
      renderList();
    }
    input.value = '';
    addBtn.disabled = true;
    if (dropdown) dropdown.hidden = true;
  }

  addBtn.addEventListener('click', () => commitAdd(input.value));
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') commitAdd(input.value);
    if (e.key === 'Escape' && dropdown) dropdown.hidden = true;
  });

  if (dropdown) {
    dropdown.addEventListener('click', e => {
      const li = e.target.closest('li');
      if (li) commitAdd(li.dataset.value || li.textContent);
    });
  }
}

async function fetchAutocomplete(term, endpoint, dropdown) {
  try {
    const url = `https://archiveofourown.org/autocomplete/${endpoint}?term=${encodeURIComponent(term)}`;
    const resp = await fetch(url);
    const data = await resp.json();
    dropdown.innerHTML = '';
    (Array.isArray(data) ? data : data.results || []).slice(0, 8).forEach(item => {
      const label = typeof item === 'string' ? item : (item.name || item.label || item.value);
      const li = document.createElement('li');
      li.dataset.value = label;
      li.textContent = label;
      dropdown.appendChild(li);
    });
    dropdown.hidden = dropdown.children.length === 0;
  } catch {
    dropdown.hidden = true;
  }
}

// ── Tab 2: Saved searches ─────────────────────────────────────────────────

const SAVED_RATING_NAMES   = { '9': 'Not Rated', '10': 'General Audiences', '11': 'Teen And Up Audiences', '12': 'Mature', '13': 'Explicit' };
const SAVED_WARNING_NAMES  = { '14': 'Choose Not To Use Archive Warnings', '16': 'No Archive Warnings Apply', '17': 'Graphic Depictions Of Violence', '18': 'Major Character Death', '19': 'Rape/Non-Con', '20': 'Underage' };
const SAVED_CATEGORY_NAMES = { '21': 'F/F', '22': 'F/M', '23': 'Gen', '24': 'M/M', '25': 'Multi', '116': 'Other' };

// Parse a saved search URL into {label, value} rows in AO3 form order.
async function summarizeSearch(url) {
  let params;
  try { params = new URL(url).searchParams; } catch { return []; }

  // AO3 uses both `work_search[k]` (single string, comma-separated) and
  // `work_search[k][]` (array, one entry per item) depending on the input type.
  // Text inputs (fandom_names etc.) use the string form; checkboxes use the array form.
  // We check both so saves work regardless of which the form submits.
  const ws    = k => params.get(`work_search[${k}]`) || '';
  const wsAll = k => params.getAll(`work_search[${k}][]`);
  const csv   = v => v.split(',').map(s => s.trim()).filter(Boolean);
  // Collect tag values from both notations, deduped.
  const tags  = k => [...new Set([...csv(ws(k)), ...wsAll(k)])];

  const langMap = {};
  const cached = await chrome.storage.local.get('languageOptions');
  (cached.languageOptions || []).forEach(o => { langMap[o.id] = o.name; });

  const rows = [];
  const add = (label, value) => { if (value) rows.push({ label, value }); };

  // Text fields — AO3 form order
  add('Any field',  ws('query'));
  add('Title',      ws('title'));
  add('Author',     ws('creators'));
  add('Date',       ws('revised_at'));
  add('Word count', ws('word_count'));

  const lang = ws('language_id');
  if (lang) add('Language', langMap[lang] || `#${lang}`);

  // Tag fields (handle both string and array notation)
  const fandoms = tags('fandom_names');
  if (fandoms.length) add('Fandoms', fandoms.join(', '));

  const ratingIds = wsAll('rating_ids');
  if (ratingIds.length) add('Ratings', ratingIds.map(id => SAVED_RATING_NAMES[id] || `#${id}`).join(', '));

  const warnIds = wsAll('archive_warning_ids');
  if (warnIds.length) add('Warnings', warnIds.map(id => SAVED_WARNING_NAMES[id] || `#${id}`).join(', '));

  const catIds = wsAll('category_ids');
  if (catIds.length) add('Categories', catIds.map(id => SAVED_CATEGORY_NAMES[id] || `#${id}`).join(', '));

  // F19 main characters first, then remaining characters (deduped)
  const mainChars = csv(params.get('ao3e_main_characters') || '');
  if (mainChars.length) add(mainChars.length > 1 ? 'Main characters' : 'Main character', mainChars.join(', '));
  const chars = tags('character_names').filter(c => !mainChars.includes(c));
  if (chars.length) add('Characters', chars.join(', '));

  // F3 main ship first, then remaining relationships (deduped)
  const mainShips = csv(params.get('ao3e_main_ship') || '');
  if (mainShips.length) add(mainShips.length > 1 ? 'Main ships' : 'Main ship', mainShips.join(', '));
  const otherShips = tags('relationship_names').filter(s => !mainShips.includes(s));
  if (otherShips.length) add('Relationships', otherShips.join(', '));

  // F2 OR-tag mode stores originals in ao3e_or_tags; freeform_names may be absent
  const orTags = params.get('ao3e_or_tags') || '';
  const freeTags = tags('freeform_names');
  if (orTags) add('Additional tags (OR)', csv(orTags).join(', '));
  else if (freeTags.length) add('Additional tags', freeTags.join(', '));

  // Stats / number ranges
  add('Hits',      ws('hits'));
  add('Kudos',     ws('kudos_count'));
  add('Comments',  ws('comments_count'));
  add('Bookmarks', ws('bookmarks_count'));

  // Completion / crossover / single-chapter
  const complete = ws('complete');
  if (complete === 'T') add('Completion', 'Complete works only');
  else if (complete === 'F') add('Completion', 'In-progress only');

  const crossover = ws('crossover');
  if (crossover === 'T') add('Crossovers', 'Only crossovers');
  else if (crossover === 'F') add('Crossovers', 'Exclude crossovers');

  if (ws('single_chapter')) add('Single chapter', 'Yes');

  // Extension-specific filters
  const ao3eRatings = params.get('ao3e_ratings') || '';
  if (ao3eRatings) add('Rating filter (ext)', ao3eRatings);
  if (params.get('ao3e_hide_single') === '1') add('Hide single-chapter', 'Yes');
  if (params.get('ao3e_hide_read'))           add('Hide read works', 'Yes');

  // Sort
  const sortCol = ws('sort_column');
  if (sortCol) {
    const dir = ws('sort_direction');
    add('Sort by', dir ? `${sortCol} (${dir})` : sortCol);
  }

  return rows;
}

async function renderSavedSummary(search) {
  const rows = await summarizeSearch(search.url);
  let html;
  if (rows.length) {
    html = '<ul class="ao3e-saved-filters">' +
      rows.map(r =>
        `<li><span class="ao3e-filter-label">${escHtml(r.label)}:</span> ${escHtml(r.value)}</li>`
      ).join('') +
      '</ul>';
  } else {
    html = '<p class="ao3e-saved-no-filters">All works (no filters set).</p>';
  }
  return html + `<p class="ao3e-saved-open"><a href="${escHtml(search.url)}" target="_blank">Open / re-run search ↗</a></p>`;
}

function renderSaved() {
  const emptyMsg = $('#saved-empty');
  const list = $('#saved-list');
  const searches = _settings.savedSearches || [];
  emptyMsg.hidden = searches.length > 0;
  list.innerHTML = '';

  searches.forEach((search, i) => {
    const li = document.createElement('li');
    li.className = 'ao3e-saved-row';

    const header = document.createElement('div');
    header.className = 'ao3e-saved-header';

    const toggle = document.createElement('button');
    toggle.className = 'ao3e-saved-toggle';
    toggle.textContent = `▸ ${search.name}`;

    if (search.newCount > 0) {
      const badge = document.createElement('span');
      badge.className = 'ao3e-saved-badge';
      badge.textContent = `+${search.newCount}`;
      header.appendChild(badge);
    }

    const del = document.createElement('button');
    del.className = 'ao3e-saved-delete';
    del.title = 'Delete';
    del.textContent = '×';
    del.addEventListener('click', () => {
      if (confirm(`Delete "${search.name}"?`)) {
        _settings.savedSearches.splice(i, 1);
        scheduleSave();
        renderSaved();
      }
    });

    header.prepend(toggle);
    header.appendChild(del);

    const body = document.createElement('div');
    body.className = 'ao3e-saved-body';
    body.hidden = true;
    body.innerHTML = '<p>Loading…</p>';
    let loaded = false;

    toggle.addEventListener('click', async () => {
      const open = body.hidden;
      body.hidden = !open;
      toggle.textContent = (open ? '▾ ' : '▸ ') + search.name;
      if (open && !loaded) {
        loaded = true;
        body.innerHTML = await renderSavedSummary(search);
      }
    });

    li.appendChild(header);
    li.appendChild(body);
    list.appendChild(li);
  });
}

// ── Tab 3: Word replacer ──────────────────────────────────────────────────

function renderWrList() {
  const ul = $('#wr-list');
  ul.innerHTML = '';
  (_settings.wordReplacer || []).forEach((pair, i) => {
    const li = document.createElement('li');
    li.innerHTML = `
      <span class="ao3e-wr-find">"${escHtml(pair.find)}"</span>
      <span class="ao3e-wr-arrow">→</span>
      <span class="ao3e-wr-replace">"${escHtml(pair.replace)}"</span>`;
    const rm = document.createElement('button');
    rm.className = 'ao3e-chip-remove';
    rm.title = 'Remove';
    rm.textContent = '×';
    rm.addEventListener('click', () => {
      _settings.wordReplacer.splice(i, 1);
      scheduleSave();
      renderWrList();
    });
    li.appendChild(rm);
    ul.appendChild(li);
  });
}

function initWordReplacer() {
  const findInput = $('#wr-find');
  const replaceInput = $('#wr-replace');
  const addBtn = $('#wr-add');

  renderWrList();

  function updateAddBtn() {
    addBtn.disabled = !findInput.value.trim() || !replaceInput.value.trim();
  }

  findInput.addEventListener('input', updateAddBtn);
  replaceInput.addEventListener('input', updateAddBtn);

  addBtn.addEventListener('click', () => {
    const find = findInput.value.trim();
    const replace = replaceInput.value.trim();
    if (!find || !replace) return;
    _settings.wordReplacer = _settings.wordReplacer || [];
    _settings.wordReplacer.push({ find, replace });
    scheduleSave();
    renderWrList();
    findInput.value = '';
    replaceInput.value = '';
    addBtn.disabled = true;
  });

  [findInput, replaceInput].forEach(el => {
    el.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !addBtn.disabled) addBtn.click();
    });
  });
}

// ── Tab 4: AO3 Wrapped ────────────────────────────────────────────────────

async function initWrapped() {
  // readWorkIds is the full list of read works (same source as "History cache").
  // historyBlurbs holds the details (words etc.) and can lag behind it.
  const local = await chrome.storage.local.get(['historyBlurbs', 'readWorkIds', 'username']);
  const blurbs = local.historyBlurbs || {};
  const reads  = local.readWorkIds   || {};
  const allIds = [...new Set([...Object.keys(blurbs), ...Object.keys(reads)])];

  // Year a work was last read, or null if unknown. AO3 dates are whole minutes;
  // anything else in readWorkIds is a "now" placeholder, not a real visit date.
  const yearOf = id => {
    const ts = Math.max(blurbs[id]?.lastVisited || 0, reads[id] % 60000 === 0 ? reads[id] : 0);
    return ts ? new Date(ts).getFullYear() : null;
  };

  const emptyEl = $('#wrapped-empty');
  const statsEl = $('#wrapped-stats');
  const yearSelect = $('#wrapped-year');

  if (!Object.keys(blurbs).length && !Object.keys(reads).length) {
    emptyEl.hidden = false;
    return;
  }

  emptyEl.hidden = true;

  // Populate year dropdown
  const years = [...new Set(
    allIds.map(yearOf).filter(Boolean)
  )].sort((a, b) => b - a);

  years.forEach(y => {
    const opt = document.createElement('option');
    opt.value = y;
    opt.textContent = y;
    yearSelect.appendChild(opt);
  });

  function renderStats(year) {
    const ids = allIds.filter(id => year === 'all' || yearOf(id) === Number(year));
    const entries = ids.map(id => blurbs[id]).filter(Boolean);

    const ficsRead = ids.length;
    const wordsRead = entries.reduce((sum, b) => sum + (b.words || 0), 0);
    const wpm = _settings.readingSpeedWpm || 238;
    const totalMin = Math.round(wordsRead / wpm);
    const hours = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    const timeStr = hours > 0 ? `${hours}h ${mins > 0 ? mins + 'm' : ''}`.trim() : `${mins}m`;

    statsEl.innerHTML = `
      <div class="ao3e-stats-grid">
        <div class="ao3e-stat-row">
          <span class="ao3e-stat-label">Fics read:</span>
          <span class="ao3e-stat-value">${ficsRead.toLocaleString()}</span>
        </div>
        <div class="ao3e-stat-row">
          <span class="ao3e-stat-label">Words read:</span>
          <span class="ao3e-stat-value">${wordsRead.toLocaleString()}</span>
        </div>
        <div class="ao3e-stat-row">
          <span class="ao3e-stat-label">Estimated time:</span>
          <span class="ao3e-stat-value">${timeStr}</span>
        </div>
      </div>
      ${entries.length < ficsRead ? `<p class="ao3e-empty">
        Words and time cover ${entries.length.toLocaleString()} of ${ficsRead.toLocaleString()} fics so far.
        <a href="https://archiveofourown.org/users/${encodeURIComponent(local.username || '')}/readings" target="_blank">Open your AO3 History</a> to index the rest.
      </p>` : ''}`;
  }

  renderStats('all');
  yearSelect.addEventListener('change', () => renderStats(yearSelect.value));

  $('#open-wrapup').addEventListener('click', () => {
    chrome.tabs.create({
      url: chrome.runtime.getURL(`pages/wrapup.html?year=${yearSelect.value}`)
    });
  });
}

// ── Footer ────────────────────────────────────────────────────────────────

function initFooter() {
  const toggle = $('#read-more-toggle');
  const content = $('#read-more-content');
  let open = false;

  toggle.addEventListener('click', () => {
    open = !open;
    content.hidden = !open;
    toggle.textContent = open ? 'Read less ▴' : 'Read more ▾';
  });

  $('#open-history-link')?.addEventListener('click', e => {
    e.preventDefault();
    chrome.storage.local.get('username', ({ username }) => {
      const user = username || '';
      chrome.tabs.create({ url: `https://archiveofourown.org/users/${user}/readings` });
    });
  });
}

// ── Utility ───────────────────────────────────────────────────────────────

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ── Init ──────────────────────────────────────────────────────────────────

(async () => {
  await loadSettings();

  initTabs();

  // Tab 1 — Preferences
  await initLanguageDropdown();
  initReadingSpeed();
  initBrowserHistory();
  await initCacheStatus();

  // Tab 1 — Block lists
  initBlockedTagsScope();
  initBlockList({ inputId: 'block-tag-input',    addBtnId: 'block-tag-add',    dropdownId: 'block-tag-dropdown',  listId: 'blocked-tags-list',    blockKey: 'tags',          autocompleteEndpoint: 'freeform' });
  initBlockList({ inputId: 'block-char-input',   addBtnId: 'block-char-add',   dropdownId: 'block-char-dropdown', listId: 'blocked-chars-list',   blockKey: 'characters',    autocompleteEndpoint: 'character' });
  initBlockList({ inputId: 'block-rel-input',    addBtnId: 'block-rel-add',    dropdownId: 'block-rel-dropdown',  listId: 'blocked-rels-list',    blockKey: 'relationships', autocompleteEndpoint: 'relationship' });
  initBlockList({ inputId: 'block-fandom-input', addBtnId: 'block-fandom-add', dropdownId: 'block-fandom-dropdown', listId: 'blocked-fandoms-list', blockKey: 'fandoms',     autocompleteEndpoint: 'fandom' });
  initBlockList({ inputId: 'block-author-input', addBtnId: 'block-author-add', dropdownId: null,                  listId: 'blocked-authors-list', blockKey: 'authors',       autocompleteEndpoint: null });

  // Tab 2 — Saved
  renderSaved();
  // F14: refresh "new" counts in the background, then re-render once they land.
  chrome.runtime.sendMessage({ type: 'CHECK_SAVED_SEARCHES' }).catch(() => {});
  setTimeout(async () => {
    const settings = await ao3eSettingsStore.load();
    if (settings?.savedSearches) { _settings.savedSearches = ao3e.normalizeSettings(settings).savedSearches; renderSaved(); }
  }, 4000);

  // Tab 3 — Word replacer
  initWordReplacer();

  // Tab 4 — Wrapped
  await initWrapped();

  initFooter();
})();
