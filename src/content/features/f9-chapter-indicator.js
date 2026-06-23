window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F9 — "Chapter X of Y" indicator. Appends " — X of Y" to the chapter title on a
// single-chapter view of a multi-chapter work. Reads position/total from AO3's own
// chapter dropdown (#selected_id), which is absent on single-chapter works and on
// the entire-work view — so its presence is the natural gate. Pure DOM.
ao3e.features.chapterIndicator = {
  init(settings) {
    const select = document.querySelector('#selected_id');
    if (!select || !select.options.length) return; // no chapter dropdown → skip silently

    const idx = select.selectedIndex;
    if (idx < 0) return;
    const current = idx + 1;
    const total   = select.options.length;

    // Chapter title lives in the chapter preface as h3.title (the work's own title
    // is h2, so h3.title inside a preface is the chapter heading).
    const title = document.querySelector('.preface.group h3.title');
    if (!title || title.querySelector('.ao3e-chapter-of')) return; // idempotent

    const span = document.createElement('span');
    span.className = 'ao3e-chapter-of';
    span.textContent = ` — ${current} of ${total}`;
    span.style.cssText = 'font-weight:normal;opacity:0.7;'; // lighter than the title
    title.appendChild(span);
  }
};
