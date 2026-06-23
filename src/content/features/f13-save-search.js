window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F13 — "Save this search". Adds a Save button on the search form (next to Submit)
// and on real results pages (under the heading). Persists the search URL + a name to
// settings.savedSearches so it can be revisited and checked for new works (F14).
ao3e.features.saveSearch = {

  // ── Search form page ──────────────────────────────────────────────────────
  initSearchPage(settings) {
    // form.verbose is AO3's class on the advanced search form — same selector used by F2/F3/F5/F6.
    // Do NOT fall back to the navbar search box: on the results page form.verbose is absent
    // and the fallback would inject the button into the header.
    const form = document.querySelector('form.verbose');
    if (!form || form.querySelector('.ao3e-save-search')) return;

    const submits = [...form.querySelectorAll('input[type="submit"], button[type="submit"]')];
    if (!submits.length) return;

    // AO3's search form has a submit at the top AND bottom of the long fieldset list.
    // Add a save button next to every submit so the user can save from either position.
    for (const submit of submits) {
      const btn = this._makeButton();
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const defaultName = this._defaultNameFromForm(form);
        const name = window.prompt('Name this search:', defaultName);
        if (name === null) return; // cancelled or suppressed by browser
        try {
          await this._persist(this._urlFromForm(form), name.trim() || defaultName || 'Saved search');
          // Mark every save button in this form to keep them in sync
          form.querySelectorAll('.ao3e-save-search').forEach(b => this._markSaved(b));
        } catch (err) {
          console.error('[AO3E F13] save failed:', err);
        }
      });

      // Insert as a new <li> sibling if the submit lives in AO3's <ul class="actions">,
      // otherwise fall back to inserting right after the submit element.
      const parentLi = submit.closest('li');
      if (parentLi) {
        const li = document.createElement('li');
        li.appendChild(btn);
        parentLi.after(li);
      } else {
        submit.after(' ', btn);
      }
    }
  },

  // ── Results page ──────────────────────────────────────────────────────────
  // Adds "★ Save search" next to AO3's "Edit Your Search" nav link on the search
  // results view. The results view renders at /works/search?work_search[...]=...
  // (same path as the form) but WITHOUT form.verbose in the DOM, which is how we
  // distinguish it from the edit/form view that initSearchPage handles.
  initResultsPage(settings) {
    // If the verbose form is present we're on the form view — initSearchPage handles it.
    if (document.querySelector('form.verbose')) return;

    const editLink = [...document.querySelectorAll('a')]
      .find(a => /edit your search/i.test(a.textContent.trim()));
    if (!editLink || editLink.parentNode.querySelector('.ao3e-save-search')) return;

    const btn = this._makeButton();
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const url = this._urlFromResults();
      const defaultName = this._defaultNameFromUrl(url);
      const name = window.prompt('Name this search:', defaultName);
      if (name === null) return;
      try {
        await this._persist(url, name.trim() || defaultName || 'Saved search');
        this._markSaved(btn);
      } catch (err) {
        console.error('[AO3E F13] save failed:', err);
      }
    });

    const parentLi = editLink.closest('li');
    if (parentLi) {
      const li = document.createElement('li');
      li.appendChild(btn);
      parentLi.after(li);
    } else {
      editLink.after(' ', btn);
    }
  },

  // ── UI ────────────────────────────────────────────────────────────────────
  _makeButton() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'button ao3e-save-search';
    btn.textContent = '★ Save search';
    return btn;
  },

  _markSaved(btn) {
    btn.textContent = '✓ Saved — manage';
    btn.classList.add('ao3e-saved');
    btn.onclick = () => chrome.runtime.sendMessage({ type: 'OPEN_POPUP' }).catch(() => {});
  },

  // ── Persistence ─────────────────────────────────────────────────────────--
  // Returns true if the search was newly saved, false if it was already saved.
  async _persist(url, name) {
    const settings = await ao3e.storage.getSettings();
    settings.savedSearches = settings.savedSearches || [];
    const norm = this._normalize(url);
    if (settings.savedSearches.some(s => this._normalize(s.url) === norm)) return false;

    const now = Date.now();
    settings.savedSearches.push({
      id: now.toString(36) + Math.random().toString(36).slice(2, 6),
      name,
      url: norm,            // normalized: ?page=N stripped
      createdAt: now,
      lastRunAt: now,
      // F14 fields — the first background check establishes topId (the marker).
      topId: null,
      newIds: [],
      lastCheckedAt: 0,
      newCount: 0
    });
    await ao3e.storage.saveSettings(settings);
    return true;
  },

  // ── Helpers ─────────────────────────────────────────────────────────────--
  // Serialize the full search into a results URL, replicating each feature's
  // submit-handler logic so extension-only fields are captured correctly.
  _urlFromForm(form) {
    const params = new URLSearchParams();

    // Native fields + F1 (ao3e_ratings[] live hidden) + F6 (ao3e_hide_read live hiddens).
    // Skip UI-only extension fields that are not part of the results URL.
    new FormData(form).forEach((v, k) => {
      if (String(v).trim() === '') return;
      if (k === 'ao3e_tag_mode' || k === 'ao3e_hide_single_ui') return;
      params.append(k, v);
    });

    // F5: checkbox uses a UI-only name — read .checked directly.
    if (form.querySelector('#ao3e-hide-single')?.checked) {
      params.set('ao3e_hide_single', '1');
    }

    // F3: main-ship input has no name (display-only) — replicate submit handler.
    const mainShip = form.querySelector('#ao3e-main-ship-input')?.value?.trim();
    if (mainShip) {
      const relKey = 'work_search[relationship_names]';
      const existing = params.get(relKey) || '';
      params.set(relKey, existing ? `${existing}, ${mainShip}` : mainShip);
      params.set('ao3e_main_ship', mainShip);
    }

    // F2: "any" mode is a radio (ao3e_tag_mode) not in results URL — replicate submit handler.
    if (form.querySelector('input[name="ao3e_tag_mode"]:checked')?.value === 'any') {
      const freeformEl = form.querySelector('[name="work_search[freeform_names]"]');
      const tags = (freeformEl?.value || '').split(',').map(t => t.trim()).filter(Boolean);
      if (tags.length > 1) {
        const orClause = '(' + tags.join(' OR ') + ')';
        const qKey = 'work_search[query]';
        params.set(qKey, params.get(qKey) ? `${params.get(qKey)} ${orClause}` : orClause);
        params.delete('work_search[freeform_names]');
        params.set('ao3e_or_tags', tags.join(','));
      }
    }

    const action = form.getAttribute('action') || '/works';
    return `${new URL(action, location.origin).pathname}?${params.toString()}`;
  },

  _normalize(url) {
    try {
      const u = new URL(url, location.origin);
      u.searchParams.delete('page');
      return u.toString();
    } catch {
      return url;
    }
  },

  _defaultNameFromForm(form) {
    const pick = n => form.querySelector(`[name="work_search[${n}]"]`)?.value?.trim();
    const parts = [pick('fandom_names'), pick('relationship_names'), pick('freeform_names'), pick('query')].filter(Boolean);
    return parts.join(' · ') || 'Saved search';
  },

  // Build a clean save URL from the results page's current location, stripping
  // transient params (commit, edit_search, page) that shouldn't be part of the saved URL.
  _urlFromResults() {
    const u = new URL(location.href);
    u.searchParams.delete('commit');
    u.searchParams.delete('edit_search');
    u.searchParams.delete('page');
    return u.toString();
  },

  _defaultNameFromUrl(url) {
    try {
      const p = new URL(url, location.origin).searchParams;
      const pick = n => p.get(`work_search[${n}]`)?.trim();
      const parts = [pick('fandom_names'), pick('relationship_names'), pick('freeform_names'), pick('query')].filter(Boolean);
      return parts.join(' · ') || 'Saved search';
    } catch {
      return 'Saved search';
    }
  }
};
