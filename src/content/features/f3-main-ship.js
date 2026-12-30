window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F3 — "Main ships" row below Relationships (up to two).
// The input mirrors the native relationship input (class + all data-* attributes)
// so AO3's jQuery autocomplete widget activates on it. No custom dropdown needed.
//
// The ships are sent in work_search[relationship_names] too, so AO3 pre-filters, and in
// ao3e_main_ship for the client-side position check. When the search is edited they must
// only come back in our row. AO3 turns the native field into tag chips while the page
// loads and then ignores changes to it, so (like F2) we never edit the field: the ships
// are added to the data being sent, and taken out again through the URL.
//
// F19 (main characters) reuses all of this with its own values for the constants below.
ao3e.features.mainShip = {
  MAX_TAGS: 2,
  TAG_KEY: 'work_search[relationship_names]', // native field
  PARAM: 'ao3e_main_ship',                    // our URL param
  ID: 'ao3e-main-ship',                       // prefix for element ids and classes
  NOUN: 'main ships',
  BLURB_TAGS: '.relationships a',

  init(settings) {
    // Results page: AO3's "Edit Your Search" link repeats the current URL's params.
    document.querySelectorAll('a[href*="edit_search="]').forEach(link => {
      link.href = this._editUrl(link.href) || link.href;
    });

    this._addFormControl();
    this._filterResults();
  },

  _addFormControl() {
    const form = document.querySelector('form.verbose')
               ?? document.querySelector('[name="work_search[query]"]')?.closest('form');
    if (!form || form.querySelector(`#${this.ID}-dt`)) return;

    const tagInput = form.querySelector(`[name="${this.TAG_KEY}"]`);
    if (!tagInput) return;
    const tagDd = tagInput.closest('dd');
    if (!tagDd) return;

    // Edit page opened without going through the rewritten link (bookmark, old tab)
    const fixedUrl = this._editUrl(location.href);
    if (fixedUrl) {
      location.replace(fixedUrl);
      return;
    }

    // Mirror the native input so AO3's autocomplete fully activates:
    //   • className   → jQuery event-delegation hook
    //   • data-*      → tells AO3's widget which endpoint and options to use
    // We do NOT copy `name` or `value` — the input is for display only.
    const input = document.createElement('input');
    input.type  = 'text';
    input.id    = `${this.ID}-input`;
    input.name  = '';
    input.className   = tagInput.className;
    input.placeholder = tagInput.placeholder || '';

    for (const { name, value } of tagInput.attributes) {
      if (name.startsWith('data-')) input.setAttribute(name, value);
    }

    input.setAttribute('data-autocomplete-token-limit', this.MAX_TAGS);

    // Restore value from a previous search
    input.value = this._picked(new URLSearchParams(location.search).get(this.PARAM)).join(',');

    // ── dt / dd ──
    const dt  = document.createElement('dt');
    dt.id     = `${this.ID}-dt`;
    const lbl = document.createElement('label');
    lbl.htmlFor     = `${this.ID}-input`;
    lbl.textContent = `${this.NOUN[0].toUpperCase()}${this.NOUN.slice(1)} (max ${this.MAX_TAGS})`;
    dt.appendChild(lbl);

    const dd = document.createElement('dd');
    dd.appendChild(input);

    const note = document.createElement('p');
    note.className = `${this.ID}-note note`;
    note.setAttribute('role', 'status');
    dd.appendChild(note);
    this._enforceLimit(dd, note);

    tagDd.after(dd);
    tagDd.after(dt);

    // AO3 only looks for new autocomplete fields when its own jQuery changes something.
    // If it has already set up the native field, make it look again: hovering a tag list
    // toggles a class. Until then ours is a plain text box with no limit.
    const nativeItem = tagDd.querySelector('ul.autocomplete li.input');
    ['mouseover', 'mouseout'].forEach(type =>
      nativeItem?.dispatchEvent(new MouseEvent(type, { bubbles: true })));

    // ── Back button ──
    // Our input is rebuilt from the URL, so keep the current values in this page's URL.
    // Listens on document so it runs after AO3's widget has added any half-typed tag.
    document.addEventListener('submit', (e) => {
      if (e.target !== form) return;
      const url = new URL(location.href);
      url.searchParams.set('edit_search', 'true'); // form, not results
      url.searchParams.set(this.TAG_KEY, tagInput.value);
      url.searchParams.set(this.PARAM, this._picked(input.value).join(','));
      history.replaceState(history.state, '', this._editUrl(url.href) || url);
    });

    // ── Submit ──
    // Changes only the data being sent, never the native field.
    // Also runs for `new FormData(form)`, which F13 uses to save a search.
    form.addEventListener('formdata', ({ formData }) => {
      const picked = this._picked(input.value);
      if (!picked.length) return;

      const others = this._without(this._split(formData.get(this.TAG_KEY)), picked);
      formData.set(this.TAG_KEY, [...others, ...picked].join(','));
      formData.set(this.PARAM, picked.join(','));
    });
  },

  // Hides the text box while the row is full and shows it again when a tag is removed.
  // AO3's own limit misses pasted lists, which add every tag in them: remove the extras.
  _enforceLimit(dd, note) {
    let full = false;
    new MutationObserver(() => {
      const box = dd.querySelector('li.input');
      if (!box) return; // AO3's widget isn't there yet

      const tags   = [...dd.querySelectorAll('li.added')];
      const extras = tags.slice(this.MAX_TAGS);
      if (extras.length) {
        const names = extras.map(li => li.firstChild.textContent.trim());
        note.textContent = `Only ${this.MAX_TAGS} ${this.NOUN} can be used. Not added: ${names.join(', ')}`;
        extras.reverse().forEach(li => li.querySelector('.delete')?.click());
      }

      const wasFull = full;
      full = tags.length >= this.MAX_TAGS;
      box.style.display = full ? 'none' : '';
      if (wasFull && !full) {
        note.textContent = '';
        box.querySelector('input')?.focus(); // AO3 tried to while it was still hidden
      }
    }).observe(dd, { childList: true, subtree: true });
  },

  _split(value) {
    return (value || '').split(',').map(t => t.trim()).filter(Boolean);
  },

  _unique(value) {
    return this._split(value)
      .filter((t, i, all) => all.findIndex(o => o.toLowerCase() === t.toLowerCase()) === i);
  },

  // Main tags from a comma-separated value: no repeats, at most MAX_TAGS.
  _picked(value) {
    return this._unique(value).slice(0, this.MAX_TAGS);
  },

  // Tidies the native tag list in a URL's params (spacing, repeats), so searches saved
  // by older versions ("A, B" or "A, A") still match. Used by F13 and F14 to compare URLs.
  normalizeParams(params) {
    if (!params.has(this.TAG_KEY)) return;
    params.set(this.TAG_KEY, this._unique(params.get(this.TAG_KEY)).join(','));
  },

  _without(tags, remove) {
    const drop = new Set(remove.map(t => t.toLowerCase()));
    return tags.filter(t => !drop.has(t.toLowerCase()));
  },

  // The same URL with the main tags taken out of the native field,
  // or null if there is nothing to take out.
  _editUrl(href) {
    const url  = new URL(href, location.origin);
    const tags = this._split(url.searchParams.get(this.TAG_KEY));
    const rest = this._without(tags, this._picked(url.searchParams.get(this.PARAM)));
    if (rest.length === tags.length) return null;

    url.searchParams.set(this.TAG_KEY, rest.join(','));
    return url.toString();
  },

  // One picked tag: it must be the work's first tag of this kind.
  // Several: they must be the work's first tags, in any order.
  _filterResults() {
    const picked = this._picked(new URLSearchParams(location.search).get(this.PARAM))
      .map(t => t.toLowerCase());
    if (!picked.length) return;

    document.querySelectorAll('li.work.blurb').forEach(blurb => {
      const tags = [...blurb.querySelectorAll(this.BLURB_TAGS)]
        .map(a => a.textContent.trim().toLowerCase());
      if (!tags.length) return;

      if (!this._pairUp(picked, tags.slice(0, picked.length))) blurb.remove();
    });
  },

  // True if every picked tag can be matched to a different one of the work's tags.
  _pairUp([pick, ...rest], tags) {
    if (!pick) return true;
    return tags.some((tag, i) =>
      this._matches(tag, pick) && this._pairUp(rest, tags.filter((_, j) => j !== i)));
  },

  _matches(tag, pick) {
    return !!tag && (tag.includes(pick) || pick.includes(tag));
  }
};
