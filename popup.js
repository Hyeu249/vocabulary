const DEFAULT_CATEGORY = "default";
const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const MAX_WORD_LENGTH = 500;
const MAX_MEANING_LENGTH = 5000;
const LANGUAGE_OPTIONS = [
  ["en", "English"], ["vi", "Vietnamese"], ["es", "Spanish"], ["fr", "French"],
  ["de", "German"], ["it", "Italian"], ["pt", "Portuguese"], ["ja", "Japanese"],
  ["ko", "Korean"], ["zh", "Chinese"], ["ru", "Russian"], ["th", "Thai"], ["id", "Indonesian"],
];

let currentView = "list";
let searchKeyword = "";
let currentIndex = 0;
let showMeaning = false;
let editingId = null;
let voiceList = [];
let selectedLanguage = "en";
// Render generations prevent stale async renders from appending duplicate UI.
let listRenderId = 0;
let wordRowsRenderId = 0;
let flashRenderId = 0;
let settingsRenderId = 0;
let statsRenderId = 0;
let revealedCard = null;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function storageGet(defaults) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(defaults, (result) => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(result);
    });
  });
}

function storageSet(values) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.set(values, () => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve();
    });
  });
}

function setStatus(message, type = "") {
  const status = $("#saveStatus");
  status.textContent = message;
  status.className = type ? `status-${type}` : "";
}

function safeText(value, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

function normalizeEntry(entry) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  const word = safeText(entry.word).trim().slice(0, MAX_WORD_LENGTH);
  if (!word) return null;
  const category = safeText(entry.category, DEFAULT_CATEGORY).trim().slice(0, 80) || DEFAULT_CATEGORY;
  return {
    id: safeText(entry.id).trim() || `legacy-${encodeURIComponent(word.toLocaleLowerCase())}-${encodeURIComponent(category)}`,
    word,
    meaning: safeText(entry.meaning).trim().slice(0, MAX_MEANING_LENGTH),
    pos: safeText(entry.pos).trim().slice(0, 80),
    ipa: safeText(entry.ipa).trim().slice(0, 120),
    sourceLanguage: safeText(entry.sourceLanguage, "en") || "en",
    targetLanguage: safeText(entry.targetLanguage, "vi") || "vi",
    category,
    time: safeText(entry.time) || new Date().toISOString(),
    mastered: entry.mastered === true,
  };
}

async function getVocabulary() {
  const result = await storageGet({ vocab: [], categories: [DEFAULT_CATEGORY], targetCategory: [DEFAULT_CATEGORY] });
  const raw = Array.isArray(result.vocab) ? result.vocab : [];
  const vocab = raw.map(normalizeEntry).filter(Boolean);
  const categories = Array.isArray(result.categories) ? result.categories.filter((c) => typeof c === "string" && c.trim()) : [];
  const allCategories = [...new Set([DEFAULT_CATEGORY, ...categories, ...vocab.map((item) => item.category)])];
  const selected = Array.isArray(result.targetCategory) ? result.targetCategory.filter((c) => allCategories.includes(c)) : [DEFAULT_CATEGORY];
  return { vocab, categories: allCategories, targetCategory: selected.length ? selected : [DEFAULT_CATEGORY] };
}

