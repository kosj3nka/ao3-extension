<img src="icons/cat-128.png" alt="" width="96" align="right">

# AO3 Enhancer

A free browser extension that makes [Archive of Our Own](https://archiveofourown.org) nicer to use, with better search filters, tag blocking, saved searches, a searchable reading history and yearly reading stats.

It works in Chrome, Firefox and Safari. This is an unofficial fan project, not affiliated with AO3 or the OTW.

## Features

**Search**
- Pick several ratings at once
- Match *any* of your tags, not only all of them
- Find works where your ship or character is a main one
- Hide works you've already read, or finished one-shots
- Select your preferred language automatically

**Browse**
- Block tags, characters, relationships, fandoms and authors
- Save searches and see how many works are new or updated

**Read**
- See the estimated reading time, words per chapter and "3 of 12" chapter position
- Replace words in a fic's text, such as *Y/N* with a name

**Look back**
- Search, filter and sort your whole AO3 history
- See your fics, words, and top fandoms, ships and tags by year with AO3 Wrapped

The [wiki](https://github.com/kosj3nka/ao3-extension/wiki) explains each feature and answers common questions.

## Install

**Firefox:** get it from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/ao3-plus/). The store version can be older than the code here.

**Chrome and other Chromium browsers:**

1. Download this repository (**Code → Download ZIP**) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the folder that contains `manifest.json`.

**Safari:** there is no App Store version yet, but you can [build a package](#development).

Then log in to AO3, click the extension's icon to choose your settings, and open your AO3 History page. Leave that page open while it indexes; a long history can take a while, because the extension goes slowly to respect AO3's rate limit.

## Privacy

There are no accounts, analytics or servers. In the background, the extension only contacts AO3, using your existing login.

Your reading history index stays on your device. Settings, block lists and saved searches use your browser's sync storage, so your browser may copy them to your other devices. Access to your browsing history is optional and off by default.

## Development

The extension is plain JavaScript, HTML and CSS using Manifest V3. There is nothing to compile: load the folder in your browser and reload the extension after a change.

| Path | Contents |
| --- | --- |
| `src/content/` | Features added to AO3 pages, one file each in `features/` |
| `src/background/` | History sync and saved search checks |
| `src/popup/` | The extension's popup |
| `src/shared/` | Settings storage and AO3 request limits |
| `pages/` | The full AO3 Wrapped page |

To build packages into `dist/`:

- **Chrome and Firefox:** `node build.js` (needs Windows PowerShell and `web-ext`)
- **Safari:** `sh build-safari.sh`

## Feedback and support

Found a bug or have an idea? [Open an issue](https://github.com/kosj3nka/ao3-extension/issues).

If you enjoy the extension, you can [buy me a coffee](https://buymeacoffee.com/gitaprojicx) ☕

## Licence

[PolyForm Noncommercial 1.0.0](LICENSE.md). You can use, change and share the code for noncommercial purposes.
