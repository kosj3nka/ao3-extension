window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F4 — Auto-fill the user's preferred language on every fresh /works/search visit.
// "Fresh" means the URL doesn't already carry an explicit language choice from a previous search.
// If the user arrived from editing a search that had a language selected, that language is kept.
ao3e.features.defaultLanguage = {
  init(settings) {
    const select = document.querySelector('select[name="work_search[language_id]"]');
    if (!select) return;

    // Harvest AO3's real language id↔name options so the popup can show exact
    // names. We deliberately match by NAME below (not id): the bundled list's ids
    // aren't guaranteed to match AO3's, but the names are AO3's source of truth.
    const liveOptions = [...select.options]
      .filter(o => o.value)
      .map(o => ({ id: o.value, name: o.textContent.trim() }));
    if (liveOptions.length) ao3e.storage.setLocal('languageOptions', liveOptions);

    const wanted = (settings.defaultLanguage || '').trim();
    if (!wanted) return;

    // Only override when the user hasn't explicitly chosen a language in this URL
    // (i.e. no work_search[language_id] param present → fresh search page visit)
    const params = new URLSearchParams(location.search);
    if (params.has('work_search[language_id]')) return;

    // Find AO3's own option whose name matches the saved preference.
    const match = [...select.options]
      .find(o => o.textContent.trim().toLowerCase() === wanted.toLowerCase());
    if (!match) return;

    select.value = match.value;
    // Notify AO3's own JS of the change (e.g. any change-event listeners on the select)
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
};