async function getVisibleVocabulary(includeMastered = true) {
  const { vocab, targetCategory } = await getVocabulary();
  return vocab.filter((item) => targetCategory.includes(item.category) && (includeMastered || !item.mastered));
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function makeButton(text, className, action, title = text) {
  const button = makeElement("button", className, text);
  // Save changes must submit the edit form; all other action buttons stay non-submit.
  button.type = action === "save-edit-button" ? "submit" : "button";
  button.dataset.action = action;
  button.title = title;
  button.setAttribute("aria-label", title);
  return button;
}

async function renderStats() {
  const renderId = ++statsRenderId;
  try {
    const { vocab, targetCategory } = await getVocabulary();
    if (renderId !== statsRenderId) return;
    const selectedVocabulary = vocab.filter((item) => targetCategory.includes(item.category));
    $("#statTotal").textContent = String(selectedVocabulary.length);
    $("#statMastered").textContent = String(selectedVocabulary.filter((item) => item.mastered).length);
    $("#statLearning").textContent = String(selectedVocabulary.filter((item) => !item.mastered).length);
  } catch (error) {
    setStatus(error.message, "error");
  }
}

function showEmpty(container, title, description, icon = "📚") {
  const empty = makeElement("div", "empty-state");
  empty.append(makeElement("div", "empty-icon", icon), makeElement("strong", "", title), makeElement("p", "", description));
  container.replaceChildren(empty);
}

function buildEditForm(item) {
  const form = makeElement("form", "settings-card");
  form.dataset.action = "save-edit";
  const heading = makeElement("h3", "", "Edit vocabulary");
  const word = makeElement("input", "field");
  word.name = "word"; word.value = item.word; word.maxLength = MAX_WORD_LENGTH; word.required = true; word.setAttribute("aria-label", "Word");
  const meaning = makeElement("input", "field");
  meaning.name = "meaning"; meaning.value = item.meaning; meaning.maxLength = MAX_MEANING_LENGTH; meaning.placeholder = "Meaning"; meaning.setAttribute("aria-label", "Meaning");
  const pos = makeElement("input", "field");
  pos.name = "pos"; pos.value = item.pos; pos.maxLength = 80; pos.placeholder = "Part of speech"; pos.setAttribute("aria-label", "Part of speech");
  const ipa = makeElement("input", "field");
  ipa.name = "ipa"; ipa.value = item.ipa || ""; ipa.maxLength = 120; ipa.placeholder = "IPA pronunciation"; ipa.setAttribute("aria-label", "IPA pronunciation");
  const category = makeElement("input", "field");
  category.name = "category"; category.value = item.category; category.maxLength = 80; category.placeholder = "Category"; category.required = true; category.setAttribute("aria-label", "Category");
  const actions = makeElement("div", "settings-actions");
  actions.append(makeButton("Save changes", "primary-btn", "save-edit-button"), makeButton("Cancel", "secondary-btn", "cancel-edit"));
  form.append(heading, word, meaning, pos, ipa, category, actions);
  return form;
}

function buildWordRow(item) {
  if (editingId === item.id) return buildEditForm(item);
  const row = makeElement("article", "word-row");
  const main = makeElement("div", "word-main");
  const titleLine = makeElement("div", "word-title-line");
  titleLine.append(makeElement("strong", "word-title", item.word));
  if (item.pos) titleLine.append(makeElement("span", "word-pos", `(${item.pos})`));
  if (item.ipa) titleLine.append(makeElement("span", "word-pos", item.ipa));
  titleLine.append(makeElement("span", "category-chip", item.category));
  main.append(titleLine, makeElement("p", "word-meaning", item.meaning || "No meaning added yet"));
  const actions = makeElement("div", "word-actions");
  const mastered = makeButton(item.mastered ? "★" : "☆", `icon-btn${item.mastered ? " mastered" : ""}`, "toggle-mastered", item.mastered ? "Mark as learning" : "Mark as mastered");
  mastered.dataset.id = item.id;
  const edit = makeButton("✎", "icon-btn", "edit-word", "Edit word"); edit.dataset.id = item.id;
  const remove = makeButton("×", "icon-btn danger-icon", "delete-word", "Delete word"); remove.dataset.id = item.id;
  actions.append(mastered, edit, remove);
  row.append(main, actions);
  return row;
}

async function renderWordRows() {
  const renderId = ++wordRowsRenderId;
  const list = $("#wordRows");
  if (!list) return;
  try {
    const vocab = await getVisibleVocabulary(true);
    if (renderId !== wordRowsRenderId || !list.isConnected) return;
    const keyword = searchKeyword.trim().toLocaleLowerCase();
    const filtered = vocab.filter((item) => [item.word, item.meaning, item.pos, item.ipa, item.category].some((value) => value.toLocaleLowerCase().includes(keyword)));
    if (!filtered.length) {
      showEmpty(list, vocab.length ? "No matching words" : "Your word bank is empty", vocab.length ? "Try another search term or category." : "Select a word on any website and save it with the Vocab Saver button.", vocab.length ? "🔎" : "✨");
      return;
    }
    list.replaceChildren(...filtered.map(buildWordRow));
  } catch (error) {
    showEmpty(list, "Could not load vocabulary", error.message, "⚠️");
  }
}

async function renderList() {
  const renderId = ++listRenderId;
  const container = $("#listView");
  container.replaceChildren();
  const heading = makeElement("div", "section-heading");
  heading.append(makeElement("h2", "", "Your vocabulary"));
  const count = makeElement("span", "muted", "Saved words");
  heading.append(count);
  const toolbar = makeElement("div", "toolbar");
  const search = makeElement("input", "field");
  search.id = "searchInput"; search.type = "search"; search.placeholder = "Search words, meanings, categories…"; search.value = searchKeyword; search.setAttribute("aria-label", "Search vocabulary");
  toolbar.append(search);
  const rows = makeElement("div", "word-list"); rows.id = "wordRows";
  container.append(heading, toolbar, rows);
  search.addEventListener("input", () => { searchKeyword = search.value; renderWordRows(); });
  if (renderId === listRenderId) await renderWordRows();
}

async function renderFlashcard() {
  const renderId = ++flashRenderId;
  const container = $("#flashView");
  container.replaceChildren();
  const heading = makeElement("div", "section-heading");
  heading.append(makeElement("h2", "", "Practice mode"), makeElement("span", "muted", "Learning words"));
  container.append(heading);
  try {
    const list = await getVisibleVocabulary(false);
    if (revealedCard && !list.some((entry) => entry.id === revealedCard.id)) {
      const { targetCategory } = await getVocabulary();
      if (targetCategory.includes(revealedCard.category)) list.splice(Math.min(currentIndex, list.length), 0, revealedCard);
      else revealedCard = null;
    }
    if (renderId !== flashRenderId || !container.isConnected) return;
    if (!list.length) {
      showEmpty(container, "All caught up!", "No learning words in the selected categories. Add more words or reset mastered status in Settings.", "🎉");
      return;
    }
    currentIndex = ((currentIndex % list.length) + list.length) % list.length;
    const item = list[currentIndex];
    const card = makeElement("article", "flash-card");
    const progress = makeElement("div", "flash-progress");
    progress.append(makeElement("span", "", `CARD ${currentIndex + 1}`), makeElement("span", "", `${list.length} TO REVIEW`));
    const track = makeElement("div", "progress-track");
    const fill = makeElement("div", "progress-fill"); fill.style.width = `${((currentIndex + 1) / list.length) * 100}%`; track.append(fill);
    const word = makeElement("h2", "flash-word", item.word);
    const pos = makeElement("p", "flash-pos", [item.pos, item.ipa].filter(Boolean).join(" · "));
    const meaning = makeElement("p", "flash-meaning", showMeaning ? (item.meaning || "No meaning added yet") : "Tap Show meaning to reveal the answer");
    const actions = makeElement("div", "flash-actions");
    const previous = makeButton("← Previous", "secondary-btn", "flash-prev"); previous.disabled = list.length < 2;
    const reveal = makeButton(showMeaning ? "Hide meaning" : "Show meaning", "primary-btn", "flash-toggle");
    const next = makeButton("Next →", "secondary-btn", "flash-next"); next.disabled = list.length < 2;
    const mastered = makeButton(revealedCard?.id === item.id ? "Next →" : "✓ I know this", "secondary-btn", revealedCard?.id === item.id ? "flash-known-next" : "flash-mastered");
    const speak = makeButton("🔊 Listen", "secondary-btn", "speak-word");
    actions.append(previous, reveal, next, mastered, speak);
    card.append(progress, track, word, pos, meaning, actions);
    container.append(card);
  } catch (error) {
    showEmpty(container, "Could not load flashcards", error.message, "⚠️");
  }
}

function languageMatches(voice, language) {
  const voiceLanguage = (voice.lang || "").toLowerCase();
  const selected = language.toLowerCase();
  return voiceLanguage === selected || voiceLanguage.startsWith(`${selected}-`);
}

function speakText(text, language, voiceURI, rate) {
  if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
    setStatus("Speech is not supported by this browser", "error");
    return;
  }
  const utterance = new SpeechSynthesisUtterance(text);
  const voice = voiceList.find((item) => item.voiceURI === voiceURI && languageMatches(item, language)) || voiceList.find((item) => languageMatches(item, language));
  utterance.lang = voice?.lang || language;
  if (voice) utterance.voice = voice;
  utterance.rate = Math.min(2, Math.max(0.5, Number(rate) || 0.9));
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}

