# Vocab Saver Pro

A Manifest V3 Chrome extension for saving vocabulary from webpages, organizing words into categories, and practicing with flashcards.

## Features

- Save selected words from webpages using a configurable source/target language pair (default: English → Vietnamese).
- Search, edit, delete, and mark vocabulary as mastered.
- Practice unmastered words with flashcards, reveal/hide meanings, and listen to pronunciation.
- Configure From/To languages, source-language voice, auto-pronunciation, installed voice, and reading speed (0.5x–2.0x).
- Create/delete categories and choose which categories appear in the word list and flashcards.
- Import and export JSON backups.
- Reset learning progress or clear the vocabulary library.

## Install in Chrome

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Select **Load unpacked**.
4. Choose this project folder (`vocabulary`).
5. Pin **Vocab Saver Pro** to the toolbar for easy access.

After changing files, return to `chrome://extensions` and select **Reload** on the extension.

## Tests

Requires Node.js 18 or newer:

```sh
node --test tests/*.test.js
```

The test suite checks the Manifest entry points, external popup assets, unsafe HTML rendering sinks, vocabulary validation, duplicate updates, and concurrent background saves.

## Privacy and permissions

- The extension uses Chrome's `storage` permission to keep vocabulary and preferences locally in `chrome.storage.local`.
- The content script runs on webpages so it can read text selected by the user and show the save panel.
- When automatic lookup is used, the selected word is sent to the dictionary/translation and pronunciation providers required by the selected From/To pair. The word is not sent when the user enters all fields manually.
- Pronunciation playback uses the browser/device Speech Synthesis API. No external speech API is called.
- There is no account, analytics, or cloud synchronization in this version.

## Backup format

Export produces a JSON array of vocabulary objects. Import validates the full file before changing stored vocabulary and merges entries by ID or by word + category + language pair.

### Language pair and automatic fields
`From` is the original language of `Word`, `IPA`, and `Voice`. `To` is the language used for `Meaning`. The default remains English → Vietnamese and continues to use the existing bilingual dictionary dataset at tudienenvi.vercel.app. For other pairs, the extension requests a direct From → To translation from Google Chrome's dictionary translation endpoint and MyMemory. Source-language dictionary metadata is requested separately; English uses General American IPA (with Datamuse fallback), while other languages use IPA only when the dictionary provider returns a phonetic transcription. Provider coverage varies by language, so unsupported IPA is left blank rather than guessed. The browser/device Speech Synthesis API selects a voice matching `From`. Each saved entry stores its language pair, so changing Settings does not reinterpret existing meanings or pronunciations. The fields remain editable before saving and in the vocabulary editor. An internet connection is required for automatic lookup. Exported and imported JSON includes `ipa`, `sourceLanguage`, and `targetLanguage` fields.

Dictionary data attribution: English–Vietnamese Dictionary by skypediacode, based on open sources and licensed CC BY-SA 4.0. See https://github.com/skypediacode/english-vietnamese-dictionary for dataset, schema, and attribution details.
