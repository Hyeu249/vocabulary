const DEFAULT_CATEGORY = "default";
const MAX_WORD_LENGTH = 500;
const MAX_TEXT_LENGTH = 5000;
const DEFAULT_FROM_LANGUAGE = "en";
const DEFAULT_TO_LANGUAGE = "vi";
const SUPPORTED_LANGUAGES = new Set(["en", "vi", "es", "fr", "de", "it", "pt", "ja", "ko", "zh", "ru", "th", "id"]);

function normalizeLanguage(value, fallback) {
  const code = normalizeText(value, 12).toLowerCase();
  return SUPPORTED_LANGUAGES.has(code) ? code : fallback;
}

function normalizeLanguagePair(message = {}) {
  return {
    fromLanguage: normalizeLanguage(message.fromLanguage, DEFAULT_FROM_LANGUAGE),
    toLanguage: normalizeLanguage(message.toLanguage, DEFAULT_TO_LANGUAGE),
  };
}
let saveQueue = Promise.resolve();

function normalizeText(value, maxLength = MAX_TEXT_LENGTH) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function validateSaveMessage(message) {
  return Boolean(message && message.type === "SAVE_WORD"
    && normalizeText(message.text, MAX_WORD_LENGTH)
    && (message.meaning === undefined || typeof message.meaning === "string")
    && (message.pos === undefined || typeof message.pos === "string")
    && (message.ipa === undefined || typeof message.ipa === "string")
    && (message.category === undefined || typeof message.category === "string")
    && (message.sourceLanguage === undefined || typeof message.sourceLanguage === "string")
    && (message.targetLanguage === undefined || typeof message.targetLanguage === "string"));
}

