window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F16 — Filter/sort controls above the AO3 History page list.
// Reads from F15's historyBlurbs cache. When any control is non-default,
// hides AO3's native list and renders a custom one with AO3's own CSS classes.
ao3e.features.historyFilter = {
  _blurbs:      {},
  _cache:       null,
  _username:    null,
  _query:       '',
  _fandom:      '',
  _ship:        '',
  _sort:        'lastVisited',
  _page:        1,
  _matches:     null, // number of filter matches, null when no filter is active
  _PER_PAGE:    20,
  _nativeList:  null,
  _nativePag:   null,
  _statusEl:    null,
  _resetBtn:    null,
  _resultList:  null,
  _resultPag:   null,

  async init(settings) {
    this._nativeList = document.querySelector('li.work.blurb')?.closest('ol');
    if (!this._nativeList) return;
    this._nativePag = document.querySelector('#main .pagination');

    const data = await chrome.storage.local.get(['historyBlurbs', 'historyCache', 'username']);
    this._blurbs   = data.historyBlurbs || {};
    this._cache    = data.historyCache  || null;
    this._username = data.username      || null;

    this._buildControls();
    this._updateStatus();

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.historyBlurbs) this._blurbs = changes.historyBlurbs.newValue || {};
      if (changes.historyCache)  this._cache  = changes.historyCache.newValue  || null;
      this._updateStatus();
      if (changes.historyBlurbs) {
        this._repopulateDropdowns();
        if (this._isFilterActive()) this._render();
      }
    });
  },

  _buildControls() {
    const fs = document.createElement('fieldset');
    fs.id = 'ao3e-history-filter';
    fs.innerHTML = `
      <legend>Filter History</legend>
      <dl>
        <dt><label for="ao3e-hf-q">Search</label></dt>
        <dd>
          <input type="text" id="ao3e-hf-q"
                 placeholder="title, author, tag, ship, fandom…"
                 style="width:100%;max-width:420px">
        </dd>
        <dt><label for="ao3e-hf-fandom">Fandom</label></dt>
        <dd style="display:flex;gap:0.5em;flex-wrap:wrap;align-items:center">
          <select id="ao3e-hf-fandom"><option value="">Any fandom</option></select>
          <select id="ao3e-hf-ship"><option value="">Any ship</option></select>
        </dd>
        <dt><label for="ao3e-hf-sort">Sort</label></dt>
        <dd style="display:flex;gap:0.5em;flex-wrap:wrap;align-items:center">
          <select id="ao3e-hf-sort">
            <option value="lastVisited">Last visited</option>
            <option value="titleAZ">Title A–Z</option>
            <option value="wordsDesc">Word count ↓</option>
            <option value="wordsAsc">Word count ↑</option>
            <option value="visitsDesc">Visits ↓</option>
          </select>
          <a class="button" id="ao3e-hf-refresh" href="#">↻ Refresh</a>
          <a class="button" id="ao3e-hf-wrapup" href="#">📊 Year in Review</a>
          <button type="button" class="button" id="ao3e-hf-reset" hidden>✕ Reset filters</button>
        </dd>
        <dt></dt>
        <dd id="ao3e-hf-status" style="color:#666;font-style:italic;font-size:0.9em"></dd>
      </dl>
    `;
    this._nativeList.parentNode.insertBefore(fs, this._nativeList);
    this._statusEl = document.getElementById('ao3e-hf-status');
    this._resetBtn = document.getElementById('ao3e-hf-reset');

    this._populateDropdowns();

    document.getElementById('ao3e-hf-q').addEventListener('input', e => {
      this._query = e.target.value.toLowerCase();
      this._page = 1;
      this._render();
    });
    document.getElementById('ao3e-hf-fandom').addEventListener('change', e => {
      this._fandom = e.target.value;
      this._page = 1;
      this._render();
    });
    document.getElementById('ao3e-hf-ship').addEventListener('change', e => {
      this._ship = e.target.value;
      this._page = 1;
      this._render();
    });
    document.getElementById('ao3e-hf-sort').addEventListener('change', e => {
      this._sort = e.target.value;
      this._page = 1;
      this._render();
    });
    document.getElementById('ao3e-hf-refresh').addEventListener('click', e => {
      e.preventDefault();
      this._manualRefresh();
    });
    document.getElementById('ao3e-hf-wrapup').addEventListener('click', e => {
      e.preventDefault();
      window.open(chrome.runtime.getURL('pages/wrapup.html'));
    });
    this._resetBtn.addEventListener('click', () => this._reset());
  },

  _reset() {
    this._query  = '';
    this._fandom = '';
    this._ship   = '';
    this._sort   = 'lastVisited';
    this._page   = 1;
    document.getElementById('ao3e-hf-q').value     = '';
    document.getElementById('ao3e-hf-fandom').value = '';
    document.getElementById('ao3e-hf-ship').value   = '';
    document.getElementById('ao3e-hf-sort').value   = 'lastVisited';
    this._render();
  },

  _populateDropdowns() {
    const fandoms = {}, ships = {};
    for (const b of Object.values(this._blurbs)) {
      for (const f of b.fandoms      || []) fandoms[f] = (fandoms[f] || 0) + 1;
      for (const s of b.relationships || []) ships[s]  = (ships[s]  || 0) + 1;
    }
    const top = (map, n) =>
      Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
    this._fillSelect('ao3e-hf-fandom', top(fandoms, 50), 'Any fandom');
    this._fillSelect('ao3e-hf-ship',   top(ships,   50), 'Any ship');
  },

  _repopulateDropdowns() {
    const prevFandom = this._fandom;
    const prevShip   = this._ship;
    this._populateDropdowns();
    const fEl = document.getElementById('ao3e-hf-fandom');
    const sEl = document.getElementById('ao3e-hf-ship');
    if (fEl && prevFandom) fEl.value = prevFandom;
    if (sEl && prevShip)   sEl.value = prevShip;
  },

  _fillSelect(id, items, blankLabel) {
    const el = document.getElementById(id);
    if (!el) return;
    const prev = el.value;
    el.innerHTML = `<option value="">${blankLabel}</option>`;
    for (const item of items) {
      const opt = document.createElement('option');
      opt.value = opt.textContent = item;
      el.appendChild(opt);
    }
    if (prev) el.value = prev;
  },

  _isFilterActive() {
    return !!(this._query || this._fandom || this._ship || this._sort !== 'lastVisited');
  },

  _getFiltered() {
    let works = Object.values(this._blurbs).filter(b => b.title);
    if (this._query) {
      const q = this._query;
      works = works.filter(b =>
        [b.title, ...b.authors||[], ...b.fandoms||[], ...b.relationships||[],
         ...b.characters||[], ...b.freeforms||[]]
          .some(s => s && s.toLowerCase().includes(q))
      );
    }
    if (this._fandom) works = works.filter(b => (b.fandoms||[]).includes(this._fandom));
    if (this._ship)   works = works.filter(b => (b.relationships||[]).includes(this._ship));

    switch (this._sort) {
      case 'titleAZ':    works.sort((a, b) => (a.title||'').localeCompare(b.title||'')); break;
      case 'wordsDesc':  works.sort((a, b) => (b.words||0) - (a.words||0)); break;
      case 'wordsAsc':   works.sort((a, b) => (a.words||0) - (b.words||0)); break;
      case 'visitsDesc': works.sort((a, b) => (b.visits||0) - (a.visits||0)); break;
      default:           works.sort((a, b) => (b.lastVisited||0) - (a.lastVisited||0));
    }
    return works;
  },

  // "12 matches · Paused by AO3's rate limit. 640 works so far, resuming in 3 min"
  _updateStatus() {
    if (!this._statusEl) return;
    const crawl = this._crawlStatus();
    if (this._matches === null) {
      this._statusEl.textContent = crawl || `${this._works()} indexed`;
    } else {
      const matches = `${this._matches.toLocaleString()} match${this._matches === 1 ? '' : 'es'}`;
      this._statusEl.textContent = crawl ? `${matches} · ${crawl}` : matches;
    }
  },

  _works() {
    const count = Object.keys(this._blurbs).length;
    return `${count.toLocaleString()} work${count === 1 ? '' : 's'}`;
  },

  // What F15 is doing, or '' when the whole history is indexed.
  _crawlStatus() {
    const { state, cooldown } = ao3e.features.historyCache;
    const soFar = `${this._works()} so far`;
    if (state === 'paused') {
      const { why, left } = ao3eLimits.describe(cooldown);
      return `${why}. ${soFar}, resuming in ${left}`;
    }
    if (state === 'waiting') return `Indexing in another tab… ${soFar}`;
    if (state === 'stopped') return `Indexing stopped early. ${soFar}. Click Refresh to continue`;
    if (!this._cache?.complete) return `Indexing your history… ${soFar}`;
    if (state === 'crawling') return `Checking for new works… ${this._works()} indexed`;
    return '';
  },

  _render() {
    if (this._resetBtn) this._resetBtn.hidden = !this._isFilterActive();

    if (!this._isFilterActive()) {
      this._nativeList.hidden = false;
      if (this._nativePag)  this._nativePag.hidden  = false;
      if (this._resultList) this._resultList.hidden  = true;
      if (this._resultPag)  this._resultPag.hidden   = true;
      this._matches = null;
      this._updateStatus();
      return;
    }

    const works      = this._getFiltered();
    const total      = works.length;
    const totalPages = Math.max(1, Math.ceil(total / this._PER_PAGE));
    this._page       = Math.min(this._page, totalPages);
    const slice      = works.slice((this._page - 1) * this._PER_PAGE, this._page * this._PER_PAGE);

    this._nativeList.hidden = true;
    if (this._nativePag) this._nativePag.hidden = true;

    this._matches = total;
    this._updateStatus();

    if (!this._resultList) {
      this._resultList = document.createElement('ol');
      this._resultList.className = 'work index group';
      this._nativeList.after(this._resultList);
    }
    this._resultList.hidden = false;
    this._resultList.innerHTML = '';

    if (slice.length === 0) {
      const li = document.createElement('li');
      li.className = 'notice';
      li.textContent = 'No works match your filters.';
      this._resultList.appendChild(li);
    } else {
      for (const b of slice) this._resultList.appendChild(this._buildBlurb(b));
    }

    this._renderPagination(totalPages);
  },

  _renderPagination(totalPages) {
    if (!this._resultPag) {
      this._resultPag = document.createElement('nav');
      this._resultPag.setAttribute('aria-label', 'pagination');
      this._resultList.after(this._resultPag);
    }
    this._resultPag.hidden = false;
    this._resultPag.innerHTML = '';
    if (totalPages <= 1) return;

    const ol = document.createElement('ol');
    ol.className = 'pagination actions';
    ol.setAttribute('role', 'navigation');
    ol.setAttribute('title', 'pagination');

    const mkA = (label, onClick) => {
      const a = document.createElement('a');
      a.href = '#';
      a.textContent = label;
      a.addEventListener('click', e => { e.preventDefault(); onClick(); scrollTo(0, 0); });
      return a;
    };
    const mkSpan = label => Object.assign(document.createElement('span'), { textContent: label });
    const mkLi = (child, cls) => {
      const li = document.createElement('li');
      if (cls) li.className = cls;
      li.appendChild(child);
      return li;
    };

    // Previous
    ol.appendChild(this._page > 1
      ? mkLi(mkA('← Previous', () => { this._page--; this._render(); }), 'previous')
      : mkLi(mkSpan('← Previous'), 'previous disabled'));

    // Numbered pages
    for (const p of this._pageRange(this._page, totalPages)) {
      const pg = p;
      ol.appendChild(p === this._page
        ? mkLi(mkSpan(String(p)), 'current')
        : mkLi(mkA(String(p), () => { this._page = pg; this._render(); })));
    }

    // Next
    ol.appendChild(this._page < totalPages
      ? mkLi(mkA('Next →', () => { this._page++; this._render(); }), 'next')
      : mkLi(mkSpan('Next →'), 'next disabled'));

    this._resultPag.appendChild(ol);
  },

  _pageRange(current, total) {
    const HALF = 4;
    let start = Math.max(1, current - HALF);
    let end   = Math.min(total, current + HALF);
    if (end - start < HALF * 2) {
      if (start === 1) end   = Math.min(total, start + HALF * 2);
      else             start = Math.max(1, end - HALF * 2);
    }
    const pages = [];
    for (let i = start; i <= end; i++) pages.push(i);
    return pages;
  },

  _buildBlurb(b) {
    const li = document.createElement('li');
    li.className = 'work blurb group';
    li.id = `ao3e_work_${b.workId}`;
    li.setAttribute('role', 'article');

    const esc = s => (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const tag = t => `<a class="tag">${esc(t)}</a>`;
    const authorHref = a =>
      `<a rel="author" href="https://archiveofourown.org/users/${encodeURIComponent(a)}/works">${esc(a)}</a>`;

    const authors = (b.authors || []).map(authorHref).join(', ');
    const fandoms = (b.fandoms || []).map(tag).join(', ');
    const rels    = (b.relationships || []).map(r => `<li class="relationships">${tag(r)}</li>`).join('');
    const chars   = (b.characters   || []).map(c => `<li class="characters">${tag(c)}</li>`).join('');
    const frees   = (b.freeforms    || []).map(f => `<li class="freeforms">${tag(f)}</li>`).join('');

    const lastVisitedStr = b.lastVisited
      ? new Date(b.lastVisited).toLocaleDateString('en-GB',
          { day: 'numeric', month: 'short', year: 'numeric' })
      : '';
    const visitsStr = (b.visits || 0) > 1 ? `Visited ${b.visits} times. ` : '';

    li.innerHTML = `
      <div class="header module">
        <h4 class="heading">
          <a href="https://archiveofourown.org/works/${esc(b.workId)}">${esc(b.title)}</a>
          ${authors ? ` by ${authors}` : ''}
        </h4>
        <h5 class="fandoms heading">Fandoms: ${fandoms || '<em>Unknown</em>'}</h5>
      </div>
      <ul class="tags commas">${rels}${chars}${frees}</ul>
      <dl class="stats">
        <dt>Words:</dt><dd class="words">${(b.words || 0).toLocaleString()}</dd>
        <dt>Chapters:</dt><dd class="chapters">${esc(b.chapters || '?/?')}</dd>
        <dt>Language:</dt><dd class="language">${esc(b.language || '')}</dd>
      </dl>
      ${(visitsStr || lastVisitedStr)
        ? `<p class="viewed heading">${visitsStr}${lastVisitedStr ? `Last visited: ${lastVisitedStr}` : ''}</p>`
        : ''}
    `;
    return li;
  },

  async _manualRefresh() {
    const hc = ao3e.features.historyCache;
    if (hc && this._username) hc.refresh(this._username);
  }
};
