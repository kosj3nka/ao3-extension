# AO3 Enhancer — Requirements

> A Chrome extension that enhances Archive of Our Own (AO3), looking native by reusing AO3's own HTML and CSS.

## How to read / build from this doc

- Every feature below uses the same template: **Goal · Page · Anchor · Behavior · Data · Edge cases · Done when.**
- **Build ONE feature at a time and verify it in the browser** (its "Done when") before starting the next. Never build several at once — a single bug then hides everything.
- **Capture AO3's real HTML before writing behavior** (see §2). Don't guess element ids.

---

## 1. Goal & principles

- **Look native:** clone AO3's own markup (`fieldset`, `dl`/`dt`/`dd`, form fields) so AO3's CSS styles our additions. Write as little new CSS as possible.
- **Reuse AO3's behavior:** use AO3's tag autocomplete endpoints, its search form, its URL params. Never rebuild what AO3 already does.
- **In-page over popup:** anything tied to a page renders into the page. The popup is only for long-term settings and saved-data overview.
- **No login / no server:** the extension rides the user's existing AO3 session (cookies). No accounts, no backend. All data stays in the browser.
- **Storage model (decided up front):**
  - `chrome.storage.sync` → settings that follow the user (block lists, default language, reading speed, word-replacer, saved searches, persistent filter prefs).
  - `chrome.storage.local` → cached/derived data (reading-history index, saved-search baselines, harvested language list).
- **Placement rule (important):**
  - A control that **adjusts an existing native field** sits **next to that field**.
  - **New, standalone functionality** goes in its **own fieldset at the end of the page**.
- **Build rule:** implement + verify one feature in the browser before the next.

---

## 2. AO3 facts (verify against the live site before building)

> AO3 is the open-source *otwarchive* project; structure is stable but confirm before relying on it.

### Advanced work search form — `/works/search`
- Form: `form_for @search, as: :work_search` → fields are `work_search[...]`; the form id is Rails-generated, so **find the form via a field**: `document.querySelector('[name="work_search[query]"]').closest('form')`.
- Fieldsets in order: **Work Info**, **Work Tags**, **Work Stats**, **Search** (sort options + submit).
- Key fields: `query` (Any Field), `title`, `creators`, `revised_at` (Date), `complete` (radios), `crossover` (radios), `single_chapter` (checkbox), `word_count`, `language_id` (`<select>`), `fandom_names`, `rating_ids` (`<select>`, include_blank), warnings/categories (checkbox arrays), `character_names`, `relationship_names`, `freeform_names` (Additional Tags), stats (`hits`/`kudos_count`/`comments_count`/`bookmarks_count`), `sort_column`, `sort_direction`.
- Autocomplete endpoints: `/autocomplete/fandom|character|relationship|freeform|tag`.

### (To fill as we reach features that need them)
- Results blurb structure (search results, tag/user works lists).
- Work / chapter reading page structure.
- Reading-history page structure.

---

## 3. Features

> We fill these in one at a time, each with explicit placement.