function saveVocabulary(message) {
  return new Promise((resolve) => {
    const word = normalizeText(message.text, MAX_WORD_LENGTH);
    const meaning = normalizeText(message.meaning);
    const pos = normalizeText(message.pos, 80);
    const ipa = normalizeText(message.ipa, 120);
    const category = normalizeText(message.category, 80) || DEFAULT_CATEGORY;

    chrome.storage.local.get({ vocab: [], categories: [DEFAULT_CATEGORY] }, (result) => {
      if (chrome.runtime.lastError) return resolve({ ok: false, error: chrome.runtime.lastError.message });
      const vocab = Array.isArray(result.vocab) ? result.vocab.filter((item) => item && typeof item === "object") : [];
      const pair = normalizeLanguagePair({ fromLanguage: message.sourceLanguage, toLanguage: message.targetLanguage });
      const index = vocab.findIndex((item) => {
        const savedPair = normalizeLanguagePair({ fromLanguage: item.sourceLanguage, toLanguage: item.targetLanguage });
        return typeof item.word === "string"
          && item.word.trim().toLocaleLowerCase() === word.toLocaleLowerCase()
          && (item.category || DEFAULT_CATEGORY) === category
          && savedPair.fromLanguage === pair.fromLanguage
          && savedPair.toLanguage === pair.toLanguage;
      });
      const previous = index >= 0 ? vocab[index] : null;
      const id = previous?.id || (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
      const entry = { id, word, meaning: meaning || previous?.meaning || "", pos: pos || previous?.pos || "", ipa: ipa || previous?.ipa || "", sourceLanguage: pair.fromLanguage, targetLanguage: pair.toLanguage, category, time: new Date().toISOString(), mastered: previous?.mastered === true };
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

const EN_VI_DICTIONARY_BASE = "https://tudienenvi.vercel.app/data/";
let dictionaryIndexPromise = null;

function compareDictionaryKey(left, right) {
  const a = String(left || "").toLocaleLowerCase("en-US");
  const b = String(right || "").toLocaleLowerCase("en-US");
  return a < b ? -1 : a > b ? 1 : 0;
}

async function getDictionaryIndex() {
  if (!dictionaryIndexPromise) {
    dictionaryIndexPromise = fetch(chrome.runtime.getURL("dictionary-index.json"), { cache: "no-cache" })
      .then((response) => {
        if (!response.ok) throw new Error("Could not load the bundled dictionary index.");
        return response.json();
      })
      .then((index) => {
        if (!index.version || !Array.isArray(index.shards)) throw new Error("Invalid bundled dictionary index.");
        return index;
      })
      .catch((error) => {
        dictionaryIndexPromise = null;
        throw error;
      });
  }
  return dictionaryIndexPromise;
}

function findDictionaryShard(shards, word) {
  let low = 0;
  let high = shards.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (compareDictionaryKey(shards[middle]?.[0], word) < 0) low = middle + 1;
    else high = middle;
  }
  return low < shards.length && compareDictionaryKey(shards[low]?.[0], word) === 0
    ? low
    : Math.max(0, low - 1);
}

const POS_LABELS = {
  N: "noun", V: "verb", A: "adjective", D: "adverb", E: "preposition",
  C: "conjunction", P: "pronoun", O: "interjection", M: "numeral",
  Z: "affix", S: "phrase", X: "other",
};

async function lookupEnglishVietnameseEntry(word) {
  const index = await getDictionaryIndex();
  const shardNumber = findDictionaryShard(index.shards, word);
  const response = await fetch(`${EN_VI_DICTIONARY_BASE}${index.version}/${shardNumber}.json`, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Dictionary entry request failed (${response.status}).`);
  const rows = await response.json();
  return rows.find((row) => compareDictionaryKey(row.w, word) === 0) || null;
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, { headers: { Accept: "application/json" }, ...options });
  if (!response.ok) throw new Error(`Lookup request failed (${response.status}).`);
  return response.json();
}

function formatIpa(value) {
  const ipa = normalizeText(value, 120).replace(/^\/+|\/+$/g, "");
  return ipa ? `/${ipa}/` : "";
}

async function lookupUsIpa(word) {
  // CMU Pronouncing Dictionary-backed service: US English IPA, including stress marks.
  try {
    const data = await fetchJson(`https://api.gargantuan.dev/v1/pronunciation/${encodeURIComponent(word)}?lang=en`);
    const ipa = formatIpa(data?.pronunciations?.find((item) => item.ipa)?.ipa);
    if (ipa) return ipa;
  } catch (_) { /* Try the second no-key IPA source. */ }
  try {
    const data = await fetchJson(`https://api.datamuse.com/words?sp=${encodeURIComponent(word)}&md=r&ipa=1&max=1`);
    const tags = Array.isArray(data?.[0]?.tags) ? data[0].tags : [];
    const tag = tags.find((item) => typeof item === "string" && item.startsWith("ipa_pron:"));
    return tag ? formatIpa(tag.slice("ipa_pron:".length)) : "";
  } catch (_) {
    return "";
  }
}

function parseGoogleDictionaryTranslation(payload) {
  if (Array.isArray(payload)) return normalizeText(payload[0], 5000);
  if (typeof payload === "string") return normalizeText(payload, 5000);
  return "";
}

async function lookupTranslatedMeaning(word, fromLanguage, toLanguage, definition = "") {
  // Translate the source word itself into the selected target language.
  const queries = [word, definition].filter(Boolean);
  for (const query of queries) {
    try {
      const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(fromLanguage)}&tl=${encodeURIComponent(toLanguage)}&q=${encodeURIComponent(query)}`;
      const translated = parseGoogleDictionaryTranslation(await fetchJson(url));
      if (translated) return translated;
    } catch (_) { /* Try MyMemory below / next query. */ }
  }
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(word)}&langpair=${encodeURIComponent(fromLanguage)}%7C${encodeURIComponent(toLanguage)}`;
    const data = await fetchJson(url);
    const translated = normalizeText(data?.responseData?.translatedText, 5000);
    if (translated && !/MYMEMORY WARNING|PLEASE SELECT/i.test(translated)) return translated;
  } catch (_) { /* No translation provider was reachable. */ }
  return "";
}

async function lookupVocabularyWord(rawWord, languagePair = {}) {
  const word = normalizeText(rawWord, 80);
  const { fromLanguage, toLanguage } = normalizeLanguagePair(languagePair);
  if (!word || !/^[\p{L}\p{M}][\p{L}\p{M}'’ -]*$/u.test(word)) {
    return { ok: false, error: "Please select a valid word or short phrase." };
  }

  // Keep the existing bilingual dictionary as the highest-quality default EN -> VI path.
  if (fromLanguage === "en" && toLanguage === "vi" && /^[A-Za-z][A-Za-z'-]*$/.test(word)) {
  try {
    const entry = await lookupEnglishVietnameseEntry(word);
    if (entry) {
      const senses = Array.isArray(entry.s) ? entry.s : [];
      const meanings = [...new Set(senses.map((sense) => normalizeText(sense.d, 1000)).filter(Boolean))];
      const pos = [...new Set(senses.map((sense) => POS_LABELS[sense.p] || "").filter(Boolean))].join(" / ");
      const pronunciations = Array.isArray(entry.i) ? entry.i : [];
      const american = pronunciations.find((item) => /general-american|^us$|n.?am.?e/i.test(String(item?.[1] || "")));
      let ipa = formatIpa(american?.[0]);
      let accent = ipa ? "US" : "";
      if (!ipa) {
        ipa = await lookupUsIpa(word);
        if (ipa) accent = "US";
      }
      if (!ipa) {
        const unspecified = pronunciations.find((item) => !item?.[1]);
        ipa = formatIpa(unspecified?.[0]);
        if (ipa) accent = "unspecified";
      }
      return {
        ok: true,
        meaning: meanings.slice(0, 5).map((meaning, index) => `${index + 1}. ${meaning}`).join("; "),
        pos,
        ipa,
        accent,
        meaningLanguage: toLanguage,
        sourceLanguage: fromLanguage,
        targetLanguage: toLanguage,
        source: "English–Vietnamese dictionary",
      };
    }
  } catch (_) {
    // Continue to independent public APIs if the bilingual dictionary is temporarily unavailable.
  }
  }

  // Ask the dictionary provider for source-language metadata where it supports that language.
  let pos = "";
  let dictionaryIpa = "";
  if (!word.includes(" ")) {
    try {
      const entries = await fetchJson(`https://api.dictionaryapi.dev/api/v2/entries/${encodeURIComponent(fromLanguage)}/${encodeURIComponent(word)}`);
      const firstEntry = Array.isArray(entries) ? entries[0] : null;
      const firstMeaning = firstEntry?.meanings?.[0] || {};
      pos = normalizeText(firstMeaning.partOfSpeech, 80);
      if (fromLanguage !== "en") {
        const phonetics = Array.isArray(firstEntry?.phonetics) ? firstEntry.phonetics : [];
        dictionaryIpa = formatIpa(phonetics.find((item) => typeof item?.text === "string" && /\/.+\//.test(item.text))?.text);
      }
    } catch (_) { /* This provider does not cover every language; translation can still succeed. */ }
  }
  const [ipa, meaning] = await Promise.all([
    fromLanguage === "en" && /^[A-Za-z][A-Za-z'-]*$/.test(word) ? lookupUsIpa(word) : Promise.resolve(dictionaryIpa),
    lookupTranslatedMeaning(word, fromLanguage, toLanguage),
  ]);
  if (!ipa && !meaning && !pos) {
    return { ok: false, error: "Could not find this word. You can still fill the fields manually." };
  }
  return { ok: true, meaning, pos, ipa, accent: fromLanguage === "en" && ipa ? "US" : "", meaningLanguage: toLanguage, sourceLanguage: fromLanguage, targetLanguage: toLanguage, source: "translation / pronunciation providers" };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "LOOKUP_WORD") {
    chrome.storage.local.get({ fromLanguage: DEFAULT_FROM_LANGUAGE, toLanguage: DEFAULT_TO_LANGUAGE }, (settings) => {
      const pair = normalizeLanguagePair({ ...settings, ...message });
      lookupVocabularyWord(message.text, pair).then(sendResponse).catch((error) => sendResponse({ ok: false, error: error.message || "Lookup failed." }));
    });
    return true;
  }
  if (!message || message.type !== "SAVE_WORD") return false;
  if (!validateSaveMessage(message)) {
    sendResponse({ ok: false, error: "Invalid vocabulary data." });
    return false;
  }
  saveQueue = saveQueue.then(() => saveVocabulary(message)).catch((error) => ({ ok: false, error: error.message }));
  saveQueue.then(sendResponse);
  return true;
});