async function renderSettings() {
  const renderId = ++settingsRenderId;
  const container = $("#settingsView");
  container.replaceChildren();
  try {
    const result = await storageGet({ categories: [DEFAULT_CATEGORY], targetCategory: [DEFAULT_CATEGORY], autoSpeakOnSelect: false, speechVoiceURI: "", speechLanguage: "en", fromLanguage: "en", toLanguage: "vi", speechRate: 0.9 });
    const { categories } = await getVocabulary();
    if (renderId !== settingsRenderId || !container.isConnected) return;
    const targetCategory = Array.isArray(result.targetCategory) && result.targetCategory.length ? result.targetCategory : [DEFAULT_CATEGORY];
    const settings = makeElement("div", "settings-stack");

    const languagePairCard = makeElement("section", "settings-card");
    languagePairCard.append(makeElement("h3", "", "Language pair"));
    const pairHelp = makeElement("small", "help-text", "From is the original language of Word, IPA and Voice. To is the language used for Meaning.");
    const fromLabel = makeElement("label", "form-label", "From (source language)"); fromLabel.htmlFor = "fromLanguageSelect";
    const fromSelect = makeElement("select", "select-field"); fromSelect.id = "fromLanguageSelect";
    const toLabel = makeElement("label", "form-label", "To (meaning language)"); toLabel.htmlFor = "toLanguageSelect";
    const toSelect = makeElement("select", "select-field"); toSelect.id = "toLanguageSelect";
    LANGUAGE_OPTIONS.forEach(([code, name]) => {
      const fromOption = makeElement("option", "", `${name} (${code})`); fromOption.value = code; fromSelect.append(fromOption);
      const toOption = makeElement("option", "", `${name} (${code})`); toOption.value = code; toSelect.append(toOption);
    });
    fromSelect.value = LANGUAGE_OPTIONS.some(([code]) => code === result.fromLanguage) ? result.fromLanguage : "en";
    toSelect.value = LANGUAGE_OPTIONS.some(([code]) => code === result.toLanguage) ? result.toLanguage : "vi";
    languagePairCard.append(pairHelp, fromLabel, fromSelect, toLabel, toSelect);

    const pronunciation = makeElement("section", "settings-card");
    pronunciation.append(makeElement("h3", "", "Pronunciation"));
    const autoRow = makeElement("label", "setting-row");
    const autoCopy = makeElement("span", "setting-copy"); autoCopy.append(makeElement("strong", "", "Auto-play selected text"), makeElement("small", "", "Read highlighted text on webpages automatically."));
    const autoToggle = makeElement("input", "toggle"); autoToggle.type = "checkbox"; autoToggle.checked = result.autoSpeakOnSelect === true; autoToggle.id = "autoSpeakOnSelect";
    autoRow.append(autoCopy, autoToggle);
    const languageLabel = makeElement("label", "form-label", "Voice language (follows From)"); languageLabel.htmlFor = "speechLanguageSelect";
    const languageSelect = makeElement("select", "select-field"); languageSelect.id = "speechLanguageSelect";
    const rateLabel = makeElement("div", "range-row"); rateLabel.append(makeElement("label", "", "Reading speed"));
    const rate = Number.isFinite(Number(result.speechRate)) ? Math.min(2, Math.max(0.5, Number(result.speechRate))) : 0.9;
    const rateOutput = makeElement("output", "", `${rate.toFixed(1)}x`);
    rateLabel.append(rateOutput);
    const rateInput = makeElement("input", "range"); rateInput.type = "range"; rateInput.min = "0.5"; rateInput.max = "2"; rateInput.step = "0.1"; rateInput.value = String(rate); rateInput.setAttribute("aria-label", "Reading speed");
    const voiceLabel = makeElement("label", "form-label", "Voice"); voiceLabel.htmlFor = "speechVoiceSelect";
    const voiceSelect = makeElement("select", "select-field"); voiceSelect.id = "speechVoiceSelect";
    const preview = makeButton("▶ Preview voice", "secondary-btn", "preview-voice"); preview.style.marginTop = "9px";
    const voiceStatus = makeElement("small", "help-text", "Uses voices installed on your device."); voiceStatus.id = "voiceStatus";
    pronunciation.append(autoRow, languageLabel, languageSelect, rateLabel, rateInput, voiceLabel, voiceSelect, preview, voiceStatus);

    const categoryCard = makeElement("section", "settings-card"); categoryCard.append(makeElement("h3", "", "Categories & filters"));
    const addForm = makeElement("form", "inline-form"); addForm.id = "addCategoryForm";
    const categoryInput = makeElement("input", "field"); categoryInput.name = "category"; categoryInput.placeholder = "Create a category"; categoryInput.maxLength = 80; categoryInput.required = true;
    const addButton = makeButton("Add", "primary-btn", "add-category"); addButton.type = "submit";
    addForm.append(categoryInput, addButton);
    const help = makeElement("small", "help-text", "Choose which categories appear in My words and Flashcards.");
    const categoryList = makeElement("div", "category-list");
    categories.forEach((category) => {
      const row = makeElement("div", "category-row");
      const label = makeElement("label", "");
      const checkbox = makeElement("input"); checkbox.type = "checkbox"; checkbox.className = "category-filter"; checkbox.value = category; checkbox.checked = targetCategory.includes(category);
      label.append(checkbox, makeElement("span", "", category));
      row.append(label);
      if (category !== DEFAULT_CATEGORY) { const remove = makeButton("Delete", "small-btn", "delete-category"); remove.dataset.category = category; row.append(remove); }
      categoryList.append(row);
    });
    categoryCard.append(addForm, help, categoryList);

    const dataCard = makeElement("section", "settings-card"); dataCard.append(makeElement("h3", "", "Backup & data"));
    const dataActions = makeElement("div", "settings-actions");
    const exportButton = makeButton("↓ Export JSON", "secondary-btn", "export-json");
    const importLabel = makeElement("label", "file-label", "↑ Import JSON");
    const importInput = makeElement("input"); importInput.type = "file"; importInput.accept = ".json,application/json"; importInput.id = "importJson";
    importLabel.append(importInput);
    dataActions.append(exportButton, importLabel);
    const resetButton = makeButton("Reset mastered status", "secondary-btn", "reset-progress"); resetButton.style.width = "100%"; resetButton.style.marginTop = "9px";
    const clearButton = makeButton("Clear all vocabulary", "danger-btn", "clear-all"); clearButton.style.width = "100%"; clearButton.style.marginTop = "7px";
    dataCard.append(dataActions, resetButton, clearButton);
    settings.append(languagePairCard, pronunciation, categoryCard, dataCard);
    container.append(settings);

    selectedLanguage = fromSelect.value;
    const populateVoices = () => {
      voiceList = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
      const languages = [...new Set(["en", "vi", ...voiceList.map((voice) => (voice.lang || "").split("-")[0].toLowerCase()).filter(Boolean)])].sort((a, b) => a === "en" ? -1 : b === "en" ? 1 : a.localeCompare(b));
      if (!languages.includes(selectedLanguage)) languages.push(selectedLanguage);
      languageSelect.replaceChildren();
      languages.forEach((code) => { const option = makeElement("option", "", `${code.toUpperCase()} — ${code}`); option.value = code; languageSelect.append(option); });
      languageSelect.value = selectedLanguage;
      languageSelect.disabled = true;
      voiceSelect.replaceChildren();
      const systemOption = makeElement("option", "", "System default"); systemOption.value = ""; voiceSelect.append(systemOption);
      voiceList.filter((voice) => languageMatches(voice, selectedLanguage)).sort((a, b) => a.name.localeCompare(b.name)).forEach((voice) => { const option = makeElement("option", "", `${voice.name} (${voice.lang})`); option.value = voice.voiceURI; voiceSelect.append(option); });
      voiceSelect.value = result.speechVoiceURI || "";
      voiceStatus.textContent = voiceSelect.options.length > 1 ? `${voiceSelect.options.length - 1} voice(s) available.` : "No installed voice found for this language. The system default may be used.";
    };
    populateVoices();
    if (window.speechSynthesis) window.speechSynthesis.onvoiceschanged = populateVoices;
    autoToggle.addEventListener("change", () => storageSet({ autoSpeakOnSelect: autoToggle.checked }).then(() => setStatus("Settings saved", "ok")).catch((error) => setStatus(error.message, "error")));
    languagePairCard.addEventListener("change", async (event) => {
      if (event.target !== fromSelect && event.target !== toSelect) return;
      const nextFrom = fromSelect.value;
      const nextTo = toSelect.value;
      const sourceChanged = selectedLanguage !== nextFrom;
      selectedLanguage = nextFrom;
      if (sourceChanged) result.speechVoiceURI = "";
      await storageSet({ fromLanguage: nextFrom, toLanguage: nextTo, speechLanguage: nextFrom, ...(sourceChanged ? { speechVoiceURI: "" } : {}) });
      populateVoices();
      setStatus("Language pair saved", "ok");
    });
    voiceSelect.addEventListener("change", () => storageSet({ speechVoiceURI: voiceSelect.value, speechLanguage: selectedLanguage }).then(() => setStatus("Voice saved", "ok")).catch((error) => setStatus(error.message, "error")));
    rateInput.addEventListener("input", () => { rateOutput.textContent = `${Number(rateInput.value).toFixed(1)}x`; });
    rateInput.addEventListener("change", () => storageSet({ speechRate: Number(rateInput.value) }).then(() => setStatus("Reading speed saved", "ok")).catch((error) => setStatus(error.message, "error")));
    preview.addEventListener("click", () => {
      const samples = { en: "Hello! This is a preview of your selected voice.", vi: "Xin chào! Đây là giọng đọc bạn đã chọn.", es: "Hola. Esta es una prueba de voz.", fr: "Bonjour. Ceci est un aperçu de la voix.", de: "Hallo. Dies ist eine Vorschau der Stimme.", it: "Ciao. Questa è un'anteprima della voce.", pt: "Olá. Esta é uma prévia da voz.", ja: "こんにちは。音声のプレビューです。", ko: "안녕하세요. 음성 미리 듣기입니다.", zh: "你好，这是语音预览。", ru: "Здравствуйте. Это предварительное прослушивание голоса.", th: "สวัสดี นี่คือตัวอย่างเสียง", id: "Halo. Ini adalah pratinjau suara." };
      speakText(samples[selectedLanguage] || samples.en, selectedLanguage, voiceSelect.value, rateInput.value);
    });
    categoryList.addEventListener("change", async (event) => {
      if (!event.target.matches(".category-filter")) return;
      const selected = $$(".category-filter:checked", categoryList).map((checkbox) => checkbox.value);
      await storageSet({ targetCategory: selected.length ? selected : [DEFAULT_CATEGORY] });
      currentIndex = 0; // The storage change listener refreshes the active view.
    });
    addForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const name = categoryInput.value.trim();
      if (!name) return;
      const fresh = await getVocabulary();
      if (fresh.categories.some((category) => category.toLocaleLowerCase() === name.toLocaleLowerCase())) { setStatus("Category already exists", "error"); return; }
      await storageSet({ categories: [...fresh.categories, name] });
      setStatus("Category added", "ok");
    });
    categoryList.addEventListener("click", async (event) => {
      const button = event.target.closest('[data-action="delete-category"]');
      if (!button) return;
      const category = button.dataset.category;
      if (!confirm(`Delete category “${category}”? Its words will move to default.`)) return;
      const fresh = await getVocabulary();
      const vocab = fresh.vocab.map((item) => item.category === category ? { ...item, category: DEFAULT_CATEGORY } : item);
      const nextCategories = fresh.categories.filter((item) => item !== category);
      const nextTarget = fresh.targetCategory.filter((item) => item !== category);
      await storageSet({ vocab, categories: nextCategories, targetCategory: nextTarget.length ? nextTarget : [DEFAULT_CATEGORY] });
      currentIndex = 0; setStatus("Category deleted", "ok");
    });
    importInput.addEventListener("change", importVocabulary);
    resetButton.addEventListener("click", async () => {
      const fresh = await getVocabulary();
      if (!fresh.vocab.some((item) => item.mastered)) { setStatus("No mastered words to reset"); return; }
      if (!confirm("Reset mastered status for all words?")) return;
      await storageSet({ vocab: fresh.vocab.map((item) => ({ ...item, mastered: false })) });
      currentIndex = 0; showMeaning = false; revealedCard = null; setStatus("Learning progress reset", "ok");
    });
    clearButton.addEventListener("click", async () => {
      const { vocab } = await getVocabulary();
      if (!vocab.length) { setStatus("There are no words to clear"); return; }
      if (!confirm(`Delete all ${vocab.length} saved words? This cannot be undone. Export a backup first if needed.`)) return;
      await storageSet({ vocab: [] }); currentIndex = 0; revealedCard = null; setStatus("All vocabulary cleared", "ok");
    });
  } catch (error) {
    showEmpty(container, "Could not load settings", error.message, "⚠️");
  }
}

