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

    const { historyCache } = await chrome.storage.local.get('historyCache');
    const lastBuilt = historyCache?.lastBuiltAt || 0;

    if (!lastBuilt) {
      this._build(username, this.PAGE_CAP);   // first time → full background build
    } else if (Date.now() - lastBuilt > this.STALE_MS) {
      this._build(username, 2);               // stale → cheap top-up of the newest pages
    }
  },

  // ── Build ──────────────────────────────────────────────────────────────────
  async _build(username, maxPages) {
    if (this._building) return;
    this._building = true;
    try {
      // Single read for both caches — avoids a race where a write lands between two reads.
      const { historyBlurbs, readWorkIds } = await chrome.storage.local.get(['historyBlurbs', 'readWorkIds']);
      const store = historyBlurbs || {};
      const reads = readWorkIds   || {};
      let lastPage = 0;

      for (let page = 1; page <= maxPages; page++) {
        let doc;
        if (page === 1 && document.querySelector('li.work.blurb')) {
          doc = document; // reuse the page we're already on
        } else {
          let resp;
          try {
            resp = await fetch(
              `https://archiveofourown.org/users/${encodeURIComponent(username)}/readings?page=${page}`,
              { credentials: 'include' });
          } catch { break; }
          if (!resp.ok) break; // 429/5xx → stop, resume on a later visit
          doc = new DOMParser().parseFromString(await resp.text(), 'text/html');
        }

        const blurbs = doc.querySelectorAll('li.work.blurb');
        if (!blurbs.length) break;

        blurbs.forEach(b => {
          const e = this._parseBlurb(b);
          if (!e) return;
          store[e.workId] = e;
          // Newer-wins: don't let a stale readings-page timestamp overwrite a fresher
          // value the service worker already recorded for this work.
          const prev = reads[e.workId] || 0;
          const next = e.lastVisited   || 0;
          reads[e.workId] = Math.max(prev, next) || Date.now();
        });

        await chrome.storage.local.set({ historyBlurbs: store, readWorkIds: reads });
        lastPage = page;

        if (!this._hasNextPage(doc)) break;
        if (page < maxPages) await new Promise(r => setTimeout(r, this.DELAY_MS));
      }

      await chrome.storage.local.set({
        historyCache: { lastBuiltAt: Date.now(), lastPageFetched: lastPage }
      });
    } finally {
      this._building = false;
    }
  },

  async _mergeVisiblePage() {
    const blurbs = document.querySelectorAll('li.work.blurb');
    if (!blurbs.length) return;

    const { historyBlurbs, readWorkIds } = await chrome.storage.local.get(['historyBlurbs', 'readWorkIds']);
    const store = historyBlurbs || {};
    const reads = readWorkIds   || {};
    blurbs.forEach(b => {
      const e = this._parseBlurb(b);
      if (!e) return;
      store[e.workId] = e;
      const prev = reads[e.workId] || 0;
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
