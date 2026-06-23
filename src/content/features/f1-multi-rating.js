window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// Verified from AO3's tags_helper.rb get_ratings_class() — these are the CSS classes
// AO3 puts on the rating span inside ul.required-tags on every work blurb.
const RATING_CLASS_MAP = {
  'not rated':             'rating-notrated',
  'general audiences':     'rating-general-audience',
  'teen and up audiences': 'rating-teen',
  'mature':                'rating-mature',
  'explicit':              'rating-explicit',
};

ao3e.features.multiRating = {

  init(settings) {
    const select = document.querySelector('select[name="work_search[rating_ids]"]');
    if (!select) return;

    const form = select.closest('form');
    const dd   = select.closest('dd');
    if (!form || !dd || dd.querySelector('.ao3e-rating-checks')) return;

    // Restore which labels were active on the previous search.
    const saved = (new URLSearchParams(location.search).get('ao3e_ratings') || '')
      .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

    // Hide the original select so it doesn't submit a rating_ids value.
    select.hidden   = true;
    select.disabled = true;

    const ul = document.createElement('ul');
    ul.className = 'ao3e-rating-checks';
    ul.style.cssText = 'list-style:none;margin:0.2em 0 0;padding:0;';

    [...select.options].filter(o => o.value).forEach(opt => {
      const label = opt.textContent.trim();
      const li  = document.createElement('li');
      const lbl = document.createElement('label');
      const cb  = document.createElement('input');
      cb.type          = 'checkbox';
      cb.dataset.label = label;
      cb.checked       = saved.includes(label.toLowerCase());
      // Keep the hidden input in sync immediately on every change —
      // so it is already present in the form well before submit fires.
      cb.addEventListener('change', () => this._syncHidden(form));
      lbl.appendChild(cb);
      lbl.appendChild(document.createTextNode(' ' + label));
      li.appendChild(lbl);
      ul.appendChild(li);
    });

    dd.appendChild(ul);
    this._syncHidden(form);   // set initial state
    // NOTE: blurb filtering (_filterResults) runs from main.js on listing pages,
    // since the results live on /works?... (pageType "listing"), not this form page.
  },

  // Maintain a single hidden input whose value is always the comma-joined list
  // of checked labels. Disabled (= not submitted) when nothing is checked.
  _syncHidden(form) {
    let h = form.querySelector('input.ao3e-rating-param');
    if (!h) {
      h           = document.createElement('input');
      h.type      = 'hidden';
      h.name      = 'ao3e_ratings';
      h.className = 'ao3e-rating-param';
      form.appendChild(h);
    }
    const labels = [...form.querySelectorAll('.ao3e-rating-checks input[type="checkbox"]:checked')]
      .map(cb => cb.dataset.label);
    h.value    = labels.join(',');
    h.disabled = labels.length === 0;
  },

  // Remove blurbs whose rating CSS class is not in the wanted set.
  // Uses RATING_CLASS_MAP so the match is against AO3's own CSS class,
  // not fragile text content.
  _filterResults() {
    const param = new URLSearchParams(location.search).get('ao3e_ratings');
    if (!param) return;

    const wanted = param.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    if (!wanted.length) return;

    // A per-page filter is active — tell the user why some pages look empty.
    ao3e.features.multiRating._addPerPageNote();

    document.querySelectorAll('li.work.blurb').forEach(blurb => {
      const span = blurb.querySelector('.required-tags span[class*="rating-"]');
      if (!span) return;

      const keep = wanted.some(label => {
        const cls = RATING_CLASS_MAP[label];
        return cls ? span.classList.contains(cls) : false;
      });

      if (!keep) blurb.remove();
    });
  },

  // Append a note after AO3's "You searched for:" heading explaining that
  // some filters are applied client-side (per page), so pages can be blank.
  // Located by text content so it survives AO3 markup tweaks. Idempotent.
  _addPerPageNote() {
    if (document.querySelector('.ao3e-perpage-note')) return;

    const heading = [...document.querySelectorAll('h2.heading, h3.heading, .heading')]
      .find(el => /you searched for/i.test(el.textContent));
    if (!heading) return;

    const note = document.createElement('p');
    note.className   = 'ao3e-perpage-note note';
    note.textContent = 'some filters are applied per page so some pages will be blank. working on making it better :)';
    heading.insertAdjacentElement('afterend', note);
  }
};
