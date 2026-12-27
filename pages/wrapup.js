// ── Tag helpers ───────────────────────────────────────────────────────────

// "(Manga)", "(TV 2005)", "(Anime & Manga)", "(Marvel Movies)", "(2009)"…
const MEDIA_SUFFIX = /\s*\((?!.*\bRPF\b)(?:[^()]*\b(?:anime|manga|manhwa|manhua|webtoon|web ?comics?|comics?|cartoons?|animated|animation|tv|movies?|films?|live[- ]action|video games?|games?|visual novels?|novels?|light novels?|books?|podcasts?|radio|web series|series|musicals?|plays?|ova|drama|marvel|dcu)\b[^()]*|\d{4}[^()]*)\)$/i;
// " - All Media Types", " - Nora Sakavic", " & Related Fandoms"
const CREDIT_SUFFIX = /\s+[-–—]\s+(?!.*\bRPF\b)(?:(?!\s[-–—]\s).)+$|\s+(?:&|and) Related Fandoms$/i;

// Title without its medium or author: "Dandadan (Anime)" → "Dandadan"
function fandomTitle(name) {
  let title = name.trim();
  for (;;) {
    const next = title.replace(MEDIA_SUFFIX, '').replace(CREDIT_SUFFIX, '').trim();
    if (!next || next === title) return title;
    title = next;
  }
}

// What the dropped suffixes say about which work this is: year, author, comics universe.
function fandomDetails(tag) {
  const details = {};
  tag.split(/\s*\|\s*/).forEach(part => {
    let title = part.trim();
    for (;;) {
      const media  = title.match(MEDIA_SUFFIX)?.[0]  || '';
      const rest   = title.replace(MEDIA_SUFFIX, '');
      const credit = rest.match(CREDIT_SUFFIX)?.[0] || '';
      if (!media && !credit) break;
      details.year     ??= media.match(/\b(?:19|20)\d{2}\b/)?.[0];
      details.universe ??= media.match(/\b(?:marvel|dcu)\b/i)?.[0].toLowerCase();
      if (!/\b(?:media types|related fandoms)\b/i.test(credit)) {
        details.author ??= credit.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') || undefined;
      }
      title = rest.replace(CREDIT_SUFFIX, '').trim();
    }
  });
  return details;
}

// Same title, but different works: "(TV 1961)" vs "(TV 1998)", two different authors, or
// "(Marvel Movies)" vs "(TV 1961)". A year and an author can go together (an adaptation).
function areDifferentWorks(a, b) {
  const differ = key => a[key] && b[key] && a[key] !== b[key];
  return !!(differ('year') || differ('author') || differ('universe')
    || (a.universe && !b.universe && b.year) || (b.universe && !a.universe && a.year));
}

// Maps every AO3 fandom tag to one display name per fandom. Tags belong together when
// any of their "Original | Translated" titles match once medium and author are dropped,
// unless those say they are different works.
function groupFandoms(tags) {
  const uses = new Map();
  tags.forEach(t => uses.set(t, (uses.get(t) || 0) + 1));

  const keyOf = title => title.normalize('NFKD').toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^the\s+|\s+series$/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '') || title;

  // Most used first, so a tag that fits several groups joins the biggest one.
  const byUse = [...uses.keys()].sort((a, b) => uses.get(b) - uses.get(a));
  const groupsByKey = new Map(); // title key → Set of groups
  const groups = new Set();      // { tags, keys, details }
  byUse.forEach(tag => {
    const group = {
      tags: [tag],
      keys: new Set(tag.split(/\s*\|\s*/).filter(Boolean).map(t => keyOf(fandomTitle(t)))),
      details: [fandomDetails(tag)]
    };
    const matches = new Set([...group.keys].flatMap(k => [...(groupsByKey.get(k) || [])]));
    matches.forEach(other => {
      if (group.details.some(a => other.details.some(b => areDifferentWorks(a, b)))) return;
      group.tags.push(...other.tags);
      group.details.push(...other.details);
      other.keys.forEach(k => { group.keys.add(k); groupsByKey.get(k).delete(other); });
      groups.delete(other);
    });
    groups.add(group);
    group.keys.forEach(k => {
      if (!groupsByKey.has(k)) groupsByKey.set(k, new Set());
      groupsByKey.get(k).add(group);
    });
  });

  const named = [...groups].map(group => {
    const top = group.tags.reduce((a, b) => (uses.get(b) > uses.get(a) ? b : a));
    // A fandom with a single tag keeps its exact AO3 name.
    const name = group.tags.length === 1 ? top
      : top.split(/\s*\|\s*/).filter(Boolean).map(fandomTitle).join(' | ');
    return { group, top, name };
  });
  const taken = new Map();
  named.forEach(({ name }) => taken.set(name, (taken.get(name) || 0) + 1));

  const names = new Map();
  named.forEach(({ group, top, name }) => {
    // Different works with the same title show their full tag, so they stay apart.
    group.tags.forEach(t => names.set(t, taken.get(name) > 1 ? top : name));
  });
  return names;
}

