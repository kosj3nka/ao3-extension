(async () => {
  const params = new URLSearchParams(location.search);
  const startYear = params.get('year') || 'all';

  const { historyBlurbs, historyCache, readWorkIds, settings } = await chrome.storage.local.get([
    'historyBlurbs', 'historyCache', 'readWorkIds'
  ]).then(async local => {
    const sync = await chrome.storage.sync.get('settings');
    return { ...local, settings: sync.settings || {} };
  });

  const wpm = settings.readingSpeedWpm || 238;
  document.getElementById('footer-wpm').textContent = wpm;

  if (!historyBlurbs || Object.keys(historyBlurbs).length === 0) {
    document.getElementById('empty-state').hidden = false;
    const { username } = await chrome.storage.local.get('username');
    document.getElementById('open-history-btn').href =
      `https://archiveofourown.org/users/${username || ''}/readings`;
    return;
  }

  document.getElementById('content').hidden = false;

  const years = [...new Set(
    Object.values(historyBlurbs)
      .map(b => b.lastVisited ? new Date(b.lastVisited).getFullYear() : null)
      .filter(Boolean)
  )].sort((a, b) => b - a);

  const yearSelect = document.getElementById('year-select');
  years.forEach(y => {
    const opt = document.createElement('option');
    opt.value = y;
    opt.textContent = y;
    yearSelect.appendChild(opt);
  });
  yearSelect.value = startYear;

  // Show cap note when the service worker has more works than F15 could index
  // (F15 stores lastPageFetched, not totalPages — old field name was wrong)
  const totalRead   = Object.keys(readWorkIds  || {}).length;
  const totalIndexed = Object.keys(historyBlurbs || {}).length;
  if (historyCache?.lastPageFetched >= 200 || totalRead > totalIndexed) {
    document.getElementById('cap-note').hidden = false;
  }

  function count(arr) {
    return arr.reduce((acc, v) => { acc[v] = (acc[v] || 0) + 1; return acc; }, {});
  }

  function top5(countMap) {
    return Object.entries(countMap).sort((a, b) => b[1] - a[1]).slice(0, 5);
  }

  function render(year) {
    const entries = Object.values(historyBlurbs).filter(b => {
      if (year === 'all') return true;
      return b.lastVisited && new Date(b.lastVisited).getFullYear() === Number(year);
    });

    // Use readWorkIds as the authoritative fics count — it's synced continuously by
    // the service worker and matches what the popup shows under "History cache".
    // historyBlurbs may be smaller (capped at 200 pages) and is used only for metadata.
    let ficsRead;
    if (year === 'all') {
      ficsRead = Math.max(totalRead, entries.length);
    } else {
      ficsRead = Math.max(
        Object.values(readWorkIds || {}).filter(ts => new Date(ts).getFullYear() === Number(year)).length,
        entries.length
      );
    }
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

    const allFandoms = entries.flatMap(b => b.fandoms || []);
    const allShips   = entries.flatMap(b => b.relationships || []);
    const allTags    = entries.flatMap(b => b.freeforms || []);

    function fillList(id, pairs) {
      const ol = document.getElementById(id);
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

    fillList('top-fandoms', top5(count(allFandoms)));
    fillList('top-ships',   top5(count(allShips)));
    fillList('top-tags',    top5(count(allTags)));
  }

  render(startYear);
  yearSelect.addEventListener('change', () => render(yearSelect.value));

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
