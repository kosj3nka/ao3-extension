window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F12 — Preserve our custom ao3e_* filter flags through AO3's pagination links.
// AO3 builds .pagination hrefs from its own work_search[...] params only, so flags
// like ao3e_hide_single / ao3e_hide_read / ao3e_read_mode / ao3e_main_ship /
// ao3e_main_characters / ao3e_ratings would be dropped on page 2+. We copy every ao3e_*
// param from the current URL onto each pagination link so AO3's own page navigation carries them forward.
ao3e.features.pagination = {
  init(settings) {
    const flags = [...new URLSearchParams(location.search).entries()]
      .filter(([k]) => k.startsWith('ao3e_'));
    if (!flags.length) return; // no custom flags on this page → nothing to carry

    // Both the top and bottom .pagination blocks are covered. Skip non-link items
    // (current page / gaps / disabled prev-next render as <span>, not <a>).
    document.querySelectorAll('.pagination a[href]').forEach(link => {
      if (link.dataset.ao3eFlagged) return; // idempotent — don't re-append on reruns
      const url = new URL(link.href, location.origin);
      flags.forEach(([k, v]) => url.searchParams.set(k, v));
      link.href = url.toString();
      link.dataset.ao3eFlagged = '1';
    });
  }
};
