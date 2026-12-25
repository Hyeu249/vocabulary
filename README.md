# Vocab Saver Pro

A Manifest V3 Chrome extension for saving vocabulary from webpages, organizing words into categories, and practicing with flashcards.

## Features

- Save selected text from webpages with meaning, part of speech, and category.
- Search, edit, delete, and mark vocabulary as mastered.
- Practice unmastered words with flashcards, reveal/hide meanings, and listen to pronunciation.
- Configure auto-pronunciation, language, installed voice, and reading speed (0.5x–2.0x).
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
- Pronunciation uses the browser/device Speech Synthesis API. No external speech API is called.
- There is no account, analytics, or cloud synchronization in this version.

## Backup format

Export produces a JSON array of vocabulary objects. Import validates the full file before changing stored vocabulary and merges entries by ID or by word + category.
