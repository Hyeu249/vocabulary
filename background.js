const DEFAULT_CATEGORY = "default";
const MAX_WORD_LENGTH = 500;
const MAX_TEXT_LENGTH = 5000;
let saveQueue = Promise.resolve();

function normalizeText(value, maxLength = MAX_TEXT_LENGTH) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function validateSaveMessage(message) {
  return Boolean(message && message.type === "SAVE_WORD"
    && normalizeText(message.text, MAX_WORD_LENGTH)
    && (message.meaning === undefined || typeof message.meaning === "string")
    && (message.pos === undefined || typeof message.pos === "string")
    && (message.category === undefined || typeof message.category === "string"));
}

function saveVocabulary(message) {
  return new Promise((resolve) => {
    const word = normalizeText(message.text, MAX_WORD_LENGTH);
    const meaning = normalizeText(message.meaning);
    const pos = normalizeText(message.pos, 80);
    const category = normalizeText(message.category, 80) || DEFAULT_CATEGORY;

    chrome.storage.local.get({ vocab: [], categories: [DEFAULT_CATEGORY] }, (result) => {
      if (chrome.runtime.lastError) return resolve({ ok: false, error: chrome.runtime.lastError.message });
      const vocab = Array.isArray(result.vocab) ? result.vocab.filter((item) => item && typeof item === "object") : [];
      const index = vocab.findIndex((item) => typeof item.word === "string"
        && item.word.trim().toLocaleLowerCase() === word.toLocaleLowerCase()
        && (item.category || DEFAULT_CATEGORY) === category);
      const previous = index >= 0 ? vocab[index] : null;
      const id = previous?.id || (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
      const entry = { id, word, meaning, pos, category, time: new Date().toISOString(), mastered: previous?.mastered === true };
      const nextVocab = [...vocab];
      if (index >= 0) nextVocab[index] = entry;
      else nextVocab.push(entry);
      const categories = Array.isArray(result.categories) ? result.categories.filter((item) => typeof item === "string") : [DEFAULT_CATEGORY];
      if (!categories.includes(DEFAULT_CATEGORY)) categories.unshift(DEFAULT_CATEGORY);
      if (!categories.includes(category)) categories.push(category);
      chrome.storage.local.set({ vocab: nextVocab, categories }, () => {
        if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
        else resolve({ ok: true, id, updated: index >= 0 });
      });
    });
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== "SAVE_WORD") return false;
  if (!validateSaveMessage(message)) {
    sendResponse({ ok: false, error: "Invalid vocabulary data." });
    return false;
  }
  saveQueue = saveQueue.then(() => saveVocabulary(message)).catch((error) => ({ ok: false, error: error.message }));
  saveQueue.then(sendResponse);
  return true;
});
