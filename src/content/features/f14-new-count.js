window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F14 — "New since last visit" for saved searches.
//   • Header badge: "+N" (total new across all saved searches) left of #greeting.
//   • Per-blurb dots: on a saved-search results page, mark works not seen last visit.
// The counts themselves are computed in the background by the service worker
// (checkSavedSearches), which always fetches sorted by date-updated desc and
// counts works ABOVE the saved marker (topId) — so new AND updated works count,
// independent of the saved search's own sort. Visiting advances the marker.
ao3e.features.newCount = {

  // Runs on every AO3 page: render the total badge and kick a throttled refresh.
  initHeaderBadge(settings) {
    const searches = settings.savedSearches || [];
    const total = searches.reduce((sum, s) => sum + (s.newCount || 0), 0);

    const greeting = document.querySelector('#greeting');
    if (greeting && total > 0 && !document.querySelector('.ao3e-newcount-badge')) {
      const badge = document.createElement('span');
      badge.className = 'ao3e-newcount-badge';
      badge.textContent = `+${total}`;
      badge.title = 'New works in your saved searches — open AO3 Enhancer';
      badge.style.cssText =
        'display:inline-block;margin-right:0.5em;padding:0 0.4em;border-radius:0.8em;' +
        'background:#900;color:#fff;font-size:0.85em;line-height:1.5;cursor:pointer;vertical-align:middle;';
      badge.addEventListener('click', () => chrome.runtime.sendMessage({ type: 'OPEN_POPUP' }).catch(() => {}));
      greeting.parentNode.insertBefore(badge, greeting);
    }

    // Refresh the counts in the background (service worker throttles per search).
    chrome.runtime.sendMessage({ type: 'CHECK_SAVED_SEARCHES' }).catch(() => {});
  },

  // On a results page that matches a saved search: dot the works the last check
  // flagged as new/updated (matched by id, so the page's own sort doesn't matter),
  // then advance the marker — the user has now seen them — and clear the count.
  async initResultsPage(settings) {
    const searches = settings.savedSearches || [];
    if (!searches.length) return;

    const here  = this._normalize(location.href);
    const match = searches.find(s => this._normalize(s.url) === here);
    if (!match) return;

    const newIds = new Set(match.newIds || []);
    if (newIds.size) {
      document.querySelectorAll('li.work.blurb').forEach(blurb => {
        const id = (blurb.id.match(/work_(\d+)/) || [])[1];
        if (id && newIds.has(id)) this._addDot(blurb);
      });
    }

    // Advance the marker to the newest work the last check saw, so next time we
    // count only what's newer than this. Then clear the badge for this search.
    if (match.newIds && match.newIds.length) match.topId = match.newIds[0];
    match.newIds    = [];
    match.newCount  = 0;
    match.lastRunAt = Date.now();
    await ao3e.storage.saveSettings(settings, { automatic: true });
  },

  _addDot(blurb) {
    const anchor = blurb.querySelector('.header .datetime')
                ?? blurb.querySelector('.datetime')
                ?? blurb.querySelector('.header');
    if (!anchor || anchor.querySelector('.ao3e-new-dot')) return;

    const dot = document.createElement('span');
    dot.className = 'ao3e-new-dot';
    dot.title = 'New since your last visit';
    dot.style.cssText = 'display:inline-block;width:6px;height:6px;border-radius:50%;background:#900;margin-left:5px;vertical-align:middle;';
    anchor.appendChild(dot);
  },

  // Strip page=N and sort params so a saved URL matches its results page regardless
  // of param order or pagination.
  _normalize(url) {
    try {
      const u = new URL(url, location.origin);
      u.searchParams.delete('page');
      ao3e.features.mainShip.normalizeParams(u.searchParams);
      ao3e.features.mainCharacters.normalizeParams(u.searchParams);
      const sorted = [...u.searchParams.entries()].sort((a, b) =>
        a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
      return `${u.origin}${u.pathname}?${new URLSearchParams(sorted).toString()}`;
    } catch {
      return url;
    }
  }
};
