window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F19 — "Main characters" row below Characters (up to three).
// Works exactly like F3 (main ships), which has the logic; must load after it.
ao3e.features.mainCharacters = {
  ...ao3e.features.mainShip,

  MAX_TAGS: 3,
  TAG_KEY: 'work_search[character_names]',
  PARAM: 'ao3e_main_characters',
  ID: 'ao3e-main-characters',
  NOUN: 'main characters',
  BLURB_TAGS: '.characters a',

  // Whole words only. Names are short, so F3's plain text match would find "Eve" in "Steve".
  _matches(tag, pick) {
    const hasWords = (text, words) => new RegExp(
      `(^|[^\\p{L}\\p{N}])${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u'
    ).test(text);
    return !!tag && (hasWords(tag, pick) || hasWords(pick, tag));
  }
};
