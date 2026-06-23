window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F3 — "Main ship" row below Relationships.
// The input mirrors the native relationship input exactly (class + all data-* attributes)
// so AO3's jQuery autocomplete widget activates on it. No custom dropdown needed.
// On submit the value is appended to work_search[relationship_names] (AO3 pre-filters)
// and stored in ao3e_main_ship for the client-side first-listed-ship check.
ao3e.features.mainShip = {

  init(settings) {
    this._addFormControl();
    this._filterResults();
  },

  _addFormControl() {
    const form = document.querySelector('form.verbose')
               ?? document.querySelector('[name="work_search[query]"]')?.closest('form');
    if (!form || form.querySelector('#ao3e-main-ship-dt')) return;

    const relInput = form.querySelector('[name="work_search[relationship_names]"]');
    if (!relInput) return;
    const relDd = relInput.closest('dd');
    if (!relDd) return;

    // Mirror the native relationship input so AO3's autocomplete fully activates:
    //   • className   → jQuery event-delegation hook
    //   • data-*      → tells AO3's widget which endpoint and options to use
    // We do NOT copy `name` or `value` — the input is for display only.
    const input = document.createElement('input');
    input.type  = 'text';
    input.id    = 'ao3e-main-ship-input';
    input.name  = '';
    input.className   = relInput.className;
    input.placeholder = relInput.placeholder || '';

    for (const { name, value } of relInput.attributes) {
      if (name.startsWith('data-')) input.setAttribute(name, value);
    }

    // Restore value from a previous search
    const stored = new URLSearchParams(location.search).get('ao3e_main_ship') || '';
    if (stored) input.value = stored;

    // ── dt / dd ──
    const dt  = document.createElement('dt');
    dt.id     = 'ao3e-main-ship-dt';
    const lbl = document.createElement('label');
    lbl.htmlFor     = 'ao3e-main-ship-input';
    lbl.textContent = 'Main ship';
    dt.appendChild(lbl);

    const dd = document.createElement('dd');
    dd.appendChild(input);

    relDd.after(dd);
    relDd.after(dt);

    // ── Submit ──
    form.addEventListener('submit', () => {
      const val = input.value.trim();
      if (!val) return;
      // Idempotent: if the hidden input already exists, this submit event has already
      // been handled (e.g. double-click). Running again would append the ship name
      // twice ("Ship A, Ship A") and add a duplicate hidden input.
      if (form.querySelector('input[name="ao3e_main_ship"]')) return;

      // Append to relationship_names so AO3 pre-filters to works that have this ship
      relInput.value = relInput.value.trim()
        ? relInput.value.trim() + ', ' + val
        : val;

      // Carry value into URL for the client-side first-ship check
      const h = document.createElement('input');
      h.type  = 'hidden';
      h.name  = 'ao3e_main_ship';
      h.value = val;
      form.appendChild(h);
    });
  },

  _filterResults() {
    const ship = new URLSearchParams(location.search).get('ao3e_main_ship');
    if (!ship) return;
    const needle = ship.trim().toLowerCase();

    document.querySelectorAll('li.work.blurb').forEach(blurb => {
      const firstLink =
        blurb.querySelector('li.relationships ul li:first-child a') ??
        blurb.querySelector('li.relationships a')                   ??
        blurb.querySelector('.relationships a');

      if (!firstLink) return;

      const first = firstLink.textContent.trim().toLowerCase();
      if (!first.includes(needle) && !needle.includes(first)) {
        blurb.remove();
      }
    });
  }
};
