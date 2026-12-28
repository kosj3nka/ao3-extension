// ─────────────────────────────────────────────────────────────────────────────
//  Shared request limits. Loaded by the service worker, content scripts and popup.
//
//  AO3 allows about 300 requests per 5 minutes per IP address, and answers every
//  page with 429 once that runs out. So all background requests share:
//    • one cooldown    — after a failure nothing is sent until it ends
//    • one crawl lock  — the History page and the service worker never crawl
//                        /readings at the same time
//
//  chrome.storage.local:
//    ao3Cooldown  : { until, reason: 'rate-limited' | 'unavailable', strikes }
//    historyCrawl : { owner, until, windowStart, pages }
// ─────────────────────────────────────────────────────────────────────────────
self.ao3eLimits = {
  RATE_LIMIT_MS:      5 * 60 * 1000,  // after a 429 without a usable Retry-After
  UNAVAILABLE_MS:     60 * 1000,      // after a 403/5xx, doubling each time in a row…
  UNAVAILABLE_MAX_MS: 15 * 60 * 1000, // …up to this
  RETRY_AFTER_MAX_MS: 60 * 60 * 1000,

  LEASE_MS:     30 * 1000,     // a crawler that vanished loses the lock after this
  WINDOW_MS:    5 * 60 * 1000, // AO3's counting period
  FAST_PAGES:   150,           // pages per window at full speed, leaving room for browsing
  FAST_DELAY_MS: 600,
  SLOW_DELAY_MS: 1500,

  // The cooldown in force, or null.
  async cooldown() {
    const { ao3Cooldown } = await chrome.storage.local.get('ao3Cooldown');
    return ao3Cooldown?.until > Date.now() ? ao3Cooldown : null;
  },

  // fetch() that respects and maintains the cooldown. Throws an error with
  // `paused: true` if AO3 is, or has just become, off limits. `status` is set only if
  // this very request failed.
  async fetch(url) {
    if (await this.cooldown()) throw this._pausedError();
    const resp = await fetch(url, { credentials: 'include' });
    if (resp.status === 429 || resp.status === 403 || resp.status >= 500) {
      await this._startCooldown(resp);
      throw this._pausedError(resp.status);
    }
    // Working again: forget past failures, unless another request just hit a new one.
    const { ao3Cooldown } = await chrome.storage.local.get('ao3Cooldown');
    if (ao3Cooldown && ao3Cooldown.until <= Date.now()) await chrome.storage.local.remove('ao3Cooldown');
    return resp;
  },

  _pausedError(status) {
    return Object.assign(new Error('AO3 requests are paused'), { paused: true, status });
  },

  async _startCooldown(resp) {
    const { ao3Cooldown: prev } = await chrome.storage.local.get('ao3Cooldown');
    const limited = resp.status === 429;
    const strikes = limited ? 0 : (prev?.strikes || 0) + 1;
    const retryAfter = Number(resp.headers.get('Retry-After')); // seconds
    const ms = retryAfter > 0
      ? Math.min((retryAfter + 1) * 1000, this.RETRY_AFTER_MAX_MS)
      : limited
        ? this.RATE_LIMIT_MS
        : Math.min(this.UNAVAILABLE_MS * 2 ** (strikes - 1), this.UNAVAILABLE_MAX_MS);
    const until = Date.now() + ms;
    if (prev?.until > until) return; // a longer one is already running
    await chrome.storage.local.set({ ao3Cooldown: {
      until, strikes, reason: limited ? 'rate-limited' : 'unavailable'
    } });
  },

  // Take or renew the crawl lock; call before every page. Returns the delay to leave
  // after that page, or 0 if another crawler has the lock. A tab may take it from the
  // service worker, because someone is looking at the tab.
  async claimCrawl(owner) {
    const { historyCrawl } = await chrome.storage.local.get('historyCrawl');
    const now  = Date.now();
    const held = historyCrawl && historyCrawl.owner !== owner && historyCrawl.until > now;
    if (held && (owner === 'worker' || historyCrawl.owner !== 'worker')) return 0;

    // Counted across crawlers, so moving between History pages doesn't reset the pace.
    const sameWindow = historyCrawl && now - historyCrawl.windowStart < this.WINDOW_MS;
    const pages = (sameWindow ? historyCrawl.pages : 0) + 1;
    await chrome.storage.local.set({ historyCrawl: {
      owner, pages, until: now + this.LEASE_MS,
      windowStart: sameWindow ? historyCrawl.windowStart : now
    } });

    // Two crawlers may have claimed at once; the last write wins.
    const { historyCrawl: saved } = await chrome.storage.local.get('historyCrawl');
    if (saved.owner !== owner) return 0;
    return pages <= this.FAST_PAGES ? this.FAST_DELAY_MS : this.SLOW_DELAY_MS;
  },

  async releaseCrawl(owner) {
    const { historyCrawl } = await chrome.storage.local.get('historyCrawl');
    if (historyCrawl?.owner !== owner) return;
    await chrome.storage.local.set({ historyCrawl: { ...historyCrawl, until: 0 } });
  },

  // "Paused by AO3's rate limit" + "3 min", for status lines.
  describe(cooldown) {
    return {
      why: cooldown.reason === 'rate-limited'
        ? "Paused by AO3's rate limit"
        : "Paused because AO3 isn't responding normally",
      left: `${Math.max(1, Math.ceil((cooldown.until - Date.now()) / 60000))} min`
    };
  }
};
