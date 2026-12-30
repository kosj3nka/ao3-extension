(async () => {
  const VERSION = '0.1.0';
  const path = location.pathname;

  let pageType = 'other';
  if (path === '/works/search') {
    pageType = 'search';
  } else if (/^\/works\/\d+/.test(path)) {
    pageType = 'work';
  } else if (/^\/users\/[^/]+\/readings/.test(path)) {
    pageType = 'history';
  } else if (
    /^\/tags\/[^/]+\/works/.test(path) ||
    /^\/users\/[^/]+\/works/.test(path) ||
    /^\/users\/[^/]+\/bookmarks/.test(path) ||
    /^\/collections\/[^/]+\/works/.test(path) ||
    document.querySelector('li.work.blurb')
  ) {
    pageType = 'listing';
  }

  console.info(`[AO3 Enhancer] v${VERSION} loaded — detected: ${pageType}`);

  // Cache username from #greeting so F6 / F14 / F15 can use it without re-reading the DOM
  const greetingLink = document.querySelector('#greeting ul.user a[href*="/users/"]');
  if (greetingLink) {
    const match = greetingLink.href.match(/\/users\/([^/]+)/);
    if (match) {
      const username = decodeURIComponent(match[1]);
      ao3e.storage.setLocal('username', username);
      // Kick the background reading-history sync (F6) only on search/listing pages
      // (where the hide-read cache is used). NOT on the /readings page — there F15
      // does a richer crawl and tops up readWorkIds itself, so running both would
      // fetch /readings twice. Fire-and-forget — the worker self-throttles.
      if (pageType === 'listing' || pageType === 'search') {
        chrome.runtime.sendMessage({ type: 'SYNC_HISTORY', username }).catch(() => {});
      }
    }
  }

  const settings = await ao3e.storage.getSettings();

  if (pageType === 'search') {
    ao3e.features.multiRating?.init(settings);
    ao3e.features.orTags?.init(settings);
    ao3e.features.mainShip?.init(settings);
    ao3e.features.mainCharacters?.init(settings);
    ao3e.features.defaultLanguage?.init(settings);
    ao3e.features.hideSingle?.init(settings);
    ao3e.features.hideRead?.init(settings);
    ao3e.features.saveSearch?.initSearchPage(settings);
  }

  if (pageType === 'listing' || pageType === 'search') {
    ao3e.features.multiRating?._filterResults();
    ao3e.features.hideRead?._filterResults(settings);
    ao3e.features.blockLists?.init(settings);
    ao3e.features.pagination?.init(settings);
    ao3e.features.readingTime?.initBlurbs(settings);
    ao3e.features.saveSearch?.initResultsPage(settings);
    ao3e.features.newCount?.initResultsPage(settings);
  }

  if (pageType === 'work') {
    ao3e.features.readingTime?.initWorkPage(settings);
    ao3e.features.wordsPerChapter?.init(settings);
    ao3e.features.chapterIndicator?.init(settings);
    ao3e.features.wordReplacer?.init(settings);
  }

  if (pageType === 'history') {
    ao3e.features.historyCache?.init(settings);
    ao3e.features.historyFilter?.init(settings);
  }

  ao3e.features.newCount?.initHeaderBadge(settings);
})();
