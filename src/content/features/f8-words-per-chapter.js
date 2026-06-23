window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F8 — Words per chapter. For each chapter on a multi-chapter view, count the words
// in its body and show "1,247 words" in the chapter preface, after the byline and
// before the summary. Pure DOM; no settings, no storage. Single-chapter base work
// pages have no .chapter wrapper, so this no-ops there (as intended).
ao3e.features.wordsPerChapter = {
  init(settings) {
    document.querySelectorAll('.chapter').forEach(chapter => {
      // The top preface holds the title/byline/summary (a chapter may also have a
      // bottom preface for endnotes — querySelector returns the first = top one).
      const preface = chapter.querySelector('.preface.group');
      if (!preface || preface.querySelector('.ao3e-chapter-words')) return; // idempotent

      // The chapter body is a direct child .userstuff; the summary's .userstuff is
      // nested in the preface, so :scope > avoids miscounting it.
      const body = chapter.querySelector(':scope > .userstuff')
                ?? chapter.querySelector('.userstuff[role="article"]');
      if (!body) return;

      // Count tokens, minus the hidden landmark heading ("Chapter Text").
      let words = this._count(body);
      body.querySelectorAll('.landmark').forEach(l => { words -= this._count(l); });
      if (words <= 0) return; // empty body → skip silently

      const line = document.createElement('p');
      line.className = 'ao3e-chapter-words';
      line.textContent = `${words.toLocaleString('en-US')} words`;
      // Small + muted to read as a sub-note (one inline rule; no stylesheet added).
      line.style.cssText = 'font-size:0.9em;opacity:0.7;margin:0.25em 0;';

      const before = preface.querySelector('.summary.module') ?? preface.querySelector('.notes.module');
      if (before) preface.insertBefore(line, before);
      else        preface.appendChild(line);
    });
  },

  _count(el) {
    return (el.textContent.match(/\S+/g) || []).length;
  }
};
