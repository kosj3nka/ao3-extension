window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F11 — Excluded tags. On every listing page, silently remove blurbs whose
// freeforms / characters / relationships / fandoms / authors exactly match (case-insensitive)
// one of the user's block lists. Block lists live in settings and are read fresh on
// each page load, so this works through pagination automatically (no F12 needed).
ao3e.features.blockLists = {
  init(settings) {
    const blocked = settings.blocked || {};
    const tags          = this._toSet(blocked.tags);
    const characters    = this._toSet(blocked.characters);
    const relationships = this._toSet(blocked.relationships);
    const fandoms       = this._toSet(blocked.fandoms);
    const authors       = this._toSet(blocked.authors);

    if (!tags.size && !characters.size && !relationships.size && !fandoms.size && !authors.size) return;

    // The TAGS list can be scoped to search results only; the others always
    // apply. AO3 search results render at /works (the form is /works/search).
    const scope = settings.blockedTagsScope || 'all';
    const isSearchResults = location.pathname === '/works' || location.pathname === '/works/search';
    const applyTags = tags.size > 0 && (scope !== 'searchOnly' || isSearchResults);

    document.querySelectorAll('li.work.blurb, li.bookmark.blurb').forEach(blurb => {
      const hit =
        // "Tags" covers freeforms AND archive warnings — users think of warnings
        // (e.g. "Major Character Death") as blockable tags too.
        (applyTags          && this._tagHit(blurb, 'li.freeforms a.tag, li.warnings a.tag', tags)) ||
        (characters.size    && this._tagHit(blurb, 'li.characters a.tag',    characters))    ||
        (relationships.size && this._tagHit(blurb, 'li.relationships a.tag', relationships)) ||
        (fandoms.size       && this._tagHit(blurb, '.fandoms a.tag', fandoms)) ||
        (authors.size       && this._authorHit(blurb, authors));
      if (hit) blurb.remove();
    });
  },

  // Build a lowercased Set, dropping blank/whitespace-only entries.
  _toSet(list) {
    return new Set((list || []).map(s => String(s).trim().toLowerCase()).filter(Boolean));
  },

  // True if any tag anchor matching `selector` inside the blurb is in `set`.
  _tagHit(blurb, selector, set) {
    return [...blurb.querySelectorAll(selector)]
      .some(a => set.has(a.textContent.trim().toLowerCase()));
  },

  // Authors live in the blurb header as <a rel="author">. Anonymous works have none.
  _authorHit(blurb, set) {
    return [...blurb.querySelectorAll('a[rel="author"]')]
      .some(a => set.has(a.textContent.trim().toLowerCase()));
  }
};