async function exportVocabulary() {
  try {
    const { vocab } = await getVocabulary();
    if (!vocab.length) { setStatus("No vocabulary to export", "error"); return; }
    const blob = new Blob([JSON.stringify(vocab, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = makeElement("a"); anchor.href = url; anchor.download = `vocab-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(anchor); anchor.click(); anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setStatus(`${vocab.length} words exported`, "ok");
  } catch (error) { setStatus(error.message, "error"); }
}

async function importVocabulary(event) {
  const input = event.target;
  const file = input.files?.[0];
  if (!file) return;
  input.value = "";
  if (file.size > MAX_IMPORT_BYTES) { setStatus("File is too large (maximum 2 MB)", "error"); return; }
  try {
    const parsed = JSON.parse(await file.text());
    if (!Array.isArray(parsed)) throw new Error("The JSON root must be an array of vocabulary entries.");
    if (parsed.length > 10000) throw new Error("The file contains too many entries (maximum 10,000).");
    const imported = parsed.map((entry, index) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error(`Entry ${index + 1} is not an object.`);
      if (typeof entry.word !== "string" || !entry.word.trim()) throw new Error(`Entry ${index + 1} has no valid word.`);
      for (const field of ["meaning", "pos", "ipa", "category", "id", "time", "sourceLanguage", "targetLanguage"]) if (entry[field] !== undefined && typeof entry[field] !== "string") throw new Error(`Entry ${index + 1}: ${field} must be text.`);
      if (entry.mastered !== undefined && typeof entry.mastered !== "boolean") throw new Error(`Entry ${index + 1}: mastered must be true or false.`);
      return normalizeEntry(entry, index);
    });
    const fresh = await getVocabulary();
    const merged = [...fresh.vocab];
    const findIndex = (item) => merged.findIndex((existing) => existing.id === item.id || (existing.word.toLocaleLowerCase() === item.word.toLocaleLowerCase() && existing.category === item.category && (existing.sourceLanguage || "en") === (item.sourceLanguage || "en") && (existing.targetLanguage || "vi") === (item.targetLanguage || "vi")));
    imported.forEach((item) => { const index = findIndex(item); if (index >= 0) merged[index] = { ...merged[index], ...item }; else merged.push(item); });
    const categories = [...new Set([...fresh.categories, ...imported.map((item) => item.category)])];
    await storageSet({ vocab: merged, categories });
    setStatus(`${imported.length} entries imported`, "ok");
  } catch (error) {
    setStatus(`Import failed: ${error.message}`, "error");
  }
}

async function handleListAction(action, id, form) {
  const fresh = await getVocabulary();
  const index = fresh.vocab.findIndex((item) => item.id === id);
  if (index < 0) { setStatus("This word no longer exists", "error"); await renderList(); return; }
  if (action === "toggle-mastered") {
    fresh.vocab[index].mastered = !fresh.vocab[index].mastered;
    await storageSet({ vocab: fresh.vocab });
  } else if (action === "delete-word") {
    if (!confirm(`Delete “${fresh.vocab[index].word}”?`)) return;
    fresh.vocab.splice(index, 1);
    await storageSet({ vocab: fresh.vocab });
  } else if (action === "edit-word") {
    editingId = id; await renderWordRows(); return;
  } else if (action === "save-edit") {
    const data = new FormData(form);
    const word = String(data.get("word") || "").trim();
    const category = String(data.get("category") || "").trim() || DEFAULT_CATEGORY;
    if (!word) { setStatus("Word is required", "error"); return; }
    const duplicate = fresh.vocab.some((item, itemIndex) => itemIndex !== index && item.word.toLocaleLowerCase() === word.toLocaleLowerCase() && item.category.toLocaleLowerCase() === category.toLocaleLowerCase() && (item.sourceLanguage || "en") === (fresh.vocab[index].sourceLanguage || "en") && (item.targetLanguage || "vi") === (fresh.vocab[index].targetLanguage || "vi"));
    if (duplicate) { setStatus("This word already exists in that category", "error"); return; }
    fresh.vocab[index] = { ...fresh.vocab[index], word: word.slice(0, MAX_WORD_LENGTH), meaning: String(data.get("meaning") || "").trim().slice(0, MAX_MEANING_LENGTH), pos: String(data.get("pos") || "").trim().slice(0, 80), ipa: String(data.get("ipa") || "").trim().slice(0, 120), category: category.slice(0, 80) };
    const categories = [...new Set([...fresh.categories, category])];
    await storageSet({ vocab: fresh.vocab, categories });
    editingId = null;
    setStatus("Changes saved", "ok");
  } else if (action === "cancel-edit") {
    editingId = null;
  }
  await renderList(); await renderStats();
}

function showView(view) {
  currentView = view;
  for (const name of ["list", "flash", "settings"]) {
    const section = $(`#${name}View`);
    const tab = $(`#tab${name[0].toUpperCase()}${name.slice(1)}`);
    section.hidden = name !== view;
    tab.classList.toggle("active", name === view);
    tab.setAttribute("aria-selected", String(name === view));
  }
  if (view === "list") renderList();
  if (view === "flash") renderFlashcard();
  if (view === "settings") renderSettings();
}

$("#tabList").addEventListener("click", () => showView("list"));
$("#tabFlash").addEventListener("click", () => showView("flash"));
$("#tabSettings").addEventListener("click", () => showView("settings"));

$("#listView").addEventListener("click", async (event) => {
  // The edit form itself also has data-action="save-edit". Only buttons
  // should be treated as click actions, otherwise input clicks rerender the form.
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  try {
    const action = button.dataset.action;
    if (action === "save-edit-button") {
      return; // The form submit handler performs the save exactly once.
    } else if (action === "cancel-edit") {
      editingId = null; await renderWordRows();
    } else {
      await handleListAction(action, button.dataset.id);
    }
  } catch (error) { setStatus(error.message, "error"); }
});

$("#listView").addEventListener("submit", async (event) => {
  if (event.target.matches('[data-action="save-edit"]')) {
    event.preventDefault();
    try { await handleListAction("save-edit", editingId, event.target); }
    catch (error) { setStatus(error.message, "error"); }
  }
});

$("#flashView").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  if (action === "flash-toggle") { showMeaning = !showMeaning; renderFlashcard(); }
  if (action === "flash-next") { if (revealedCard) revealedCard = null; else currentIndex += 1; showMeaning = false; renderFlashcard(); }
  if (action === "flash-known-next") { revealedCard = null; showMeaning = false; renderFlashcard(); }
  if (action === "flash-prev") { currentIndex = Math.max(0, currentIndex - 1); showMeaning = false; renderFlashcard(); }
  if (action === "speak-word") {
    const list = await getVisibleVocabulary(false); const item = list[currentIndex];
    if (item) { const settings = await storageGet({ fromLanguage: "en", speechLanguage: "en", speechVoiceURI: "", speechRate: 0.9 }); speakText(item.word, item.sourceLanguage || settings.fromLanguage || settings.speechLanguage, settings.speechVoiceURI, settings.speechRate); }
  }
  if (action === "flash-mastered") {
    const list = await getVisibleVocabulary(false); const item = list[currentIndex];
    if (!item) return;
    revealedCard = { ...item, mastered: true };
    showMeaning = true;
    const fresh = await getVocabulary(); const target = fresh.vocab.find((entry) => entry.id === item.id);
    if (target) target.mastered = true;
    await storageSet({ vocab: fresh.vocab });
  }
});

$("#settingsView").addEventListener("click", (event) => {
  if (event.target.matches('[data-action="export-json"]')) exportVocabulary();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.vocab || changes.categories || changes.targetCategory) {
    renderStats();
    if (currentView === "list") renderWordRows();
    else if (currentView === "flash") renderFlashcard();
    else if (currentView === "settings" && (changes.categories || changes.targetCategory)) renderSettings();
  }
});

(async function initialize() {
  await renderStats();
  await renderList();
})();
