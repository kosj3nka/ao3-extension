// ─────────────────────────────────────────────────────────────────────────────
//  History sync engine (F6 "Hide works I've already read")
//
//  Runs in the background service worker — a single instance no matter how many
//  AO3 tabs are open, and fetches survive page navigation (a content-script
//  crawl does not). AO3's reading history is sorted newest-visited-first, so:
//    • Forward sync  — read page 1 down, stop at the first work older than the
//                      newest one we already saved. Usually 1 page. Catches new
//                      and re-read works on every visit.
//    • Backfill      — only until the whole history is captured once. A bounded
//                      chunk of pages per visit, throttled, resuming from a saved
//                      frontier page, so the initial crawl never bursts past
//                      AO3's rate limit (see shared/ao3-limits.js).
//
//  Stored in chrome.storage.local only (never sync — too big, and rebuildable):
//    readWorkIds : { [workId]: lastVisitedMillis }
//    historySync : { frontierPage, backfillDone, lastRunAt, retryAfter, datesRepaired }
//      retryAfter: set when only the history page is unusable (logged out, history off)
// ─────────────────────────────────────────────────────────────────────────────

// Chrome loads only this file; Firefox and Safari load all of them from the manifest.
if (!self.ao3eLimits) importScripts('/src/shared/ao3-limits.js');
if (!self.ao3eSettingsStore) importScripts('/src/shared/settings-store.js');

const AO3_ORIGIN = 'https://archiveofourown.org';

const PAGE_DELAY_MS         = 1500;            // between page fetches (~40/min, AO3-safe)
const BACKFILL_BUDGET_MS    = 100 * 1000;      // keep backfilling up to ~100s per run (well under the SW lifetime)
const FORWARD_CAP           = 10;              // safety cap for the forward pass
const MIN_FORWARD_INTERVAL  = 10 * 60 * 1000;  // re-check top of history at most every 10 min
const NO_HISTORY_BACKOFF_MS = 60 * 1000;       // brief pause if AO3 served something other than history
const HISTORY_OFF_BACKOFF_MS = 10 * 60 * 1000; // the user has turned history off in their preferences

let syncing = false; // in-memory single-flight lock (service worker is one instance)

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Extract { id, lastVisited } for each work on a readings page. Service workers
// have no DOM/DOMParser, so we parse the stable markup with regex. Each blurb is
// <li id="work_NNN" ...> and carries "<span>Last visited:</span> DD Mon YYYY".
function parseReadings(html) {
  const marks = [];
  const re = /id="work_(\d+)"/g;
  let m;
  while ((m = re.exec(html))) marks.push({ id: m[1], idx: m.index });

  const out = [];
  for (let i = 0; i < marks.length; i++) {
    const end   = i + 1 < marks.length ? marks[i + 1].idx : html.length;
    const chunk = html.slice(marks[i].idx, end);
    const dm    = chunk.match(/Last visited:(?:\s|<[^>]*>)*([0-3]?\d \w{3} \d{4})/);
    let ts = null;
    if (dm) {
      const d = new Date(dm[1]);
      if (!isNaN(d.getTime())) ts = d.getTime();
    }
    out.push({ id: marks[i].id, lastVisited: ts });
  }
  return out;
}

// AO3 only gives a day, so real dates are whole minutes. Anything else is a
// Date.now() placeholder saved because the date couldn't be read.
const isPlaceholderDate = ts => ts % 60000 !== 0;

// AO3 renders <li class="next"><a ...>Next</a></li> only when more pages exist;
// on the last page the <a> is replaced by a <span>.
function hasNextPage(html) {
  return /class="next"[^>]*>\s*<a /i.test(html);
}

// True when AO3 served the login page instead of the readings page (expired/
// missing session). Without this, a login wall looks like an empty history and
// would wrongly mark the backfill complete.
function isLoginWall(url, html) {
  return /\/users\/login/.test(url) || /name="user\[login\]"/.test(html);
}

// False for maintenance and bot-check pages, which can arrive with status 200 and
// would otherwise look like the end of the history.
function isReadingsPage(html) {
  return /class="[^"]*\breadings-index\b/.test(html);
}