### F1 — Multiple ratings
- **Goal:** include several ratings in one search instead of being forced to pick one.
- **Page:** `/works/search`
- **Anchor:** REPLACE the native Rating control in place — the `<select name="work_search[rating_ids]">` inside the "Work Tags" fieldset — with a checkbox list inside the same `<dd>`.
- **Behavior:** render one checkbox per rating, reading the labels + ids from the existing `<select>`'s `<option>` elements (never hardcode AO3 ids). Hide the original `<select>`. Submitting with multiple ticked returns works of any ticked rating.
- **Data:** submits `work_search[rating_ids][]` (array). Reads option ids from the page. Stores nothing.
- **Edge cases:** **none checked = no rating filter (all ratings shown).** One checked = same as native single pick.
- **Done when:** the Rating dropdown is replaced by checkboxes; ticking *General* + *Teen* and searching returns works of both ratings.
- **⚠ Verify on AO3:** confirm the backend accepts multiple `rating_ids[]` (AO3's filter sidebar uses this). If a view rejects it, fall back to the single `<select>`.

### F2 — OR/AND for additional tags
- **Goal:** find works matching ANY chosen tag (AO3 natively only ANDs the Additional Tags field).
- **Page:** `/works/search`
- **Anchor:** a `Match: ( ) all  ( ) any` radio pair, placed **to the right, directly below** AO3's native "Additional Tags" input (`work_search[freeform_names]`), inside the same `<dd>`.
- **Behavior:** pure URL rewrite at submit time.
  - *all* (default) → change nothing; AO3 ANDs natively.
  - *any* → take the value of `work_search[freeform_names]`, clear that field, and append `(tagA OR tagB)` to `work_search[query]`.
- **Data:** stores nothing. **Does not stick across visits** — always defaults to "all" on every page load.
- **Edge cases:** field empty → no-op. Single tag → same as AND, no rewrite.
- **Done when:** the radio appears below+right of the Additional Tags input; choosing "any" with two tags returns works that have *either* tag.
- **⚠ Verify on AO3:** the `query` field accepts boolean `OR` (Elasticsearch-backed full-text search, so yes).

### F3 — Main relationship
- **Goal:** when searching by a relationship, return only works where that ship is the *main* pairing, not a background one.
- **Page:** `/works/search`
- **Anchor:** a checkbox labeled `Main relationship`, placed **to the right, directly below** AO3's native "Relationships" input (`work_search[relationship_names]`), inside the same `<dd>`.
- **Behavior:** AO3 has no "main pairing" param, so this is applied client-side on the results page.
  - On submit: append a custom flag to the URL (e.g. `ao3e_main_ship=1`) so the choice survives the GET.
  - On the results page: if the flag is set and at least one relationship was searched, keep only blurbs whose **first-listed** relationship matches one of the searched ones. Remove the others silently — no banner, no count.
- **Data:** stores nothing. **Does not stick across visits** — always defaults to unchecked on every page load.
- **Edge cases:** box ticked but no relationship in the search → no-op. Tag-page browsing (`/tags/<ship>/works`) is *not* covered here; if we want it there too, it's a separate feature.
- **Done when:** searching for a ship with the box ticked returns only works where that ship is listed first; background-pairing works are no longer in the list.
- **⚠ Heuristic:** "first-listed relationship = main" is an assumption (AO3 has no main-pairing flag). Authors usually order tags this way, but it's not guaranteed.

### F4 — Default search language
- **Goal:** have a preferred language pre-selected on the search form, without picking it manually each time.
- **Page:** `/works/search` (auto-select behavior). The setting itself lives in the **popup**.
- **Anchor:** AO3's native Language dropdown (`<select name="work_search[language_id]">` in the "Work Info" fieldset). No new UI on the search page — we just set its value.
- **Behavior:**
  - The popup has a "Default language" dropdown built from a **bundled static list** of AO3 languages (shipped with the extension as `data/languages.json`, fetched once during development from AO3's source — the user does NOT need to visit the search form first).
  - On every load of `/works/search`: if the user has a default set AND the native dropdown is empty (value === ""), set it to that id. If the dropdown already has a value (e.g. arriving via "Search Again"), leave it alone.
  - The user can always manually change the dropdown to override on any given search; we never fight their choice during the visit.
- **Data:** reads `settings.defaultLanguageId` from `chrome.storage.sync`. The language list is **bundled in the extension code**, not stored.
- **Edge cases:** language list grows on AO3 over time — out of date list = the new language is missing from the popup dropdown. Refresh the bundled list when shipping new versions.
- **Done when:** setting a default in the popup and opening `/works/search` auto-fills that language with no clicks; navigating with `?work_search[language_id]=...` already in the URL is respected (not overwritten).

### F5 — Hide single-chapter works
- **Goal:** in search results, skip oneshots and only see multi-chapter works.
- **Page:** `/works/search` (control lives here), applied on the results page.
- **Anchor:** a new fieldset titled **"Extra Filters"** appended at the very end of the search form, **after** AO3's native "Search" fieldset (sort + submit). Inside it, a single checkbox: `Hide single-chapter works`.
- **Behavior:** pure URL flag — no AO3 param available to exclude oneshots (AO3's `single_chapter` checkbox does the opposite: *only* show oneshots).
  1. On submit: if ticked, append `ao3e_hide_single=1` to the URL.
  2. On the results page: if the flag is set, remove every blurb whose chapter count reads exactly `1/1`. Silent removal — no banner, no count.
- **Data:** stores nothing. **Does not stick across visits** — defaults to unticked every page load (consistent with F2/F3).
- **Edge cases:** in-progress works showing `1/?` are **kept** (they aren't oneshots, just not finished yet). Blurb missing the chapter cell → leave alone.
- **Done when:** ticking the box and searching returns a list with no `1/1` works visible.

### F6 — Hide already-read works
- **Goal:** in search results, skip works I've already read so I can focus on new material.
- **Page:** `/works/search` (control lives here), applied on the results page.
- **Anchor:** SECOND control inside the "Extra Filters" fieldset (below F5). Layout inside the `<dd>`:
  ```
  [ ] Hide works I've already read
      Read means: visited [ ever ▾ ]
  ```
  The mode dropdown is disabled until the checkbox is ticked. Options: `ever` / `within the last year`.
- **Behavior:**
  1. On submit: if ticked, append `ao3e_hide_read=1` and `ao3e_read_mode=<ever|notLastYear>` to the URL.
  2. On the results page: load the "read works" set (see Data sources below). For each blurb:
     - `ever` → remove if its workId appears in the set.
     - `notLastYear` → remove if it appears AND its recorded last-read timestamp is within the last 365 days.
     Silent removal — no banner, no count.
- **Data sources for "read":**
  - **Primary (always on): AO3 reading history.** F6 maintains its own tiny cache `chrome.storage.local.readWorkIds`, shape `{ [workId]: <lastVisitedTimestamp> }` — just enough for the check (workId for "ever" mode, timestamp for "not last year" mode). No metadata, no shared index. Build rules:
    - **First time F6 is enabled:** background-fetches all pages of `/users/<username>/readings` (with a small delay between requests, up to a 100-page cap), walks each blurb to extract the workId and last-visited date, writes the map. Username is read from `#greeting` on any AO3 page the user has open.
    - **When the user visits their AO3 History page (F16):** opportunistically merges that page's workIds + dates into the cache. So normal browsing keeps the cache fresh "for free."
    - **Manual refresh:** a small "Refresh now" link next to the F6 setting in the popup, in case the user wants to force it.
    - No automatic timer / periodic check.
  - **Optional add-on: Browser history.** A separate toggle in the popup, **off by default**, labeled `Also check browser history`. When the user ticks it, the extension calls `chrome.permissions.request({ permissions: ['history'] })` — the permission is **optional in the manifest**, so it's NOT requested at install time and there's no scary install warning. Disclosure text shown right under the checkbox: *"This extension filters read works with AO3 history and browser history (if you opened the link to a work)."* When enabled, `chrome.history.search` is queried for any `archiveofourown.org/works/<id>` URL; matches are merged into the "read" set on the fly (not cached).
- **Data:**
  - Reads `historyIndex` from `chrome.storage.local`.
  - Reads `settings.useBrowserHistory` (boolean) from `chrome.storage.sync`.
  - On submit: nothing per-search stored. The F6 checkbox does not stick across visits (defaults to off, consistent with F2/F3/F5).
- **Edge cases:**
  - User not logged into AO3, or has AO3 History disabled in their preferences → background fetch returns no rows; the AO3 source contributes nothing. If browser-history add-on is also off, filter is a no-op.
  - Browser-history toggle ticked but user declines the permission prompt → uncheck the box silently, no error.
  - User logs out / clears AO3 history → next background refresh will reflect that.
- **Done when:** with at least one work in the AO3 history index (or browser history if the add-on is on), ticking the F6 box and searching returns a list where no previously-read work appears.
- **⚠ Design choice:** F6 keeps its own minimal cache rather than sharing a heavy history index with other features. F17 (currently reading) reads directly from the AO3 History page, and F18 (wrap-up) does its own on-demand fetch — neither shares storage with F6.

### F7 — Reading time estimate
- **Goal:** see roughly how long a fic will take to read, before committing.
- **Page:** any work page (`/works/<id>`, `/works/<id>/chapters/<cid>`, including the "Entire Work" view) *and* any results page that lists work blurbs.
- **Anchor:**
  - **On a work page:** append a `<dt>Reading time</dt><dd>~42 min</dd>` pair to AO3's existing `dl.stats` in the work meta box, **right after the "Words" row**.
  - **On every results-page blurb:** append the same `<dt>/<dd>` pair to that blurb's own `dl.stats`, right after its "Words" row.
- **Behavior:** compute `minutes = round(words / wpm)`, where `words` is parsed from AO3's existing "Words" stat on that blurb/page and `wpm` is the user's reading speed from popup settings (default 250). Format:
  - `< 60 min` → `~42 min`
  - `≥ 60 min` → `~2h 15m` (drop the minutes when zero — `~2h`)
- **Data:** reads `settings.readingSpeedWpm` from `chrome.storage.sync`. Reads word counts from the page DOM. Stores nothing.
- **Edge cases:** word count missing or 0 → skip silently. Idempotent — guard with a class to avoid double-inserting on dynamic re-render.
- **Done when:** opening a work shows `Reading time ~X min` under `Words` in the meta block, and every blurb on a results page shows the same row in its stats.

### F8 — Words per chapter
- **Goal:** see each individual chapter's length, not just the work's total.
- **Page:** a single work in its multi-chapter form — `/works/<id>/chapters/<cid>` (single-chapter view) and `/works/<id>?view_full_work=true` (entire-work view). Not on results blurbs.
- **Anchor:** inside each chapter's preface block (`.chapter > .preface.group`), as its own line **after the byline/username area and before the chapter summary**. Concretely: insert immediately before `.summary.module` inside the preface; if there's no summary, insert before `.notes.module`; if neither exists, append to the end of the preface.
- **Behavior:** for each `.chapter` on the page, count words in its `.userstuff` body (whitespace-separated tokens with at least one non-space character). Render the count as a small, muted line: `1,247 words` (comma-separated thousands). No prefix label needed.
- **Data:** pure DOM read + DOM write. Reads no settings. Stores nothing.
- **Edge cases:**
  - Chapter body missing or empty → skip silently (don't show "0 words").
  - Idempotent — guard with a class so re-runs don't insert twice.
- **Done when:** on the full-work view, every chapter preface shows its word count between the byline area and the summary; on a single-chapter page, the visible chapter shows its length in the same position.
- **Not in scope:** word counts in the chapter `<select>` dropdown (deliberately skipped).

### F9 — "Chapter X of Y" indicator
- **Goal:** see at a glance where you are in the work — current chapter number and total.
- **Page:** any chapter page of a multi-chapter work — `/works/<id>/chapters/<cid>`. Not on single-chapter works, and not on the entire-work view.
- **Anchor:** appended to AO3's existing chapter heading in the chapter preface (`.chapter > .preface.group > h3.title`). Result reads like *"Chapter 3: Where it Begins — 3 of 12"*. If the chapter has no name, the heading is just *"Chapter 3"* and we still append *" — 3 of 12"*.
- **Behavior:** read the current position and total from AO3's existing chapter dropdown (`<select id="selected_id">`) — `selectedIndex + 1` for the current, `options.length` for the total. Append a single small span to the chapter title.
- **Data:** pure DOM read + DOM write. No settings, no storage.
- **Edge cases:**
  - Chapter dropdown not present → skip silently.
  - Idempotent — guard with a class so reruns don't append twice.
- **Done when:** on any chapter of a multi-chapter work, the chapter title ends with " — X of Y" showing the right numbers.
- **Not in scope:** floating switchers, keyboard shortcuts, extra navigation UI — none of that, just the indicator.

### F10 — Word replacer
- **Goal:** replace placeholder text inside fics with your own words — e.g. `Y/N` → `Alex` — so reader-insert fics feel like they're about you. Generally usable for any find→replace.
- **Page:** any work or chapter page — `/works/<id>`, `/works/<id>/chapters/<cid>`, including entire-work view.
- **Anchor:** **no new UI on the page** — replacement is silent on load. The user manages the pairs in the **popup** (see UI rules below).
- **Behavior on the work page:**
  - Read the user's pairs from `settings.wordReplacer` (array of `{ find, replace }`).
  - **Scope:** apply only inside chapter body text — every `.userstuff` element. Never touch AO3's UI, tags, comments, summary, or author notes.
  - For each pair, walk the text nodes in `.userstuff` and replace **case-insensitively**. The replacement value is inserted exactly as the user typed it (no case mirroring) — so `Y/N => Alex` turns *"Y/N"*, *"y/n"*, *"Y/n"* all into *"Alex"*.
  - Apply pairs **in order** (pair 1 across all nodes, then pair 2, …) — single pass, no re-processing of already-replaced text.
  - Escape regex metacharacters in the `find` string before matching.
- **Popup UI for managing pairs:**
  - Two side-by-side inputs labeled `Find` and `Replace`, plus an **Add** button.
  - Add is disabled until **both** fields are non-empty (whitespace-only doesn't count) — this is the input reinforcement.
  - Below the inputs, a list of saved pairs, each shown as `"<find>" → "<replace>"` with a small × to remove.
  - Saving writes the updated list to `chrome.storage.sync.settings.wordReplacer`.
- **Data:** reads `settings.wordReplacer` from `chrome.storage.sync`. Stores nothing per page load.
- **Edge cases:**
  - Empty list → no-op.
  - User saves a pair while a fic is already open → takes effect on next page load (no live re-rewrite).
  - Idempotent across reloads (DOM is fresh each time).
- **Done when:** adding `Y/N → Alex` in the popup and opening a fic that contains *Y/N*, *y/n*, or *Y/n* shows *Alex* in those spots; the page's tags, summary, and author notes are untouched.

### F11 — Always-block lists
- **Goal:** never see works that contain things I don't want to read — without re-ticking filters per search.
- **Page:** any AO3 page listing work blurbs — `/works/search` results, `/tags/<tag>/works`, `/users/<user>/works`, `/users/<user>/bookmarks`, `/collections/<x>/works`, the dashboard feed. Anywhere `<li class="work blurb">` appears.
- **Anchor:** no new UI on listing pages — hide happens silently. Management lives in the **popup**, with four sections in this order: `Blocked tags`, `Blocked characters`, `Blocked relationships`, `Blocked authors`.
- **Popup UI (per section):**
  - One text input + an `Add` button. `Add` is disabled until the input has non-whitespace content.
  - **Native AO3 autocomplete while typing** — each input calls AO3's own endpoint as the user types and shows suggestions in a dropdown:
    - Blocked tags → `GET https://archiveofourown.org/autocomplete/freeform?term=<input>`
    - Blocked characters → `/autocomplete/character?term=<input>`
    - Blocked relationships → `/autocomplete/relationship?term=<input>`
    - Blocked authors → **no autocomplete** (AO3 has no public user-autocomplete endpoint); plain text input.
  - Saved entries appear below as a chip/list with × to remove.
- **Blocked-tags scope toggle (TAGS only):** directly above the Blocked tags list, a small radio: `Apply on (•) all AO3 pages   ( ) only in search results`. Default: all AO3 pages. Other three categories (characters/relationships/authors) always apply everywhere.
- **Hiding behavior:** on every listing page, for each `<li class="work blurb">`:
  1. Parse the blurb's freeforms (`.tags .freeforms`), characters (`.tags .characters`), relationships (`.tags .relationships`), and authors (`a[rel="author"]`).
  2. **Exact match, case-insensitive** against each list. If any item matches, **remove the `<li>` from the DOM**. Silent removal — no banner, no count (consistent with F3/F5/F6).
  3. The tags-scope toggle gates ONLY the tags list: on a non-search listing page, skip the tags check if the toggle is set to "only in search results"; still apply characters/relationships/authors.
- **Data:**
  - `chrome.storage.sync.settings.blocked = { tags: [], characters: [], relationships: [], authors: [] }`
  - `chrome.storage.sync.settings.blockedTagsScope = 'all' | 'searchOnly'`
- **Edge cases:** whitespace-only entries ignored. Punctuation in tag names matters (only case differs).
- **Done when:** adding *Major Character Death* to Blocked tags makes works with that tag disappear from every listing page silently; setting the scope to "only in search results" keeps them visible while browsing `/tags/...` or `/users/.../bookmarks`.

### F12 — Preserve filter flags through pagination (cross-cutting mechanism)
- **Why this exists:** F3/F5/F6 carry their state through custom URL params (`ao3e_main_ship`, `ao3e_hide_single`, `ao3e_hide_read`, `ao3e_read_mode`). AO3 builds its own pagination links (`.pagination a`) using only AO3's `work_search[...]` params — our custom flags would be dropped on page 2+.
- **Goal:** the per-search filters keep working as you click through pages.
- **Page:** any results page that has a `.pagination` block AND any `ao3e_*` flag in `location.search`.
- **Behavior (once, on page load):** read the current URL's `ao3e_*` params. For each link inside `.pagination`, append those same params to the link's `href`. AO3's internal page navigation then carries our flags forward.
- **Data:** none.
- **Edge cases:** no pagination block, or no `ao3e_*` params present → no-op. Idempotent — guard so reruns don't double-append.
- **Done when:** running a search with `Hide single-chapter` ticked and clicking through to page 2 still hides the `1/1` works on page 2.

> **Note:** F11 works through pagination *automatically* (block lists live in storage and are read fresh on every page load) — F12 is only needed for the per-search URL-flag filters.

### F13 — Save this search
- **Goal:** bookmark a specific search (with all its filters) so you can revisit it later and see what's new in that pocket of AO3.
- **Pages — TWO places the Save button appears:**
  1. **On any results page that comes from a real query** — `/works/search?...` and `/tags/<tag>/works`. Placed in AO3's existing controls row at the top of the results (next to "Edit search" / "Sort and Filter"). The URL to save is `location.href`.
  2. **On the search form itself (`/works/search`, no results yet)** — while you're filling out filters. Placed in AO3's "Search" fieldset at the bottom, next to the native Submit button. The URL to save is **built from the form's current state** (serialize all `work_search[...]` inputs + our `ao3e_*` flags into a query string), without submitting.
- **Behavior:**
  1. User clicks `Save search`.
  2. Inline prompt appears (small UI in-place, NOT a `window.prompt()`): one text input `Name this search`, plus Save / Cancel buttons. Default name = the visible search heading or a short summary of the active filters.
  3. On Save: write an entry to `chrome.storage.sync.settings.savedSearches`:
     ```
     {
       id, name,
       url,                // normalized: strip ?page=N
       createdAt,
       knownWorkIds: [],   // empty when saved from form; from blurbs when saved on results
       lastChecked,
       newCount: 0
     }
     ```
  4. Button changes to `✓ Saved — manage` linking to the popup.
- **Popup display (per saved search):**
  - The saved-search **name is a click-to-expand toggle**. Collapsed by default. Each row also shows the new-count badge (F14) and a × to delete.
  - Expanded, it reveals **the saved filters grouped by category**, with empty categories omitted. Categories and what feeds them:
    - *Fandoms* ← `work_search[fandom_names]`
    - *Characters* ← `work_search[character_names]`
    - *Relationships* ← `work_search[relationship_names]`
    - *Additional tags* ← `work_search[freeform_names]`
    - *Ratings* ← `work_search[rating_ids][]` (map IDs to names: 9=Not Rated, 10=General, 11=Teen, 12=Mature, 13=Explicit)
    - *Warnings* ← `work_search[archive_warning_ids][]` (IDs mapped to names — bundled with the extension)
    - *Categories* ← `work_search[category_ids][]` (IDs mapped to names — bundled)
    - *Language* ← `work_search[language_id]` (map id → name using the bundled F4 list)
    - *Other* ← `complete`, `crossover`, `single_chapter`, `word_count`, `hits`, `kudos_count`, `comments_count`, `bookmarks_count`, `query`, `title`, `creators`, `revised_at` — shown as `field: value` lines
    - *Sort* ← `sort_column` + `sort_direction`
    - *Extra filters* ← our `ao3e_*` flags (Main relationship, Hide single-chapter, Hide read [mode])
  - Below the categories, the saved-search name itself is also a link to re-run the search.
- **Data:** writes/reads `chrome.storage.sync.settings.savedSearches` (array). If approaching the ~8 KB per-item sync limit, fall back to `chrome.storage.local`.
- **Edge cases:**
  - Saving an already-saved URL (after normalization) → button switches to `Already saved as '<name>'`, disabled.
  - Saving from the form with NO filters set → still allowed; the saved search just means "all works."
  - Saving from a tag page `/tags/<ship>/works` → save it as-is; URL has no `work_search[...]` params, so the expanded view shows the tag context as the "fandom/relationship" alone.
- **Done when:** clicking Save on the search form OR on a results page persists the search; the popup shows it as an expandable row that, when expanded, lists every filter that was set, grouped by category.

### F14 — "New since last visit" for saved searches
- **Goal:** see at a glance how many works have been **posted or updated since the last time I ran each saved search**.
- **"New" definition:** for each saved search, a work is *new* if its posted-or-updated date is later than that search's `lastRunAt` timestamp.

- **Three places this appears:**

  **A) On every AO3 page — `+N` button to the LEFT of `#greeting`**
  - **Anchor:** insert a clickable `+N` element as the previous sibling of `#greeting` (the user-menu area in AO3's header on every page when logged in).
  - `N` = total new count summed across ALL saved searches.
  - When `N = 0` (or there are no saved searches): render nothing.
  - Click → opens the extension popup. Mechanism: content script sends a message to the service worker, which calls `chrome.action.openPopup()` (Chrome 127+). If that API isn't available, fallback is to flash the toolbar badge to draw attention.
  - Style: subtle, low visual weight — small pill, muted accent color, button-like.
  - Logged-out fallback: if `#greeting` doesn't exist, skip rendering on that page (saved-search updates still work in the popup).

  **B) Popup — per saved-search row**
  - To the right of each saved-search name (the F13 expand toggle): `+N` when N > 0, **nothing rendered when N = 0**.
  - Same subtle styling.

  **C) On the saved-search results page — tiny dot on each new blurb**
  - Blurbs whose date is > `lastRunAt` get a **single small dot** placed **next to the blurb's date stamp in the upper-right corner** of the blurb (AO3 renders the date in `.header .datetime` at the top-right of each `<li class="work blurb">`). The dot is a small filled circle in an accent color, ~5–6px, no text.
  - After rendering markers, set this search's `lastRunAt = Date.now()` and `newCount = 0` in storage. The header badge (A) recomputes accordingly.

- **How the count is computed:**
  - For each saved search, fetch the first page of its URL with sort forced to `revised_at desc` ("Date Updated" descending) from `archiveofourown.org`. Same-origin fetch — host permission already covers it.
  - Walk the blurbs from top (newest first); count those whose date > `lastRunAt`; stop on the first one ≤ `lastRunAt`. Cheap and exact.
  - If the entire first page is newer than `lastRunAt`, display `+20+` (with the "+" suffix) to indicate there may be more.
  - **When the check runs: each time a fresh AO3 page loads.** No throttle interval — the user explicitly wanted "check when they open a new AO3 window." To prevent duplicate work across tabs/concurrent loads, an in-memory in-flight flag per saved-search id skips a re-fetch while one is already running. A check that just completed within the last few seconds is also skipped (race-condition guard, not user-facing throttle).
  - First-time computation (no prior run): `lastRunAt = createdAt`, so the count reflects works added since the search was saved.

- **Data — how `lastRunAt` is stored and updated:**
  - Lives on the saved-search entry itself in `chrome.storage.sync.settings.savedSearches[i]`. The full extended entry is now:
    ```
    {
      id, name, url, createdAt, knownWorkIds,    // from F13
      lastRunAt:     <timestamp>,                // updated when user views the search
      lastCheckedAt: <timestamp>,                // updated when newCount was refreshed
      newCount:      <integer>                   // last computed count
    }
    ```
  - **`lastRunAt` is updated on the content-script side**, AFTER the dot markers (C) have been drawn for the current page load. Detection: on every AO3 page load, normalize `location.href` (strip `page=N`, sort query keys) and compare against each saved search's normalized `url`. If they match, this is a "visit" — draw the dots first, then write the new `lastRunAt`. The very next visit's "new" count is computed against this fresh timestamp.
  - **`lastCheckedAt` and `newCount` are updated on the background-fetch side** — when the check runs (per page load), it writes both back to storage.
  - The combined header total (A) is derived live: `sum(newCount across savedSearches)`.

- **Edge cases:**
  - Background fetch fails → keep previous `newCount`, retry on next AO3 page load.
  - Saved search has zero current results → `newCount = 0`.
  - User opens a saved search URL in a new tab but never reloads → `lastRunAt` only updates on a fresh load (acceptable: matches "ran the search").
  - User is logged out → `#greeting` may be absent; (A) is hidden but (B) and (C) still work, and counts still refresh on page load.
  - Saved search built from the form with no run yet → `lastRunAt = createdAt`.

- **Done when:**
  - Saving a search, then later opening any AO3 page (after new matching works exist on AO3) shows `+N` to the left of `#greeting` and the same `+N` in the popup next to that search; clicking through to the saved-search results shows tiny dots next to the date stamp on each new blurb; after that visit, both badges clear.

### F15 — Shared history cache (mechanism for F16 and F18)
- **Goal:** maintain a parsed copy of the user's AO3 reading-history blurbs in local storage, so cross-page filtering (F16) and the yearly wrap-up (F18) can work without re-fetching every time.
- **Scope:** used ONLY by F16 and F18. F6 keeps its own tiny separate cache (workIds + dates only).
- **Storage:** `chrome.storage.local.historyBlurbs`, shape:
  ```
  {
    [workId]: {
      title, authors: [...], fandoms: [...],
      relationships: [...], characters: [...], freeforms: [...],
      words: <int>, chapters: "X/Y", language,
      complete: <bool>,
      lastVisited: <timestamp>,
      visits: <int>,
      revisedAt: <timestamp>          // AO3's posted-or-updated date
    }
  }
  ```
  Plus `chrome.storage.local.historyCache = { lastBuiltAt, lastPageFetched, totalPages }`.
- **Build / refresh triggers:**
  - **First use:** user opens AO3 History page (`/users/<u>/readings`) OR opens the F18 wrap-up, and no cache exists → background-fetch all history pages sequentially, ~500 ms between requests, parse blurbs, populate the cache. A small progress indicator shows in the F16 controls bar: *"Indexing your history… page 3 of 47."* User can use AO3 normally while it runs.
  - **Opportunistic refresh:** every visit to any `/readings` page merges that visible page's blurbs into the cache (free — data is right there in the DOM).
  - **Stale auto-refresh:** if `lastBuiltAt` is > 7 days old when the user next opens the History page, background-fetch just the first 1–2 pages (most-recent reads) to top up.
  - **Manual refresh button** in the F16 controls bar.
- **Pagination cap:** stop at 200 pages (~4000 works). Reads beyond that aren't included in filtering/wrap-up; user can still see them via AO3's own pagination.
- **Username:** read once from `#greeting > ul.user > li > a` on any AO3 page, cached in `chrome.storage.local.username`. If it changes (different account), wipe `historyBlurbs` and rebuild.
- **AO3 friendliness:** sequential (not parallel), ~500 ms spacing, honor `429`/`503` by backing off (skip the rest of this build, retry on the next trigger). All fetches use the user's own session — looks like normal browsing to AO3's rate limiter.
- **Edge cases:**
  - Logged out → can't fetch; F16 shows a note ("Log into AO3 to enable history search").
  - AO3 History disabled in user prefs → fetches return 0 blurbs; cache stays empty; same note.
  - User clears their AO3 history → opportunistic refresh detects empty pages; manual refresh wipes-and-rebuilds.
- **Done when:** visiting the History page the first time runs the background build; subsequent visits use the cache instantly; the manual refresh button rebuilds it.

### F16 — Filter and sort the AO3 History page
- **Goal:** make AO3's own History page browsable — find a fic you read months ago by fandom/ship/tag, or sort by word count. **Across ALL your history, not just the visible page.**
- **Page:** `/users/<username>/readings`
- **Anchor:** a controls bar inserted ABOVE AO3's history list. Layout:
  ```
  [ Search title, tag, ship, fandom… ]
  [ Fandom ▾ ] [ Ship ▾ ]
  [ Sort: Last visited ▾ ]
  [ ↻ Refresh ]   (progress text when indexing)   (X of Y matches)
  ```
- **Behavior:**
  - All filtering/sorting runs over the **F15 cache**, not just the current page.
  - **Search box:** case-insensitive substring match against title + authors + fandoms + relationships + characters + freeforms.
  - **Fandom / Ship dropdowns:** populated from the cache's distinct values (top ~50 each by frequency, to keep the lists usable). Selecting one filters to works tagged with it.
  - **Sort:** Last visited (default) / Title A–Z / Word count high→low / Word count low→high / Visits high→low.
  - **Rendering rule:**
    - All controls at defaults (no search, no filters, native sort) → **show AO3's native list as-is**, don't replace anything.
    - Any control changed → **hide AO3's native list and pagination**, and in their place render our own list using AO3's blurb markup so styling stays native. Our own pagination at the bottom (20 per page).
    - Clicking a title in our rendered list still goes to the real AO3 work URL.
- **Persistence:** controls reset on every page load.
- **Data:** reads from F15's `historyBlurbs` cache.
- **Edge cases:**
  - Cache is still building → controls work over what's loaded so far; result count + progress text update as more pages come in.
  - Cache is empty → controls disabled with the note from F15.
- **Done when:** typing in the search filters across every page of history; the result count updates live; sorting by word count re-orders correctly; the manual refresh works.

### F18 — Yearly wrap-up
- **Goal:** a "Spotify Wrapped"-style summary of your AO3 reading — total fics, words, estimated reading time, top 3 fandoms / ships / tags. Default view = **all time**, with a dropdown to scope to a specific year.
- **Where it opens:** **a dedicated extension page** (`wrapup.html`, bundled in the extension), opened in a **new browser tab**. Access points:
  - A "📊 Year in Review" button in F16's controls bar on the AO3 History page.
  - A "View wrap-up" link in the popup.
  - Both call `chrome.tabs.create({ url: chrome.runtime.getURL('wrapup.html') })`.
- **Page layout** (`wrapup.html`):
  - Header: title "Your AO3 wrap-up" + a single dropdown:
    ```
    Time range: [ All time ▾ ]
                  All time      (default)
                  2026
                  2025
                  ...
    ```
    Years listed = distinct years found in the F15 cache (descending).
  - Big-number stats (centered, three cards):
    - **Fics read** — count of cached works whose `lastVisited` falls in the selected range (or all works if "All time").
    - **Words read** — sum of `words` for those works.
    - **Estimated reading time** — `words ÷ settings.readingSpeedWpm`, shown as `X hours Y minutes` (or `X days, Y hours` if > 48h). A small ⓘ tooltip: *"AO3 records only your last visit per work; this estimate uses your reading-speed setting × total word count."*
  - **Top 3 lists** (three columns):
    - Top 3 fandoms (with read counts)
    - Top 3 relationships (with read counts)
    - Top 3 tags (freeforms, with read counts)
  - Small footer:
    - Reading speed used: `<wpm> wpm` — *change in popup*
    - "Refresh data" link (triggers F15's manual refresh, then re-renders).
- **Behavior:** read-only over F15's `historyBlurbs` cache. No additional fetches unless Refresh is clicked.
- **Data:** reads `historyBlurbs` and `settings.readingSpeedWpm`. Writes nothing.
- **Edge cases:**
  - Cache empty → empty state with a button "Open my AO3 History" that links to `/users/<username>/readings` so F15 can start building. (Username from the cache or popup.)
  - Year dropdown built only from years present in data → never offers an empty year.
  - All-time chosen but cache hits the 200-page cap → small note: *"Showing your most recent ~4000 reads. Older history isn't indexed."*
- **Style:** we own this page, so it's not constrained to AO3's CSS — but a clean, simple, AO3-adjacent look (similar colour palette, same font family) for visual consistency.
- **Done when:** clicking the button opens a new tab with the wrap-up; the dropdown defaults to "All time" and lists each year with data; numbers update when the year changes; the page shows the right top-3 lists.

> **Reading-speed slider note (popup):** the popup's reading-speed control defaults to **238 wpm** — the widely-cited adult average from Brysbaert (2019)'s meta-analysis. Directly below the slider, a small line: *"Not sure? [Test your reading speed](https://www.readingsoft.com/)"* — links to ReadingSoft's free reading-speed test in a new tab.

### F19 — Popup layout
- **Goal:** one place for every long-term setting and saved-data view — clean, tabbed, scannable.
- **Trigger:** clicking the extension's toolbar icon, or the in-page `+N` button next to `#greeting` (F14-A).
- **Dimensions:** **width ~500 px**; height up to ~600 px (then scrolls within the active tab's content).
- **Persistent header (top, fixed):** small logo + "AO3 Enhancer", and **a row of 4 tabs**:
  ```
  [ Settings ] [ Saved ] [ Word replacer ] [ AO3 Wrapped ]
  ```
  Active tab is visually highlighted. Tab state is not persisted — opening the popup always starts on `Settings`.

- **Persistent footer (bottom, fixed):**
  ```
  [☕ Buy me a coffee]                              [Read more ▾]
  ```
  - `Buy me a coffee` is a button-styled link to `https://www.buymeacoffee.com/artemisposer` (placeholder — update with the real handle), opens in a new tab.
  - `Read more ▾` toggles a collapsible message **above** the footer row:
    > *"Hi there :3 I hope you enjoy my extension, if you have any comments, complaints or suggestions reach out to me on X: [@artemisPoser](https://x.com/artemisPoser). I have more projects you can check out and support me as a high schooler trying to make ends meet."*
  - When expanded, the `▾` flips to `▴` (Read less). The expanded text uses a slightly different background (subtle accent tint) so it reads as a separate block.

- **Tab contents:**

  **TAB 1 — Settings** (default tab on open)

  Two visually-separated blocks inside one scrolling tab.

  *Preferences block*
  - **Default search language** (F4): dropdown built from the bundled `languages.json`; first option `(none — don't auto-select)` and default. Selecting a real language saves to `settings.defaultLanguageId`.
  - **Reading speed**: slider, range 100–600 wpm, **default 238**. Current value shown next to the label live as you drag. Below the slider, a small line: *"Not sure? [Test your reading speed](https://www.readingsoft.com/)"* (new tab).
  - **Also check browser history** (F6 add-on): checkbox, off by default. Directly under it, in muted text: *"This extension filters read works with AO3 history and browser history (if you opened the link to a work)."* Ticking it triggers `chrome.permissions.request({ permissions: ['history'] })` inline; if the user declines, the checkbox un-ticks itself silently.
  - **Refresh history cache** (F15): small link, with timestamp next to it, e.g. *"Last built 3 days ago — Refresh"*. While F15 is building, this shows *"Indexing… page X of Y"* instead.

  *Blocked block* (F11)
  - Above the Tags sub-block, a small radio: *"Apply blocked tags on:  (•) all AO3 pages   ( ) only in search results"*. Other categories always apply everywhere.
  - Four sub-blocks in order: **Tags**, **Characters**, **Relationships**, **Authors**.
    Each has a single text input + Add button (Add disabled while empty/whitespace-only), with **AO3 native autocomplete** while typing (F11 endpoints: `/autocomplete/freeform`, `/character`, `/relationship`). Authors block uses a plain input — no autocomplete (AO3 has no public user-autocomplete endpoint).
    Saved entries below the input are shown as chips with × to remove.

  **TAB 2 — Saved** (F13 / F14)

  - If none saved: empty-state line *"No saved searches yet. Save one from any AO3 search or results page."*
  - Otherwise: list of rows. Each row:
    ```
    [▸] Name of search          +N       ×
    ```
    - Click `▸` or the name → expands inline to show the F13 category breakdown (Fandoms, Characters, Relationships, Tags, Ratings, Warnings, Categories, Language, Other, Sort, Extra filters), each category as a small group of chips. Empty categories are omitted.
    - `+N` is the F14 badge (rendered only when N > 0).
    - The name is also a link → opens the saved URL in a new tab.
    - `×` deletes; inline confirm *"Delete? Yes / Cancel"*.

  **TAB 3 — Word replacer** (F10)

  - Two side-by-side inputs labeled `Find` and `Replace`, plus an `Add` button. Add is enabled only when both fields have non-whitespace content.
  - Saved pairs below as a list: `"<find>"  →  "<replace>"  ×`.
  - Beneath the list, a small note: *"Replacements happen inside fic text only (the `.userstuff` body), case-insensitive."*

  **TAB 4 — AO3 Wrapped** (entry point for F18)

  - The wrap-up itself lives at `wrapup.html` (a full new tab — see F18). This popup tab is a **launcher and tiny preview**.
  - Year selector dropdown: `All time` (default) + each year with data in the F15 cache.
  - Compact top-line stats for the selected range — just three numbers stacked:
    ```
    Fics read:           XX
    Words read:          X,XXX,XXX
    Estimated time:      X hours Y minutes
    ```
  - A button at the bottom of the tab: `📊 View full wrap-up` → opens `wrapup.html` in a new tab (`chrome.tabs.create(...)`), with `?year=<selected>` so the full page opens on the same range the user was previewing.
  - If F15's cache is empty: the tab shows the empty state from F18 instead.

- **Behavior across the popup:**
  - All writes to settings are debounced (~250 ms) so rapid typing doesn't write on every keystroke.
  - The popup reads from and writes back to `chrome.storage.sync.settings`. (Saved searches live here too. `historyBlurbs` / `readWorkIds` / `savedBaselines` stay in `chrome.storage.local` — none of those are shown directly.)
- **Edge cases:**
  - `chrome.storage.sync` limits exceeded (very long blocked lists or many saved searches) → fall back to `chrome.storage.local` for the offending key transparently, no UI change visible to the user.
- **Done when:** opening the popup shows the four tabs, header, and footer at width ~500 px; switching tabs swaps content correctly; the `Buy me a coffee` button links out; `Read more` toggles the message; every setting reads/writes the right storage key; the wrap-up button opens the full page.

---

## 4. Build order & verification gates

Build and **verify** features one at a time. Don't move on until the current feature's "Done when" passes in your real browser, on a real AO3 page. This is the rule that prevents one bug from silently hiding ten others.

**Step 0 — Project skeleton**
- `manifest.json` (MV3) with `host_permissions: ["*://archiveofourown.org/*"]`, `permissions: ["storage"]`, `optional_permissions: ["history"]`, a content script matching `*://archiveofourown.org/*` with all your `.js` files listed in order, the popup, and the bundled `wrapup.html` + `data/languages.json`.
- A `storage.js` helper module with `getSettings()` / `saveSettings()` / `getLocal()` / `setLocal()` and a default settings object.
- A tiny page-type router (`main.js`) that detects which page you're on (`/works/search`, results-listing, work/chapter page, `/users/<u>/readings`) and dispatches to feature modules.
- A `console.info('[AO3 Enhancer] vX.Y loaded — detected: <page-type>')` line in the router so you can confirm in DevTools that the extension is actually running.
- **Verify:** opening any AO3 page logs that line in the console with the right page type.

**Phase A — Search page (F1–F6)**
1. **F1 Multi-rating.** Done when: Rating dropdown becomes checkboxes; ticking two ratings and searching returns works of both.
2. **F2 OR/AND tags.** Done when: choosing *any* with two tags returns works that have either.
3. **F3 Main relationship.** Done when: searching for a ship with the box ticked returns only works where that ship is listed first.
4. **F4 Default language.** Done when: setting a default in the popup and opening the search form auto-fills it with no clicks. (Requires the Popup skeleton — see Phase E for the language dropdown UI; for now stub the setting in storage.)
5. **F5 Hide single-chapter.** Done when: ticking the box and searching returns a list with no `1/1` works visible.
6. **F6 Hide already-read.** Done when: with the `readWorkIds` cache populated, ticking the box and searching returns a list where no previously-read work appears.

**Phase B — Cross-cutting on results (F11–F12)**
7. **F11 Always-block lists.** Done when: adding *Major Character Death* to Blocked tags makes those works disappear from every listing page silently. (Stub the popup management UI for now; Phase E builds the real one.)
8. **F12 Pagination preservation.** Done when: searching with `Hide single-chapter` ticked and clicking through to page 2 still hides the `1/1` works.

**Phase C — Reading page (F7–F10)**
9. **F7 Reading time.** Done when: a work page and every results blurb shows `Reading time ~X min` under `Words`.
10. **F8 Words per chapter.** Done when: every chapter preface shows its word count between the byline area and the summary.
11. **F9 "Chapter X of Y" indicator.** Done when: any chapter of a multi-chapter work shows " — X of Y" at the end of the chapter title.
12. **F10 Word replacer.** Done when: with `Y/N → Alex` saved, opening a fic shows *Alex* anywhere `Y/N` appeared in the body; tags/summary/notes are untouched.

**Phase D — Saved searches (F13–F14)**
13. **F13 Save this search.** Done when: clicking Save on the search form *and* on a results page persists the search; the popup tab shows it as expandable, listing every filter set.
14. **F14 New-since-last-visit.** Done when: opening any AO3 page (after new matching works exist) shows `+N` to the left of `#greeting`, with matching `+N` in the popup; the saved-search results show subtle dots next to the dates of new blurbs; counters clear after viewing.

**Phase E — Popup (F19)**
15. **F19 Popup layout.** Done when: opening the popup shows four tabs + header + footer at width ~500 px; Settings, Saved, Word replacer, and AO3 Wrapped each function with the right reads/writes; *Buy me a coffee* opens; *Read more* toggles the message; placeholder controls from earlier phases now live properly here.

**Phase F — History + wrap-up (F15–F16, F18)**
16. **F15 Shared history cache.** Done when: visiting the History page the first time runs the background build (with delays, ≤200 pages); subsequent visits use the cache; the manual refresh button rebuilds it.
17. **F16 Filter and sort the History page.** Done when: typing in the search filters across every page of history; the result count updates live; sorting by word count re-orders correctly.
18. **F18 Yearly wrap-up.** Done when: clicking the wrap-up button opens a new tab; the dropdown defaults to *All time* and lists each year with data; numbers update when the year changes; top-3 lists render correctly.

If any "Done when" doesn't pass, **stop and debug that feature** before moving on. Use the version-tag log line in step 0 to confirm you're actually running the latest code (Chrome doesn't auto-reload unpacked extensions — you have to click the ↻ icon on the extension card, then hard-refresh AO3).

---

## 5. Known constraints (bake these into expectations)

- **No public AO3 API.** Everything is DOM reading + form/URL manipulation on pages the user can already load.
- **AO3 marks "read" only on the History page**, not on browse/search results. So *F6 hide-read* and *F18 wrap-up* depend on data we fetch from `/users/<u>/readings` ourselves (F6 keeps a tiny workId+date cache; F15 keeps a richer parsed-blurb cache shared with F18).
- **AO3 stores only the *last* visit per work**, with no time-on-page. F18 "estimated reading time" is an estimate from reading-speed × word count, labeled as such — not logged time.
- **History features need the user logged in and History enabled** in AO3 preferences. When either is missing, the affected features show clear empty states pointing the user at what to do, instead of failing silently.
- **No "exclude tag by name" in advanced search**, and **no native OR** across tag fields (AO3 ANDs). These are done by us (query rewrite for OR — F2; popup-managed lists + client-side removal for excludes — F11; per-search exclude URL flag handled the same way).
- **AO3 has no "main pairing" flag.** F3 uses the heuristic "first-listed relationship = main" — authors usually order tags this way, but it isn't guaranteed.
- **No native cross-page filter on `/users/<u>/readings`.** F16 builds the F15 cache to make cross-page filtering possible at all.
- **Rate limits.** Background fetches (F6 first build, F14 saved-search checks, F15 history index) must be sequential and modestly spaced (~500 ms between requests) and must back off on `429` / `503`. We're a single user agent, signed in, looking like normal browsing — but we still play nice.
- **Chrome extensions don't hot-reload.** During development, every change requires clicking ↻ on the extension card in `chrome://extensions` *and* hard-refreshing the AO3 tab. Always log a version tag at startup so you can verify the live code is what you just edited.
