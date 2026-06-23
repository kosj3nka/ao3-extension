window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F2 — "Match: all / any" radio below Additional Tags.
// "any" puts the tags in Additional Tags for display, but secretly submits them as an OR query.
// On the results/edit-search page the OR clause is stripped back out of Any Field and the tags
// are restored to Additional Tags so the user always sees them in the right place.
ao3e.features.orTags = {
  init(settings) {
    // Must be the advanced search form, not the header search bar
    const form = document.querySelector('form.verbose')
               ?? document.querySelector('select[name="work_search[rating_ids]"]')?.closest('form');
    if (!form) return;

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

    const radios = {};
    ['all', 'any'].forEach((val, i) => {
      const label = document.createElement('label');
      label.style.marginRight = '0.8em';
      const radio = document.createElement('input');
      radio.type  = 'radio';
      radio.name  = 'ao3e_tag_mode';
      radio.value = val;
      radio.checked = (i === 0); // default: all
      radios[val] = radio;
      label.appendChild(radio);
      label.appendChild(document.createTextNode(' ' + val));
      wrap.appendChild(label);
    });

    dd.appendChild(wrap);

    // ── Restore state when arriving on results / Edit Search ──
    // If ao3e_or_tags is in the URL, the tags were moved to Any Field on the previous submit.
    // Put them back in Additional Tags and clear the OR clause from Any Field.
    const params  = new URLSearchParams(location.search);
    const orTags  = params.get('ao3e_or_tags');
    if (orTags) {
      const storedTags = orTags.split(',').map(t => t.trim()).filter(Boolean);
      const orClause   = '(' + storedTags.join(' OR ') + ')';

      // Pre-select "any"
      radios['all'].checked = false;
      radios['any'].checked = true;

      // Restore Additional Tags and notify any AO3 listeners watching the field
      freeformInput.value = storedTags.join(', ');
      freeformInput.dispatchEvent(new Event('input',  { bubbles: true }));
      freeformInput.dispatchEvent(new Event('change', { bubbles: true }));

      // Remove the OR clause from the Any Field so it doesn't confuse the user
      const queryInput = form.querySelector('[name="work_search[query]"]');
      if (queryInput) {
        queryInput.value = queryInput.value
          .replace(orClause, '')
          .replace(/\s{2,}/g, ' ')
          .trim();
        queryInput.dispatchEvent(new Event('input',  { bubbles: true }));
      }
    }

    // ── Submit handler ──
    form.addEventListener('submit', () => {
      const mode = wrap.querySelector('input[name="ao3e_tag_mode"]:checked')?.value;
      if (mode !== 'any') return;
      // Idempotent: a double-submit would append the OR clause a second time and add
      // a duplicate hidden input — bail out if we've already handled this submit.
      if (form.querySelector('input[name="ao3e_or_tags"]')) return;

      const raw  = freeformInput.value.trim();
      if (!raw) return;

      const tags = raw.split(',').map(t => t.trim()).filter(Boolean);
      if (tags.length <= 1) return; // single tag — OR changes nothing

      const orClause   = '(' + tags.join(' OR ') + ')';
      const queryInput = form.querySelector('input[name="work_search[query]"]');
      if (!queryInput) return;

      // Append OR clause to the query field (AO3's Elasticsearch supports it)
      queryInput.value = queryInput.value.trim()
        ? queryInput.value.trim() + ' ' + orClause
        : orClause;

      // Clear Additional Tags — the OR clause in query handles the matching
      freeformInput.value = '';

      // Store the original tags so we can restore them in Edit Search
      const hidden = document.createElement('input');
      hidden.type  = 'hidden';
      hidden.name  = 'ao3e_or_tags';
      hidden.value = tags.join(',');
      form.appendChild(hidden);
    });
  }
};
