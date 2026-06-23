window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// Shared utility: get or create the "Extra Filters" fieldset at the end of the advanced search
// form (form.verbose). Called by F5 (creator) and F6 (appender). Lives on ao3e so F6 can use it.
ao3e.getExtraFiltersFieldset = function (form) {
  let fs = form.querySelector('#ao3e-extra-filters');
  if (fs) return fs;

  fs = document.createElement('fieldset');
  fs.id = 'ao3e-extra-filters';

  const legend = document.createElement('legend');
  legend.textContent = 'Extra Filters';
  fs.appendChild(legend);

  const dl = document.createElement('dl');
  fs.appendChild(dl);

  // Insert after the last native fieldset (the sort/submit one)
  const submitBtn     = form.querySelector('[type="submit"]');
  const lastFieldset  = submitBtn?.closest('fieldset');
  if (lastFieldset) {
    lastFieldset.after(fs);
  } else {
    form.appendChild(fs);
  }

  return fs;
};

// F5 — "Hide single-chapter works" checkbox in Extra Filters; removes 1/1 blurbs from results
ao3e.features.hideSingle = {
  init(settings) {
    this._addFormControl();
    this._filterResults();
  },

  _addFormControl() {
    // Target the advanced search form specifically, not the header's quick-search bar
    const form = document.querySelector('form.verbose')
               ?? document.querySelector('select[name="work_search[rating_ids]"]')?.closest('form');
    if (!form) return;

    const fs = ao3e.getExtraFiltersFieldset(form);
    const dl = fs.querySelector('dl');
    if (dl.querySelector('#ao3e-hide-single')) return; // idempotent

    const dt = document.createElement('dt');
    const dd = document.createElement('dd');

    const label = document.createElement('label');
    const cb    = document.createElement('input');
    cb.type  = 'checkbox';
    cb.id    = 'ao3e-hide-single';
    cb.name  = 'ao3e_hide_single_ui'; // not submitted — we use a hidden input
    // Reflect current URL state so the box stays checked on subsequent pages
    if (new URLSearchParams(location.search).get('ao3e_hide_single') === '1') {
      cb.checked = true;
    }
    label.appendChild(cb);
    label.appendChild(document.createTextNode(' Hide single-chapter works'));
    dt.appendChild(label);
    dl.appendChild(dt);
    dl.appendChild(dd); // empty dd keeps the dl layout consistent

    form.addEventListener('submit', () => {
      if (!cb.checked) return;
      // Remove any existing input first so a double-submit doesn't append a duplicate.
      form.querySelectorAll('input[name="ao3e_hide_single"]').forEach(el => el.remove());
      const hidden = document.createElement('input');
      hidden.type  = 'hidden';
      hidden.name  = 'ao3e_hide_single';
      hidden.value = '1';
      form.appendChild(hidden);
    });
  },

  _filterResults() {
    if (new URLSearchParams(location.search).get('ao3e_hide_single') !== '1') return;

    document.querySelectorAll('li.work.blurb').forEach(blurb => {
      const chapText = blurb.querySelector('dd.chapters')?.textContent?.trim();
      // "1/1" = complete one-shot; "1/?" = in-progress → keep
      if (chapText === '1/1') blurb.remove();
    });
  }
};
