window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F15 — Shared rich history cache. Parses the user's /users/<u>/readings blurbs into
// chrome.storage.local.historyBlurbs (full metadata), shared by F16 (filter/sort) and
// F18 (wrap-up). Runs on the History page where DOMParser + the user's session are
// available. Distinct from F6's tiny readWorkIds cache, but it also tops that up for free.
ao3e.features.historyCache = {
  STALE_MS:  7 * 24 * 60 * 60 * 1000, // re-top-up if older than a week
  PAGE_CAP:  200,                      // ~4000 works
  DELAY_MS:  600,                      // between page fetches (AO3-friendly)
  _building: false,

  async init(settings) {
    const username = (await chrome.storage.local.get('username')).username
                  ?? location.pathname.match(/\/users\/([^/]+)\/readings/)?.[1];
    if (!username) return;

    // The current page's blurbs are already in the DOM — merge them for free.
    await this._mergeVisiblePage();

    let { historyCache } = await chrome.storage.local.get('historyCache');
    if (!historyCache) {
      await this._build(username, this.PAGE_CAP); // first time → full background build
      return;
    }
    if (Date.now() - (historyCache.lastBuiltAt || 0) > this.STALE_MS) {
      await this._build(username, 2);             // stale → cheap top-up of the newest pages
      ({ historyCache } = await chrome.storage.local.get('historyCache'));
    }
    // Earlier build was cut short (rate limit, navigation) → continue where it stopped.
    if (!historyCache.complete) {
      await this._build(username, this.PAGE_CAP, this._nextPage(historyCache));
    }
  },

  // First page not indexed yet. Caches saved before nextPage existed only have
  // lastPageFetched, so continue from there.
  _nextPage(cache) {
    return cache?.nextPage || Math.max(1, cache?.lastPageFetched || 0);
  },

  // ── Build ──────────────────────────────────────────────────────────────────
  // historyCache: { lastBuiltAt, lastPageFetched, nextPage, complete }
  async _build(username, maxPages, startPage = 1) {
    if (this._building) return;
    this._building = true;
    try {
      for (let page = startPage; page <= maxPages; page++) {
        let doc;
        if (page === 1 && this._isFirstHistoryPage()) {
          doc = document; // reuse the page we're already on
        } else {
          try {
            const resp = await fetch(
              `https://archiveofourown.org/users/${encodeURIComponent(username)}/readings?page=${page}`,
              { credentials: 'include' });
            if (!resp.ok) break; // 429/5xx → stop, resume on a later visit
            doc = new DOMParser().parseFromString(await resp.text(), 'text/html');
          } catch { break; }
        }
        if (doc.querySelector('input[name="user[login]"]')) break; // logged out, not end of history

        await this._mergeBlurbs(doc.querySelectorAll('li.work.blurb'));

        // Save progress per page so leaving the History page never loses ground.
        const { historyCache } = await chrome.storage.local.get('historyCache');
        const cache = historyCache || {};
        const next  = this._nextPage(cache);
        const atEnd = !this._hasNextPage(doc) || page >= this.PAGE_CAP;
        await chrome.storage.local.set({ historyCache: {
          ...cache,
          lastPageFetched: Math.max(cache.lastPageFetched || 0, page),
          nextPage: page <= next ? Math.max(next, page + 1) : next,
          complete: !!cache.complete || atEnd
        } });

        if (atEnd) break;
        if (page < maxPages) await new Promise(r => setTimeout(r, this.DELAY_MS));
      }

      // Only runs that covered the newest pages count as a fresh top-up.
      const { historyCache } = await chrome.storage.local.get('historyCache');
      if (startPage === 1 || !historyCache?.lastBuiltAt) {
        await chrome.storage.local.set({ historyCache: { ...historyCache, lastBuiltAt: Date.now() } });
      }
    } finally {
      this._building = false;
    }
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

  // Reads storage fresh each time so parallel writers don't overwrite each other's pages.
  async _mergeBlurbs(blurbs) {
    if (!blurbs.length) return;

    const { historyBlurbs, readWorkIds } = await chrome.storage.local.get(['historyBlurbs', 'readWorkIds']);
    const store = historyBlurbs || {};
    const reads = readWorkIds   || {};
    blurbs.forEach(b => {
      const e = this._parseBlurb(b);
      if (!e) return;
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