// Save a visit into the map unless it already has something as good. Returns true
// if that changed the map.
function mergeVisit(map, id, ts) {
  if (ts === null) {
    // Date parse failed — mark as read for 'ever' mode but never overwrite a real
    // historical timestamp with Date.now(), which would look like a visit "just now".
    if (id in map) return false;
    map[id] = Date.now();
    return true;
  }
  if (id in map && ts <= map[id] && !isPlaceholderDate(map[id])) return false;
  if (map[id] === ts) return false;
  map[id] = ts;
  return true;
}

async function fetchReadingsPage(user, page) {
  const url  = `${AO3_ORIGIN}/users/${encodeURIComponent(user)}/readings?page=${page}`;
  if (!await ao3eLimits.claimCrawl('worker')) throw new Error('a History tab is crawling');
  const resp = await ao3eLimits.fetch(url);
  if (!resp.ok) throw new Error('http ' + resp.status);
  const html = await resp.text();
  const noHistory = (why, ms) => Object.assign(new Error(why), { retryIn: ms });
  if (isLoginWall(resp.url, html)) throw noHistory('logged out', NO_HISTORY_BACKOFF_MS);
  if (!isReadingsPage(html)) {
    // With history turned off, AO3 redirects to the preferences page.
    if (/\/preferences/.test(resp.url)) throw noHistory('history is off', HISTORY_OFF_BACKOFF_MS);
    throw noHistory('not a history page', NO_HISTORY_BACKOFF_MS);
  }
  return html;
}

async function loadState() {
  const { readWorkIds, historySync } = await chrome.storage.local.get(['readWorkIds', 'historySync']);
  return {
    readWorkIds: readWorkIds || {},
    sync: historySync || { frontierPage: 1, backfillDone: false, lastRunAt: 0, retryAfter: 0 }
  };
}

async function syncHistory(username, force = false) {
  if (syncing || !username) return;
  syncing = true;
  try {
    await runHistorySync(username, force);
  } finally {
    syncing = false;
  }
}

async function runHistorySync(username, force) {
  const { readWorkIds, sync } = await loadState();
  const now = Date.now();

  if (now < (sync.retryAfter || 0) || await ao3eLimits.cooldown()) return;    // backing off (even on force)
  // Throttle automatic re-checks; a manual refresh (force) skips it but still does
  // the cheap incremental forward sync — it never rebuilds from scratch.
  if (!force && sync.backfillDone && now - (sync.lastRunAt || 0) < MIN_FORWARD_INTERVAL) return;

  // One-time repair: older versions misread every date and saved "now" instead.
  // Re-crawl the history once so those works get their real dates.
  if (!sync.datesRepaired) {
    if (Object.values(readWorkIds).some(isPlaceholderDate)) {
      sync.frontierPage = 1;
      sync.backfillDone = false;
    }
    sync.datesRepaired = true;
  }

  let learned = 0;   // how many visits were new to us
  let pending = {};  // visits not saved yet
  const upsert = (id, ts) => {
    if (mergeVisit(readWorkIds, id, ts)) { pending[id] = ts; learned++; }
  };
  // Merge into what is stored now rather than overwriting it: a History tab may have
  // added works since we loaded it. Only rewrites the (large) ID map if needed.
  const save = async () => {
    const toWrite = { historySync: sync };
    if (Object.keys(pending).length) {
      const stored = (await loadState()).readWorkIds;
      for (const [id, ts] of Object.entries(pending)) mergeVisit(stored, id, ts);
      toWrite.readWorkIds = stored;
    }
    await chrome.storage.local.set(toWrite);
    pending = {};
  };

  try {
    // ── 1) Forward sync: catch works read since last time. AO3 lists newest
    //    first, so scan from page 1 and stop at the first page whose works are
    //    ALL already cached — that means we've caught up. ID-based (no dates), so
    //    it's robust even if AO3's "Last visited" markup changes. Runs only once
    //    a baseline exists (backfill has fetched page 1, or finished) — otherwise
    //    it would just duplicate the backfill on a cold start.
    if (sync.frontierPage > 1 || sync.backfillDone) {
      for (let page = 1; page <= FORWARD_CAP; page++) {
        const html  = await fetchReadingsPage(username, page);
        const items = parseReadings(html);

        // Count any update (new ID or fresher re-read timestamp)
        // rather than only tracking new IDs — re-reads of known works update timestamps
        // and may appear on page 2+ after displacing earlier entries.
        const before = learned;
        for (const it of items) { upsert(it.id, it.lastVisited); }
        if (learned === before || !hasNextPage(html)) break; // nothing changed → caught up
        await sleep(PAGE_DELAY_MS);
      }
    }

    // ── 2) Backfill: extend coverage downward until the whole history is captured.
    //    Runs continuously (throttled per page) within a time budget so ONE trigger
    //    finishes a typical history instead of stopping after a few pages. Progress
    //    is persisted per page, so if the worker is terminated it resumes from the
    //    saved frontierPage on the next trigger (or a manual Refresh).
    if (!sync.backfillDone) {
      const deadline = Date.now() + BACKFILL_BUDGET_MS;
      let page = sync.frontierPage || 1;
      while (!sync.backfillDone) {
        const html  = await fetchReadingsPage(username, page);
        for (const it of parseReadings(html)) upsert(it.id, it.lastVisited);
        sync.frontierPage = page + 1;
        // Anything that isn't a history page throws above, so this is the real end.
        if (!hasNextPage(html)) { sync.backfillDone = true; break; }

        // Persist progress each page so a worker shutdown never loses ground.
        sync.lastRunAt = Date.now();
        await save();

        if (Date.now() >= deadline) break; // hand off to the next trigger / Refresh
        page++;
        await sleep(PAGE_DELAY_MS);
      }
    }

    sync.retryAfter = 0; // clean run — clear any backoff
    sync.lastRunAt = Date.now();
  } catch (e) {
    // Keep whatever progress we made. AO3 failures have started the shared cooldown.
    if (e.retryIn) sync.retryAfter = Date.now() + e.retryIn;
  } finally {
    await save();
    await ao3eLimits.releaseCrawl('worker');
  }
}