// AO3 convention: "A/B" is romantic or sexual, "A & B" is platonic. Tags with neither
// (ship names like "Andreil") count as romantic unless they say otherwise.
function isRomantic(tag) {
  if (/\b(platonic|friendship)\b/i.test(tag)) return false;
  const names = tag.replace(/\([^()]*\)/g, ''); // "(Fate/stay night)" is not a ship
  if (names.includes('/')) return true;
  // "Minor or Background Relationship(s)", "No Romantic Relationship(s)"
  return !/\s(&|and)\s|\b(minor|background|other|no)\b.*\brelationships?\b/i.test(names);
}

(async () => {
  const params = new URLSearchParams(location.search);
  const startYear = params.get('year') || 'all';

  const { historyBlurbs = {}, historyCache, readWorkIds = {}, settings } = await chrome.storage.local.get([
    'historyBlurbs', 'historyCache', 'readWorkIds'
  ]).then(async local => {
    const sync = await chrome.storage.sync.get('settings');
    return { ...local, settings: sync.settings || {} };
  });

  const wpm = settings.readingSpeedWpm || 238;
  document.getElementById('footer-wpm').textContent = wpm;

  if (!Object.keys(historyBlurbs).length && !Object.keys(readWorkIds).length) {
    document.getElementById('empty-state').hidden = false;
    const { username } = await chrome.storage.local.get('username');
    document.getElementById('open-history-btn').href =
      `https://archiveofourown.org/users/${username || ''}/readings`;
    return;
  }

  document.getElementById('content').hidden = false;

  const reads  = readWorkIds;
  const allIds = [...new Set([...Object.keys(historyBlurbs), ...Object.keys(reads)])];

  // Year a work was last read, or null if unknown. AO3 dates are whole minutes;
  // anything else in readWorkIds is a "now" placeholder, not a real visit date.
  const yearOf = id => {
    const ts = Math.max(historyBlurbs[id]?.lastVisited || 0, reads[id] % 60000 === 0 ? reads[id] : 0);
    return ts ? new Date(ts).getFullYear() : null;
  };

  const years = [...new Set(
    allIds.map(yearOf).filter(Boolean)
  )].sort((a, b) => b - a);

  const yearSelect = document.getElementById('year-select');
  years.forEach(y => {
    const opt = document.createElement('option');
    opt.value = y;
    opt.textContent = y;
    yearSelect.appendChild(opt);
  });
  yearSelect.value = startYear;

  // Show cap note when indexing hasn't finished (e.g. AO3's rate limit cut it short),
  // or when the service worker has more works than F15 could index
  // (F15 stores lastPageFetched, not totalPages — old field name was wrong)
  const totalRead   = Object.keys(readWorkIds  || {}).length;
  const totalIndexed = Object.keys(historyBlurbs || {}).length;
  if (!historyCache?.complete || historyCache.lastPageFetched >= 200 || totalRead > totalIndexed) {
    document.getElementById('cap-note').hidden = false;
  }

  const TOP_SHORT = 5;
  const TOP_LONG  = 15;
  const expanded  = new Set(); // ids of lists showing TOP_LONG
  const romanticOnly = document.getElementById('romantic-only');
  const fandomName = groupFandoms(Object.values(historyBlurbs).flatMap(b => b.fandoms || []));

  // Ranks names by number of works. Each work counts once per name, so a fic tagged
  // with both the manga and the anime adds 1 to the merged fandom, not 2.
  function rank(entries, namesOf) {
    const counts = new Map();
    entries.forEach(b => new Set(namesOf(b)).forEach(
      name => counts.set(name, (counts.get(name) || 0) + 1)
    ));
    return [...counts].sort((a, b) => b[1] - a[1]);
  }

  function render(year) {
    const ids = allIds.filter(id => year === 'all' || yearOf(id) === Number(year));
    const entries = ids.map(id => historyBlurbs[id]).filter(Boolean);

    // Every indexed work counts, matching "History cache" in the popup. historyBlurbs
    // may be smaller (capped at 200 pages) and only supplies the detailed stats.
    const ficsRead = ids.length;
    const wordsRead = entries.reduce((s, b) => s + (b.words || 0), 0);
    const totalMin = Math.round(wordsRead / wpm);
    const hours = Math.floor(totalMin / 60);
    const mins = totalMin % 60;

    let timeStr;
    if (hours >= 48) {
      const days = Math.floor(hours / 24);
      const remH = hours % 24;
      timeStr = `${days}d ${remH}h`;
    } else if (hours > 0) {
      timeStr = mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
    } else {
      timeStr = `${mins}m`;
    }

    document.getElementById('stat-fics').textContent = ficsRead.toLocaleString();
    document.getElementById('stat-words').textContent = wordsRead.toLocaleString();
    document.getElementById('stat-time').textContent = timeStr;

    function fillList(id, ranked) {
      const ol = document.getElementById(id);
      const btn = document.querySelector(`.show-more[data-list="${id}"]`);
      const open = expanded.has(id);
      const pairs = ranked.slice(0, open ? TOP_LONG : TOP_SHORT);
      btn.hidden = ranked.length <= TOP_SHORT;
      btn.textContent = open ? 'Show less' : 'Show more';
      btn.setAttribute('aria-expanded', open);
      ol.innerHTML = '';
      if (pairs.length === 0) {
        ol.innerHTML = '<li style="color:#999;font-style:italic">None yet</li>';
        return;
      }
      pairs.forEach(([name, n]) => {
        const li = document.createElement('li');
        li.textContent = name;
        const span = document.createElement('span');
        span.className = 'count';
        span.textContent = ` (${n})`;
        li.appendChild(span);
        ol.appendChild(li);
      });
    }

    fillList('top-fandoms', rank(entries, b => (b.fandoms || []).map(f => fandomName.get(f))));
    fillList('top-ships',   rank(entries, b => (b.relationships || [])
      .filter(r => !romanticOnly.checked || isRomantic(r))));
    fillList('top-tags',    rank(entries, b => b.freeforms || []));
  }

  render(startYear);
  yearSelect.addEventListener('change', () => render(yearSelect.value));
  romanticOnly.addEventListener('change', () => render(yearSelect.value));
  document.querySelectorAll('.show-more').forEach(btn => btn.addEventListener('click', () => {
    const id = btn.dataset.list;
    if (!expanded.delete(id)) expanded.add(id);
    render(yearSelect.value);
  }));

  document.getElementById('refresh-link').addEventListener('click', e => {
    e.preventDefault();
    chrome.runtime.sendMessage({ type: 'REFRESH_HISTORY_CACHE' });
  });

  document.getElementById('change-speed-link').addEventListener('click', e => {
    e.preventDefault();
    chrome.action.openPopup?.();
  });

  document.getElementById('cap-note-history-link')?.addEventListener('click', async e => {
    e.preventDefault();
    const { username } = await chrome.storage.local.get('username');
    window.open(`https://archiveofourown.org/users/${username || ''}/readings`);
  });
})();
