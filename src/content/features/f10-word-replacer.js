window.ao3e = window.ao3e || {};
ao3e.features = ao3e.features || {};

// F10 — Word replacer. Silently applies the user's find→replace pairs inside chapter
// body text only, case-insensitively, on work/chapter pages. Managed in the popup's
// Word Replacer tab. Never touches AO3 UI, tags, comments, summary, or author notes.
ao3e.features.wordReplacer = {
  init(settings) {
    const pairs = (settings.wordReplacer || []).filter(p => p && p.find);
    if (!pairs.length) return;

    // Chapter bodies are .userstuff inside #chapters; exclude the .userstuff that
    // live in summary/notes/preface modules so we only rewrite the actual fic text.
    const bodies = [...document.querySelectorAll('#chapters .userstuff')]
      .filter(el => !el.closest('.preface, .summary, .notes'));
    if (!bodies.length) return;

    // One combined regex → a single pass per text node. Each source position is
    // replaced once (replaced output is never re-scanned), and earlier pairs win at
    // a given spot because alternation is tried left-to-right.
    const alternation = pairs.map(p => this._escape(p.find)).join('|');
    const re = new RegExp(`(${alternation})`, 'gi');
    const replaceFor = matched => {
      const lower = matched.toLowerCase();
      const pair = pairs.find(p => p.find.toLowerCase() === lower);
      return pair ? pair.replace : matched; // inserted verbatim — no case mirroring
    };

    bodies.forEach(body => {
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      const nodes = [];
      for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);

      nodes.forEach(node => {
        const out = node.nodeValue.replace(re, replaceFor);
        if (out !== node.nodeValue) node.nodeValue = out; // text only → no HTML injection
      });
    });
  },

  _escape(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
};
