(() => {
  if (window.__vocabSaverInstalled) return;
  window.__vocabSaverInstalled = true;

  const DEFAULT_CATEGORY = "default";
  let selectedText = "";
  let host = null;
  let shadow = null;
  let iconButton = null;
  let panel = null;
  let selectionRect = null;

  function ensureHost() {
    if (host) return;
    host = document.createElement("div");
    host.id = "vocab-saver-host";
    host.style.cssText = "position:fixed;inset:0;width:0;height:0;z-index:2147483647;pointer-events:none;";
    shadow = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `
      *{box-sizing:border-box;font-family:Arial,sans-serif}
      .vocab-icon{position:fixed;width:36px;height:36px;border:0;border-radius:12px;background:linear-gradient(135deg,#20b8d8,#7055ec);color:white;font-size:18px;font-weight:700;box-shadow:0 7px 20px #17152b38;cursor:pointer;pointer-events:auto;display:grid;place-items:center}
      .vocab-panel{position:fixed;width:min(290px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow:auto;padding:14px;border:1px solid #e8e7f0;border-radius:14px;background:#fff;color:#24243a;box-shadow:0 14px 42px #17152b30;display:grid;gap:9px;pointer-events:auto}
      .vocab-heading{display:flex;justify-content:space-between;align-items:center;font-size:13px;font-weight:700}
      .vocab-close{border:0;background:#f2f2f7;border-radius:7px;width:25px;height:25px;cursor:pointer;color:#555}
      .vocab-selected{font-size:12px;line-height:1.45;color:#50546a;background:#f7f7fc;border-radius:8px;padding:8px;max-height:58px;overflow:auto;overflow-wrap:anywhere}
      .vocab-field{width:100%;min-width:0;padding:9px 10px;border:1px solid #dedee9;border-radius:8px;background:#fff;color:#222;font-size:12px;outline:none}
      .vocab-field:focus{border-color:#7968ef;box-shadow:0 0 0 3px #7968ef20}
      .vocab-actions{display:grid;grid-template-columns:1fr 1fr;gap:7px}
      .vocab-btn{border:0;border-radius:8px;padding:9px 10px;font-size:12px;font-weight:700;cursor:pointer}
      .vocab-save{background:linear-gradient(135deg,#20b8d8,#7055ec);color:#fff;grid-column:1/-1}
      .vocab-listen{background:#f1efff;color:#5e4bd0}
      .vocab-cancel{background:#f3f3f7;color:#56596a}
      .vocab-status{font-size:11px;line-height:1.4;color:#656a7e;min-height:14px}
      @media(prefers-reduced-motion:no-preference){.vocab-icon,.vocab-btn{transition:transform .12s,filter .12s}.vocab-icon:hover,.vocab-btn:hover{filter:brightness(.97);transform:translateY(-1px)}}
    `;
    shadow.append(style);
    (document.documentElement || document.body).append(host);
  }

  function removePanel() {
    if (panel) panel.remove();
    panel = null;
    if (window.speechSynthesis) window.speechSynthesis.cancel();
  }

  function removeIcon() {
    if (iconButton) iconButton.remove();
    iconButton = null;
  }

  function closeTools() {
    removePanel();
    removeIcon();
    selectionRect = null;
  }

  function getSafePosition(rect, panelHeight = 250) {
    const margin = 12;
    const width = Math.min(panelHeight <= 36 ? 36 : 290, window.innerWidth - margin * 2);
    let left = rect.right + 9;
    if (left + 36 > window.innerWidth - margin) left = Math.max(margin, rect.left - 45);
    let top = rect.bottom + 9;
    if (top + panelHeight > window.innerHeight - margin) top = Math.max(margin, rect.top - panelHeight - 9);
    return { left: Math.min(Math.max(margin, left), window.innerWidth - width - margin), top: Math.min(Math.max(margin, top), Math.max(margin, window.innerHeight - margin - panelHeight)) };
  }

  function speak(text, statusElement) {
    if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
      if (statusElement) statusElement.textContent = "Speech is not supported by this browser.";
      return;
    }
    chrome.storage.local.get({ speechVoiceURI: "", speechLanguage: "en", fromLanguage: "en", speechRate: 0.9 }, (settings) => {
      const utterance = new SpeechSynthesisUtterance(text);
      const rate = Number(settings.speechRate);
      utterance.rate = Number.isFinite(rate) ? Math.min(2, Math.max(0.5, rate)) : 0.9;
      const language = settings.fromLanguage || settings.speechLanguage || "en";
      const voices = window.speechSynthesis.getVoices();
      const matches = (voice) => (voice.lang || "").toLowerCase() === language.toLowerCase() || (voice.lang || "").toLowerCase().startsWith(`${language.toLowerCase()}-`);
      const voice = voices.find((item) => item.voiceURI === settings.speechVoiceURI && matches(item)) || voices.find(matches);
      utterance.lang = voice?.lang || language;
      if (voice) utterance.voice = voice;
      if (statusElement) {
        utterance.onstart = () => { statusElement.textContent = "Playing pronunciation…"; };
        utterance.onend = () => { statusElement.textContent = ""; };
        utterance.onerror = (event) => { statusElement.textContent = event.error === "canceled" ? "" : "Could not play this voice."; };
      }
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    });
  }

  function showPanel() {
    removePanel();
    ensureHost();
    const position = getSafePosition(selectionRect, 290);
    panel = document.createElement("section");
    panel.className = "vocab-panel";
    panel.style.left = `${position.left}px`;
    panel.style.top = `${position.top}px`;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Save selected vocabulary");

    const heading = document.createElement("div"); heading.className = "vocab-heading";
    const title = document.createElement("span"); title.textContent = "Save vocabulary";
    const close = document.createElement("button"); close.className = "vocab-close"; close.type = "button"; close.textContent = "×"; close.setAttribute("aria-label", "Close");
    close.addEventListener("click", closeTools);
    heading.append(title, close);
    const selected = document.createElement("div"); selected.className = "vocab-selected"; selected.textContent = selectedText;
    const meaning = document.createElement("input"); meaning.className = "vocab-field"; meaning.placeholder = "Meaning / translation"; meaning.maxLength = 5000; meaning.setAttribute("aria-label", "Meaning");
    const pos = document.createElement("input"); pos.className = "vocab-field"; pos.placeholder = "Part of speech (noun, verb…)"; pos.maxLength = 80; pos.setAttribute("aria-label", "Part of speech");
    const ipa = document.createElement("input"); ipa.className = "vocab-field"; ipa.placeholder = "IPA pronunciation / phiên âm"; ipa.maxLength = 120; ipa.setAttribute("aria-label", "IPA pronunciation");
    const category = document.createElement("select"); category.className = "vocab-field"; category.setAttribute("aria-label", "Category");
    const status = document.createElement("small"); status.className = "vocab-status"; status.setAttribute("role", "status");
    const actions = document.createElement("div"); actions.className = "vocab-actions";
    const listen = document.createElement("button"); listen.className = "vocab-btn vocab-listen"; listen.type = "button"; listen.textContent = "🔊 Listen";
    listen.addEventListener("click", () => speak(selectedText, status));
    const cancel = document.createElement("button"); cancel.className = "vocab-btn vocab-cancel"; cancel.type = "button"; cancel.textContent = "Cancel"; cancel.addEventListener("click", closeTools);
    const save = document.createElement("button"); save.className = "vocab-btn vocab-save"; save.type = "button"; save.textContent = "Save word";
    save.addEventListener("click", () => {
      save.disabled = true;
      save.textContent = "Saving…";
      chrome.storage.local.get({ fromLanguage: "en", toLanguage: "vi" }, (pair) => {
        chrome.runtime.sendMessage({ type: "SAVE_WORD", text: selectedText, meaning: meaning.value, pos: pos.value, ipa: ipa.value, category: category.value || DEFAULT_CATEGORY, sourceLanguage: pair.fromLanguage, targetLanguage: pair.toLanguage }, (response) => {
          if (chrome.runtime.lastError || !response?.ok) {
            status.textContent = chrome.runtime.lastError?.message || response?.error || "Could not save this word.";
            save.disabled = false;
            save.textContent = "Try again";
            return;
          }
          status.textContent = response.updated ? "Existing word updated." : "Word saved successfully.";
          window.setTimeout(closeTools, 500);
        });
      });
    });
    actions.append(listen, cancel);
    panel.append(heading, selected, meaning, pos, ipa, category, actions, save, status);
    shadow.append(panel);

    chrome.storage.local.get({ categories: [DEFAULT_CATEGORY] }, (result) => {
      const categories = Array.isArray(result.categories) ? result.categories.filter((item) => typeof item === "string" && item.trim()) : [];
      const all = [...new Set([DEFAULT_CATEGORY, ...categories])];
      category.replaceChildren();
      all.forEach((name) => { const option = document.createElement("option"); option.value = name; option.textContent = name; category.append(option); });
    });
    status.textContent = "Đang tra nghĩa, loại từ và phiên âm theo cặp ngôn ngữ…";
    chrome.storage.local.get({ fromLanguage: "en", toLanguage: "vi" }, (pair) => {
    chrome.runtime.sendMessage({ type: "LOOKUP_WORD", text: selectedText, fromLanguage: pair.fromLanguage, toLanguage: pair.toLanguage }, (result) => {
      if (!panel || !panel.isConnected) return;
      if (chrome.runtime.lastError || !result?.ok) {
        status.textContent = result?.error || "Không thể tự tra cứu. Bạn có thể nhập các trường thủ công.";
        meaning.focus();
        return;
      }
      if (!meaning.value) meaning.value = result.meaning || "";
      if (!pos.value) pos.value = result.pos || "";
      if (!ipa.value) ipa.value = result.ipa || "";
      const ipaLabel = result.ipa ? (result.accent === "US" ? "IPA Mỹ" : "IPA") : "";
      const completed = [result.meaning && "meaning", result.pos && "part of speech", ipaLabel].filter(Boolean);
      const missingIpaNote = !result.ipa ? " IPA chưa có nguồn phù hợp cho ngôn ngữ From này; bạn có thể nhập thủ công." : "";
      status.textContent = `Đã lấy ${completed.join(", ") || "một phần dữ liệu"}. Meaning sẽ hiển thị theo To; IPA và Voice theo From.${missingIpaNote}`;
      meaning.focus();
    });
    });
  }

  function handleSelection(event) {
    if (host && event.composedPath().includes(host)) return;
    const selection = window.getSelection();
    const text = selection ? selection.toString().trim() : "";
    if (!text) {
      closeTools();
      return;
    }
    if (text.length > 500) { closeTools(); return; }
    const range = selection.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) return;
    selectedText = text;
    selectionRect = rect;
    removePanel();
    removeIcon();
    ensureHost();

    const selectedForSpeech = selectedText;
    chrome.storage.local.get({ autoSpeakOnSelect: false }, (settings) => {
      if (settings.autoSpeakOnSelect === true) speak(selectedForSpeech);
    });

    const position = getSafePosition(rect, 36);
    iconButton = document.createElement("button");
    iconButton.className = "vocab-icon";
    iconButton.type = "button";
    iconButton.textContent = "V";
    iconButton.title = "Save selected word with Vocab Saver";
    iconButton.setAttribute("aria-label", "Save selected vocabulary");
    iconButton.style.left = `${position.left}px`;
    iconButton.style.top = `${position.top}px`;
    iconButton.addEventListener("click", showPanel);
    shadow.append(iconButton);
  }

  document.addEventListener("mouseup", handleSelection, true);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && (panel || iconButton)) closeTools();
  }, true);
  window.addEventListener("scroll", () => { if (iconButton || panel) closeTools(); }, true);
  window.addEventListener("resize", () => { if (iconButton || panel) closeTools(); });
})();
