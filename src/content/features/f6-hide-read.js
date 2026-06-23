window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F6 — "Hide works I've already read"; filters results against a local readWorkIds cache.
// init() adds the search-form control (search page only). The actual blurb filtering
// runs via _filterResults(), dispatched from main.js on listing/search pages — the
// results live on /works?... (pageType "listing"), not the search form page.
ao3e.features.hideRead = {
  async init(settings) {
    await this._addFormControl(settings);
  },

  // ── Form control ─────────────────────────────────────────────────────────

  async _addFormControl(settings) {
    const form = document.querySelector('form.verbose')
               ?? document.querySelector('select[name="work_search[rating_ids]"]')?.closest('form');
    if (!form) return;

    // F5 must have already created the fieldset; if not, create it now
    const fs = ao3e.getExtraFiltersFieldset(form);
    const dl = fs.querySelector('dl');
    if (dl.querySelector('#ao3e-hide-read')) return; // idempotent

    const params      = new URLSearchParams(location.search);
    const alreadyOn   = params.get('ao3e_hide_read') === '1';
    const currentMode = params.get('ao3e_read_mode') || 'ever';

    // ── dt: the main checkbox ──
    const dt    = document.createElement('dt');
    const label = document.createElement('label');
    const cb    = document.createElement('input');
    cb.type    = 'checkbox';
    cb.id      = 'ao3e-hide-read';
    cb.checked = alreadyOn;
    label.appendChild(cb);
    label.appendChild(document.createTextNode(" Hide works I've already read"));
    dt.appendChild(label);

    // ── dd: the mode dropdown (disabled until checkbox is ticked) ──
    const dd         = document.createElement('dd');
    const modeLabel  = document.createElement('label');
    modeLabel.htmlFor = 'ao3e-read-mode';
    modeLabel.textContent = 'Read means: visited ';
    const modeSelect = document.createElement('select');
    modeSelect.id       = 'ao3e-read-mode';
    modeSelect.disabled = !alreadyOn;

    [['ever', 'ever'], ['notLastYear', 'within the last year']].forEach(([val, text]) => {
      const opt   = document.createElement('option');
      opt.value   = val;
      opt.textContent = text;
      if (val === currentMode) opt.selected = true;
      modeSelect.appendChild(opt);
    });

    modeLabel.appendChild(modeSelect);
    dd.appendChild(modeLabel);

    dl.appendChild(dt);
    dl.appendChild(dd);

    // Keep the flags as LIVE hidden inputs (synced on change) rather than appending
    // them in a submit handler — the latter can be missed if AO3's own JS handles
    // the submit first. This guarantees ao3e_hide_read is in the GET query string.
    const syncFlags = () => {
      form.querySelectorAll('input.ao3e-hideread-flag').forEach(el => el.remove());
      if (!cb.checked) return;
      [['ao3e_hide_read', '1'], ['ao3e_read_mode', modeSelect.value]].forEach(([n, v]) => {
        const h = document.createElement('input');
        h.type      = 'hidden';
        h.name      = n;
        h.value     = v;
        h.className = 'ao3e-hideread-flag';
        form.appendChild(h);
      });
    };

    cb.addEventListener('change', () => { modeSelect.disabled = !cb.checked; syncFlags(); });
    modeSelect.addEventListener('change', syncFlags);
    syncFlags(); // reflect any restored-from-URL state immediately
  },

  // ── Results filtering ─────────────────────────────────────────────────────

  // Hides read works using two sources, merged: the AO3 reading-history cache the
  // service worker maintains (readWorkIds), and — when enabled in the popup — the
  // user's own browser history (queried via the service worker, since chrome.history
  // isn't available to content scripts). Each source maps workId → lastVisited(ms).
  async _filterResults(settings) {
    const params = new URLSearchParams(location.search);
    if (params.get('ao3e_hide_read') !== '1') {
      console.info('[AO3E F6] hide-read flag not in URL — not filtering this page');
      return;
    }

    const mode = params.get('ao3e_read_mode') || 'ever';

    const { readWorkIds } = await chrome.storage.local.get('readWorkIds');
    const aoMap = readWorkIds || {};
    const brMap = settings.useBrowserHistory ? await this._browserReadIds() : {};

    const blurbs = document.querySelectorAll('li.work.blurb');
    console.info('[AO3E F6] mode=%s · AO3 cache=%d · browser=%d (useBrowser=%s) · blurbs=%d',
      mode, Object.keys(aoMap).length, Object.keys(brMap).length, !!settings.useBrowserHistory, blurbs.length);

    if (!Object.keys(aoMap).length && !Object.keys(brMap).length) {
      console.info('[AO3E F6] read set is EMPTY — nothing to filter. Enable browser history or wait for the AO3 cache to build.');
      return;
    }

    const now     = Date.now();
    const oneYear = 365 * 24 * 60 * 60 * 1000;
    let removed = 0;

    blurbs.forEach(blurb => {
      const workId = this._workIdFromBlurb(blurb);
      if (!workId) return;

      // Most-recent visit across both sources; 0 means "not read in either".
      const lastVisit = Math.max(aoMap[workId] || 0, brMap[workId] || 0);
      if (!lastVisit) return;

      if (mode === 'ever' || (mode === 'notLastYear' && (now - lastVisit) <= oneYear)) {
        blurb.remove();
        removed++;
      }
    });

    console.info('[AO3E F6] removed %d of %d blurbs', removed, blurbs.length);
  },

  // Ask the service worker for { workId: lastVisitTime } from the browser history.
  // Returns {} if the optional "history" permission hasn't been granted.
  async _browserReadIds() {
    try {
      return (await chrome.runtime.sendMessage({ type: 'GET_BROWSER_READ_IDS' })) || {};
    } catch {
      return {};
    }
  },

  // ── Cache helpers ─────────────────────────────────────────────────────────

  _workIdFromBlurb(blurb) {
    // <li id="work_12345" ...> is the most reliable source
    const idAttr = blurb.id || '';
    const fromId = idAttr.match(/^work_(\d+)$/)?.[1];
    if (fromId) return fromId;

    // Fallback: title link href
    const link = blurb.querySelector('h4.heading a[href*="/works/"]');
    return link?.href?.match(/\/works\/(\d+)/)?.[1] ?? null;
  }
};
