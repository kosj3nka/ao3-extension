window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F15 — Shared rich history cache. Parses the user's /users/<u>/readings blurbs into
// chrome.storage.local.historyBlurbs (full metadata), shared by F16 (filter/sort) and
// F18 (wrap-up). Runs on the History page where DOMParser + the user's session are
// available. Distinct from F6's tiny readWorkIds cache, but it also tops that up for free.
ao3e.features.historyCache = {
  STALE_MS:  7 * 24 * 60 * 60 * 1000, // re-top-up if older than a week
  MIN_TOP_UP_MS: 10 * 60 * 1000,       // …or than this, if works are missing details
  OVERLAP_MS: 2 * 24 * 60 * 60 * 1000, // how far a top-up reaches back past the last one
  PAGE_CAP:  200,                      // ~4000 works
  OWNER:     `tab-${Math.random().toString(36).slice(2)}`, // this tab, for the crawl lock

  // What this tab is doing, shown by F16:
  // 'idle' | 'crawling' | 'paused' (AO3 cooldown) | 'waiting' (other tab) | 'stopped'
  state:     'idle',
  cooldown:  null,
  _running:       false,
  _refreshWanted: false,

  async init(settings) {
    const username = (await chrome.storage.local.get('username')).username
                  ?? location.pathname.match(/\/users\/([^/]+)\/readings/)?.[1];
    if (!username) return;

    // The current page's blurbs are already in the DOM — merge them for free.
    await this._mergeVisiblePage();

    // Let the next page take over at once instead of waiting for the lock to expire.
    addEventListener('pagehide', () => ao3eLimits.releaseCrawl(this.OWNER));
    addEventListener('pageshow', e => { if (e.persisted) this._run(username); });

    await this._run(username);
  },

  // F16's Refresh button. If a crawl is running, it does this next.
  async refresh(username) {
    this._refreshWanted = true;
    await this._run(username);
  },

  // Crawl until everything is indexed, sitting out cooldowns and other tabs.
  async _run(username) {
    if (this._running) return;
    this._running = true;
    try {
      let job;
      while ((job = await this._nextJob())) {
        const cooldown = await ao3eLimits.cooldown();
        if (cooldown) {
          this._setState('paused', cooldown);
          // Short sleeps keep the countdown current and survive the computer sleeping.
          await this._sleep(Math.min(cooldown.until - Date.now(), 10 * 1000));
          continue;
        }
        if (this.state !== 'waiting') this._setState('crawling');
        const result = await this._build(username, job);
        if (result === 'done' && job.startPage === 1) this._refreshWanted = false;
        if (result === 'busy') {
          this._setState('waiting');
          await this._sleep(5 * 1000);
        }
        if (result === 'stopped') {
          this._setState('stopped');
          return;
        }
      }
      this._setState('idle');
    } finally {
      this._running = false;
      await ao3eLimits.releaseCrawl(this.OWNER);
    }
  },

  // What to crawl next, or null if everything is indexed.
  async _nextJob() {
    const { historyCache, historyBlurbs, readWorkIds } =
      await chrome.storage.local.get(['historyCache', 'historyBlurbs', 'readWorkIds']);
    if (!historyCache) return { startPage: 1, since: 0 }; // first time → everything

    // Top up when the cache is old, or when the service worker knows works we have no details for.
    const age     = Date.now() - (historyCache.lastBuiltAt || 0);
    const hasGaps = Object.keys(readWorkIds || {}).some(id => !historyBlurbs?.[id]);
    if (this._refreshWanted || age > this.STALE_MS || (hasGaps && age > this.MIN_TOP_UP_MS)) {
      const last = historyCache.lastBuiltAt || historyCache.startedAt || 0;
      // AO3 dates are whole days in the user's AO3 time zone, so overlap generously.
      return { startPage: 1, since: last && last - this.OVERLAP_MS };
    }

    // Earlier build was cut short (rate limit, navigation) → continue where it stopped.
    if (!historyCache.complete) return { startPage: this._nextPage(historyCache), since: 0 };
    return null;
  },

  _setState(state, cooldown = null) {
    this.state    = state;
    this.cooldown = cooldown;
    ao3e.features.historyFilter?._updateStatus();
  },

  _sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
  },

  // First page not indexed yet. Caches saved before nextPage existed only have
  // lastPageFetched, so continue from there.
  _nextPage(cache) {
    return cache?.nextPage || Math.max(1, cache?.lastPageFetched || 0);
  },

  // ── Build ──────────────────────────────────────────────────────────────────
  // historyCache: { startedAt, lastBuiltAt, lastPageFetched, nextPage, complete }
  //   lastBuiltAt: every work visited before this is indexed, or sits at nextPage or later.
  //   startedAt:   the same for a first build that hasn't finished its run yet.
  // Stops at the first page that reaches back past `since` (0 = go to the end).
  // Returns 'done', or why it ended early: 'paused' (AO3 cooldown), 'busy' (another
  // tab is crawling), 'interrupted' (Refresh was clicked) or 'stopped' (anything else).
  async _build(username, { startPage, since }) {
    const runStart = Date.now();
    let covered = false; // no gap left between page 1 and what was indexed before
    let result  = 'stopped';
    for (let page = startPage; page <= this.PAGE_CAP; page++) {
      // Refresh wants the newest pages now; this run continues afterwards.
      if (startPage > 1 && this._refreshWanted) { result = 'interrupted'; break; }

      const delay = await ao3eLimits.claimCrawl(this.OWNER);
      if (!delay) { result = 'busy'; break; }
      if (this.state !== 'crawling') this._setState('crawling');

      let doc;
      if (page === 1 && !this._refreshWanted && this._isFirstHistoryPage()) {
        doc = document; // reuse the page we're already on
      } else {
        try {
          const resp = await ao3eLimits.fetch(
            `https://archiveofourown.org/users/${encodeURIComponent(username)}/readings?page=${page}`);
          if (!resp.ok) break;
          doc = new DOMParser().parseFromString(await resp.text(), 'text/html');
        } catch (e) {
          if (e.paused) result = 'paused';
          break;
        }
      }
      if (doc.querySelector('input[name="user[login]"]')) break; // logged out, not end of history

      // Skip the filtered list F16 draws on this page: its dates would stop a top-up early.
      const blurbs = doc.querySelectorAll('li.work.blurb:not([id^="ao3e_"])');
      // Maintenance or bot-check page served with status 200, not end of history
      if (!blurbs.length && !doc.querySelector('#main.readings-index, .pagination')) break;

      const oldest = await this._mergeBlurbs(blurbs);
      const atEnd  = !this._hasNextPage(doc) || page >= this.PAGE_CAP;

      // Save progress per page so leaving the History page never loses ground.
      await this._locked(async () => {
        const { historyCache } = await chrome.storage.local.get('historyCache');
        const cache = historyCache || {};
        const next  = this._nextPage(cache);
        // Reaching nextPage also closes the gap: the resume takes over from there.
        if (atEnd || oldest < since || (!cache.complete && page >= next)) covered = true;
        await chrome.storage.local.set({ historyCache: {
          ...cache,
          startedAt: cache.startedAt || runStart,
          lastPageFetched: Math.max(cache.lastPageFetched || 0, page),
          nextPage: page <= next ? Math.max(next, page + 1) : next,
          complete: !!cache.complete || atEnd
        } });
      });

      if (atEnd || oldest < since) { result = 'done'; break; }
      await this._sleep(delay);
    }

    // Only a run that covered the newest pages without a gap counts as a top-up.
    if (startPage === 1 && covered) {
      await this._locked(async () => {
        const { historyCache } = await chrome.storage.local.get('historyCache');
        await chrome.storage.local.set({ historyCache: { ...historyCache, lastBuiltAt: runStart } });
      });
    }
    return result;
  },

  // Storage has no transactions, so each read-change-write runs under a lock shared by
  // all AO3 tabs. Otherwise two builds could overwrite each other's pages.
  _locked(fn) {
    return navigator.locks ? navigator.locks.request('ao3e-history-cache', fn) : fn();
  },

  // True only on page 1 of the full history (not ?page=5 or ?show=to-read).
  _isFirstHistoryPage() {
    const params = new URLSearchParams(location.search);
    return (params.get('page') || '1') === '1' && !params.has('show')
        && !!document.querySelector('li.work.blurb');
  },

  async _mergeVisiblePage() {
    await this._mergeBlurbs(document.querySelectorAll('li.work.blurb'));
  },

  // Returns the oldest visit date among the blurbs (Infinity if there are none).
  async _mergeBlurbs(blurbs) {
    const entries = [...blurbs].map(b => this._parseBlurb(b)).filter(Boolean);
    if (entries.length) await this._locked(() => this._saveEntries(entries));
    return Math.min(...entries.map(e => e.lastVisited));
  },

  async _saveEntries(entries) {
    const { historyBlurbs, readWorkIds } = await chrome.storage.local.get(['historyBlurbs', 'readWorkIds']);
    const store = historyBlurbs || {};
    const reads = readWorkIds   || {};
    entries.forEach(e => {
      store[e.workId] = e;
      // Newer-wins: don't let a stale readings-page timestamp overwrite a fresher
      // value the service worker already recorded for this work.
      // Placeholder dates (not a whole minute, see service worker) are replaced.
      const saved = reads[e.workId] || 0;
      const prev = saved % 60000 === 0 ? saved : 0;
      const next = e.lastVisited   || 0;
      reads[e.workId] = Math.max(prev, next) || Date.now();
    });
    await chrome.storage.local.set({ historyBlurbs: store, readWorkIds: reads });
  },

  _hasNextPage(doc) {
    const next = doc.querySelector('.pagination .next a, li.next a[rel="next"]');
    return !!next;
  },

  // ── Parsing ─────────────────────────────────────────────────────────────---
  _parseBlurb(blurb) {
    const workId = (blurb.id.match(/work_(\d+)/) || [])[1]
                ?? blurb.querySelector('h4.heading a[href*="/works/"]')?.href.match(/\/works\/(\d+)/)?.[1];
    if (!workId) return null;

    const list = sel => [...blurb.querySelectorAll(sel)].map(a => a.textContent.trim()).filter(Boolean);
    const num  = sel => parseInt((blurb.querySelector(sel)?.textContent || '').replace(/[^\d]/g, ''), 10) || 0;

    const chapters = blurb.querySelector('dd.chapters')?.textContent.trim() || '';
    const [cur, tot] = chapters.split('/');
    const complete = !!tot && tot !== '?' && cur === tot;

    // /readings adds "Last visited: 15 Jun 2024" and "Visited N times" in h4.viewed.heading
    const viewed = blurb.querySelector('.viewed.heading')?.textContent || '';
    const lv = viewed.match(/Last visited:\s*([0-3]?\d \w{3} \d{4})/);
    const lastVisited = lv ? (new Date(lv[1]).getTime() || Date.now()) : Date.now();
    const visitsM = viewed.match(/Visited\s+(\d+)\s+times?/i);

    const dtRaw = blurb.querySelector('.datetime')?.textContent?.trim();
    const revisedAt = dtRaw ? (new Date(dtRaw).getTime() || null) : null;

    return {
      workId,
      title: blurb.querySelector('h4.heading a[href*="/works/"]')?.textContent.trim() || '',
      authors:       list('a[rel="author"]'),
      fandoms:       list('.fandoms a.tag'),
      relationships: list('li.relationships a.tag'),
      characters:    list('li.characters a.tag'),
      freeforms:     list('li.freeforms a.tag'),
      words:    num('dd.words'),
      chapters,
      language: blurb.querySelector('dd.language')?.textContent.trim() || '',
      complete,
      lastVisited,
      visits: visitsM ? parseInt(visitsM[1], 10) : 1,
      revisedAt
    };
  }
};