// Build { workId: lastVisitTime } from the user's browser history for any
// archiveofourown.org/works/<id> URLs they've visited. Empty if the optional
// "history" permission hasn't been granted (popup requests it on opt-in).
async function getBrowserReadIds() {
  try {
    const granted = await chrome.permissions.contains({ permissions: ['history'] });
    if (!granted) return {};

    const items = await chrome.history.search({
      text: 'archiveofourown.org/works',
      startTime: 0,          // all time
      maxResults: 100000
    });

    const map = {};
    for (const it of items) {
      const m = (it.url || '').match(/archiveofourown\.org\/works\/(\d+)/);
      if (!m) continue;
      const id = m[1];
      const t  = it.lastVisitTime || Date.now();
      if (!(id in map) || t > map[id]) map[id] = t;
    }
    return map;
  } catch {
    return {};
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  F14 — "New since last visit" counts for saved searches.
//  For each saved search, fetch page 1 sorted by date-updated desc and count the
//  work ids ABOVE the saved marker (topId = the top work as of the last visit).
//  Works above it are new OR updated since then. Throttled per search and run
//  sequentially with the same AO3-friendly spacing as the history sync. Counts
//  live on the saved-search entries in the settings (see shared/settings-store.js).
// ─────────────────────────────────────────────────────────────────────────────

const SAVED_CHECK_INTERVAL = 5 * 60 * 1000; // re-check a saved search at most every 5 min
let checkingSaved = false;                   // single-flight lock

async function fetchSavedFirstPageIds(url) {
  const u = new URL(url, AO3_ORIGIN);
  u.searchParams.set('work_search[sort_column]', 'revised_at'); // newest/updated first
  u.searchParams.set('work_search[sort_direction]', 'desc');
  u.searchParams.delete('page');

  const resp = await ao3eLimits.fetch(u.toString());
  if (!resp.ok) return null;

  const html = await resp.text();
  const ids = [];
  const seen = new Set();
  const re = /id="work_(\d+)"/g;
  let m;
  while ((m = re.exec(html))) { if (!seen.has(m[1])) { seen.add(m[1]); ids.push(m[1]); } }
  return ids;
}

async function checkSavedSearches(force = false) {
  if (checkingSaved) return;
  checkingSaved = true;
  try {
    const settings = await ao3eSettingsStore.load();
    const searches = settings && settings.savedSearches;
    if (!searches || !searches.length) return;

    const now = Date.now();
    let changed = false;

    for (const s of searches) {
      if (!s?.url) continue; // stray entry from the Safari shared-array bug (see content/storage.js)
      if (!force && s.lastCheckedAt && now - s.lastCheckedAt < SAVED_CHECK_INTERVAL) continue;
      try {
        const ids = await fetchSavedFirstPageIds(s.url); // always date-updated desc

        if (ids === null) {
          // This search failed (e.g. a deleted tag). Keep its count, try again later.
        } else if (!ids.length) {
          s.newCount = 0; s.newIds = [];
        } else if (!s.topId) {
          // First check establishes the marker (top of the date-updated list).
          s.topId = ids[0]; s.newCount = 0; s.newIds = [];
        } else {
          // Works ABOVE the last-seen top are new OR updated since the last visit.
          // (An updated work jumps above the old top; a new one appears above it.)
          const i = ids.indexOf(s.topId);
          const newIds = i === -1 ? ids.slice() : ids.slice(0, i); // marker gone → whole page
          s.newIds = newIds;
          s.newCount = newIds.length;
        }
        s.lastCheckedAt = now;
        changed = true;
        await sleep(PAGE_DELAY_MS); // be nice between searches
      } catch (e) {
        if (e.paused) {
          // If this search is what's broken, give the others their turn next time.
          if (e.status && e.status !== 429) { s.lastCheckedAt = now; changed = true; }
          break; // the shared cooldown decides when to go on
        }
      }
    }

    if (changed) await ao3eSettingsStore.save(settings, { automatic: true });
  } finally {
    checkingSaved = false;
  }
}

// ─────────────────────────────────────────────────────────────────────────────

// Older versions stopped indexing details at 200 history pages and called that
// complete. Reopen those caches once, so the History page continues from page 201.
async function reopenCappedHistory() {
  const { historyCache, historyCapRemoved } =
    await chrome.storage.local.get(['historyCache', 'historyCapRemoved']);
  if (historyCapRemoved) return;
  const toWrite = { historyCapRemoved: true };
  if (historyCache?.complete && historyCache.lastPageFetched >= 200) {
    toWrite.historyCache = {
      ...historyCache,
      complete: false,
      nextPage: historyCache.lastPageFetched + 1
    };
  }
  await chrome.storage.local.set(toWrite);
}

chrome.runtime.onInstalled.addListener(() => {
  console.info('[AO3 Enhancer] Service worker installed');
  reopenCappedHistory();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'OPEN_POPUP') {
    chrome.action.openPopup().catch(() => {
      chrome.action.setBadgeText({ text: '!' });
      setTimeout(() => chrome.action.setBadgeText({ text: '' }), 2000);
    });
    return false;
  }

  if (message.type === 'SYNC_HISTORY') {
    // Fire-and-forget; syncHistory self-throttles and is single-flight.
    syncHistory(message.username);
    return false;
  }

  if (message.type === 'GET_BROWSER_READ_IDS') {
    // F6 browser-history add-on. chrome.history isn't exposed to content scripts,
    // so the content script asks us. Returns { workId: lastVisitTime } or {}.
    getBrowserReadIds().then(sendResponse);
    return true; // async response
  }

  if (message.type === 'CHECK_SAVED_SEARCHES') {
    // F14 — refresh saved-search "new" counts (throttled per search). Fire-and-forget.
    checkSavedSearches(!!message.force);
    return false;
  }

  if (message.type === 'REFRESH_HISTORY_CACHE') {
    // Incremental refresh: pull works read since the last sync (forces past the
    // 10-min throttle). Keeps the existing cache — does NOT rebuild from scratch.
    chrome.storage.local.get('username', ({ username }) => {
      if (username) syncHistory(username, true);
    });
    return false;
  }

  return false;
});
