window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F7 — Reading-time estimate. Adds a "Reading time: ~X min" row right after the
// "Words" row in AO3's own dl.stats — on the work meta block and on every results
// blurb. Reuses AO3's <dt>/<dd> markup so AO3's CSS styles it natively.
ao3e.features.readingTime = {
  initWorkPage(settings) {
    const wpm = settings.readingSpeedWpm || 238;
    // The work meta block's stats is the first dl.stats on the page.
    this._annotate(document.querySelector('dl.stats'), wpm);
  },

  initBlurbs(settings) {
    const wpm = settings.readingSpeedWpm || 238;
    document.querySelectorAll('li.work.blurb, li.bookmark.blurb').forEach(blurb => {
      this._annotate(blurb.querySelector('dl.stats'), wpm);
    });
  },

  // Insert the reading-time pair after the Words row of one dl.stats. Idempotent.
  _annotate(statsDl, wpm) {
    if (!statsDl || statsDl.querySelector('.ao3e-reading-time')) return;

    const wordsDd = statsDl.querySelector('dd.words');
    if (!wordsDd) return;

    const words = parseInt(wordsDd.textContent.replace(/[^\d]/g, ''), 10);
    if (!words) return; // missing or 0 → skip silently

    const minutes = Math.max(1, Math.round(words / wpm));

    const dt = document.createElement('dt');
    dt.className = 'ao3e-reading-time';
    dt.textContent = 'Reading time:';
    const dd = document.createElement('dd');
    dd.className = 'ao3e-reading-time';
    dd.textContent = this._format(minutes);

    // afterend twice → ends up as [wordsDd, dt, dd]
    wordsDd.insertAdjacentElement('afterend', dd);
    wordsDd.insertAdjacentElement('afterend', dt);
  },

  _format(min) {
    if (min < 60) return `~${min} min`;
    const h = Math.floor(min / 60);
    const m = min % 60;
    return m ? `~${h}h ${m}m` : `~${h}h`;
  }
};
