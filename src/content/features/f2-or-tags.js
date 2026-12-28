window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F2 — "Match: all / any" radio below Additional Tags.
// "any" sends the tags as an OR clause in Any Field, plus ao3e_or_tags so they can be put
// back when the search is edited.
//
// AO3 turns Additional Tags into tag chips while the page loads (jquery.tokeninput) and
// then ignores changes to the underlying input. So we never edit the field: tags go back
// in through the URL, and AO3 renders them itself.
ao3e.features.orTags = {
  init(settings) {
    // Results page: AO3's "Edit Your Search" link repeats the current URL's params.
    document.querySelectorAll('a[href*="edit_search="]').forEach(link => {
      link.href = this._editUrl(link.href) || link.href;
    });

    // Must be the advanced search form, not the header search bar
    const form = document.querySelector('form.verbose')
               ?? document.querySelector('select[name="work_search[rating_ids]"]')?.closest('form');
    if (!form) return;

    // Edit page opened without going through the rewritten link (bookmark, old tab)
    const fixedUrl = this._editUrl(location.href);
    if (fixedUrl) {
      location.replace(fixedUrl);
      return;
    }

    // Use attribute selector (no tag prefix) so it matches both <input> and <textarea>
    const freeformInput = form.querySelector('[name="work_search[freeform_names]"]');
    if (!freeformInput) return;

    const dd = freeformInput.closest('dd');
    if (!dd || dd.querySelector('.ao3e-or-and')) return; // idempotent

    // ── Inject the radios ──
    const wrap = document.createElement('div');
    wrap.className = 'ao3e-or-and';
    wrap.style.cssText = 'margin-top:0.35em;font-size:0.9em;';

    const prefix = document.createElement('span');
    prefix.textContent = 'Match: ';
    wrap.appendChild(prefix);

    const params = new URLSearchParams(location.search);
    const mode   = params.get('ao3e_or_tags') ? 'any' : params.get('ao3e_tag_mode');

    ['all', 'any'].forEach(val => {
      const label = document.createElement('label');
      label.style.marginRight = '0.8em';
      const radio = document.createElement('input');
      radio.type  = 'radio';
      radio.name  = 'ao3e_tag_mode';
      radio.value = val;
      radio.checked = val === (mode === 'any' ? 'any' : 'all');
      label.appendChild(radio);
      label.appendChild(document.createTextNode(' ' + val));
      wrap.appendChild(label);
    });

    dd.appendChild(wrap);

    // ── Back button ──
    // Browsers refill the hidden input only after AO3 has drawn its chips, so the tags
    // would come back invisible. Keep them in this page's URL for AO3 to render instead.
    form.addEventListener('submit', () => {
      const url = new URL(location.href);
      url.searchParams.set('edit_search', 'true'); // form, not results
      ['query', 'freeform_names'].map(k => `work_search[${k}]`).forEach(name => {
        url.searchParams.set(name, form.querySelector(`[name="${name}"]`)?.value || '');
      });
      url.searchParams.set('ao3e_tag_mode',
        wrap.querySelector('input[name="ao3e_tag_mode"]:checked')?.value || 'all');
      url.searchParams.delete('ao3e_or_tags');
      history.replaceState(history.state, '', url);
    });

    // ── Submit ──
    // Changes only the data being sent, so the form still shows the tags after Back.
    // Also runs for `new FormData(form)`, which F13 uses to save a search.
    form.addEventListener('formdata', ({ formData }) => {
      if (formData.get('ao3e_tag_mode') !== 'any') return;

      const tags = this._split(formData.get('work_search[freeform_names]'));
      if (tags.length <= 1) return; // single tag — OR changes nothing

      const query = (formData.get('work_search[query]') || '').trim();
      formData.set('work_search[query]', `${query} ${this._clause(tags)}`.trim());
      formData.set('work_search[freeform_names]', '');
      formData.set('ao3e_or_tags', tags.join(','));
    });
  },

  _split(value) {
    return (value || '').split(',').map(t => t.trim()).filter(Boolean);
  },

  _clause(tags) {
    return '(' + tags.join(' OR ') + ')';
  },

  // The same URL with the tags moved from Any Field back to Additional Tags,
  // or null if there is nothing to move.
  _editUrl(href) {
    const url    = new URL(href, location.origin);
    const params = url.searchParams;
    const tags   = this._split(params.get('ao3e_or_tags'));
    if (!tags.length || params.get('work_search[freeform_names]')) return null;

    const query = (params.get('work_search[query]') || '')
      .replace(this._clause(tags), () => '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    params.set('work_search[query]', query);
    params.set('work_search[freeform_names]', tags.join(','));
    return url.toString();
  }
};
