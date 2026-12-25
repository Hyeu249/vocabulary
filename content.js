let panel = null;
let askIcon = null;
let selectedText = "";

// Tự động đọc đoạn văn bản ngay sau khi người dùng bôi chọn.
function speakSelectedText(text) {
  const textToSpeak = (text || "").trim();
  if (!textToSpeak || !("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) return;

  // Không xếp chồng giọng đọc khi người dùng chọn đoạn mới.
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(textToSpeak);
  utterance.pitch = 1;

  chrome.storage.local.get(["speechVoiceURI", "speechLanguage", "speechRate"], (res) => {
    const speechRate = Number.isFinite(Number(res.speechRate))
      ? Math.min(2, Math.max(0.5, Number(res.speechRate)))
      : 0.9;
    utterance.rate = speechRate;
    const language = res.speechLanguage || "en";
    const voices = window.speechSynthesis.getVoices();
    const matchesLanguage = (voice) => voice.lang.toLowerCase() === language.toLowerCase()
      || voice.lang.toLowerCase().startsWith(`${language.toLowerCase()}-`);
    const savedVoice = voices.find((voice) => voice.voiceURI === (res.speechVoiceURI || "") && matchesLanguage(voice));
    const languageVoice = voices.find(matchesLanguage);
    const voice = savedVoice || languageVoice;
    utterance.lang = voice?.lang || language;
    if (voice) utterance.voice = voice;
    window.speechSynthesis.speak(utterance);
  });
}

function removePanel() {
  if (panel) {
    panel.remove();
    panel = null;
  }
  // Dừng giọng đọc nếu người dùng đóng khung lưu từ.
  if (window.speechSynthesis) window.speechSynthesis.cancel();
}

function removeIcon() {
  if (askIcon) {
    askIcon.remove();
    askIcon = null;
  }
}

document.addEventListener("mouseup", (e) => {
  if (panel?.contains(e.target) || askIcon?.contains(e.target)) return;

  const text = window.getSelection().toString().trim();

  if (!text) {
    removePanel();
    removeIcon();
    return;
  }

  selectedText = text;

  const selection = window.getSelection();
  if (!selection.rangeCount) return;

  const range = selection.getRangeAt(0);
  const rect = range.getBoundingClientRect();

  removeIcon();
  removePanel();

  // Chỉ tự động đọc khi người dùng bật tuỳ chọn trong Settings.
  chrome.storage.local.get(["autoSpeakOnSelect"], (res) => {
    if (res.autoSpeakOnSelect === true) speakSelectedText(selectedText);
  });

  // =========================
  // 🎯 GRAMMARLY STYLE ICON
  // =========================
  askIcon = document.createElement("div");

  askIcon.innerHTML = `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2Z"
        fill="url(#grad)"/>
      <path d="M8 12l2.5 2.5L16 9"
        stroke="white" stroke-width="2.2"
        stroke-linecap="round" stroke-linejoin="round"/>
      <defs>
        <linearGradient id="grad" x1="0" y1="0" x2="24" y2="24">
          <stop stop-color="#00C2FF"/>
          <stop offset="1" stop-color="#7C4DFF"/>
        </linearGradient>
      </defs>
    </svg>
  `;

  askIcon.style.cssText = `
    position: absolute;
    left: ${rect.right + window.scrollX + 8}px;
    top: ${rect.top + window.scrollY}px;

    width: 34px;
    height: 34px;

    display: flex;
    align-items: center;
    justify-content: center;

    background: linear-gradient(135deg, #00C2FF, #7C4DFF);
    border-radius: 10px;

    cursor: pointer;
    z-index: 9999999;

    box-shadow: 0 10px 25px rgba(0,0,0,0.25);
    backdrop-filter: blur(10px);

    transition: transform 0.15s ease, box-shadow 0.15s ease;
  `;

  askIcon.addEventListener("mouseenter", () => {
    askIcon.style.transform = "scale(1.08)";
  });

  askIcon.addEventListener("mouseleave", () => {
    askIcon.style.transform = "scale(1)";
  });

  askIcon.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    showPanel(rect);
  });

  document.body.appendChild(askIcon);
});

// =========================
// 🎯 PANEL (MODERN VERSION)
// =========================
function showPanel(rect) {
  removePanel();

  panel = document.createElement("div");

  panel.style.cssText = `
  position: absolute;
  left: ${rect.right + window.scrollX + 8}px;
  top: ${rect.top + window.scrollY + 42}px;

  width: 240px;

  background: #ffffff;
  border: 1px solid rgba(0,0,0,0.08);

  padding: 10px;
  border-radius: 12px;

  z-index: 9999999;

  display: flex;
  flex-direction: column;
  gap: 8px;

  box-shadow: 0 12px 30px rgba(0,0,0,0.12);
`;

  const makeInput = (placeholder) => {
    const input = document.createElement("input");
    input.placeholder = placeholder;
    input.style.cssText = `
  padding: 8px;
  border-radius: 8px;

  border: 1px solid rgba(0,0,0,0.1);
  outline: none;

  background: #fff;
  color: #111;

  font-size: 13px;
`;

    input.addEventListener("focus", () => {
      input.style.border = "1px solid #7C4DFF";
    });
    return input;
  };

  const meaningInput = makeInput("Meaning...");
  const posInput = makeInput("Type (noun/verb/adj...)");

  const categorySelect = document.createElement("select");
  categorySelect.style.cssText = `
  padding: 8px;
  border-radius: 8px;

  border: 1px solid rgba(0,0,0,0.1);

  background: #fff;
  color: #111;

  font-size: 13px;
  outline: none;
`;

  chrome.storage.local.get(["categories"], (res) => {
    const categories = res.categories || ["default"];
    categories.forEach((c) => {
      const opt = document.createElement("option");
      opt.value = c;
      opt.innerText = c;
      categorySelect.appendChild(opt);
    });
  });

  // Nút nghe thử bằng giọng đọc có sẵn trên thiết bị, không gọi API ngoài.
  const previewBtn = document.createElement("button");
  previewBtn.type = "button";
  previewBtn.innerText = "🔊 Nghe thử";
  previewBtn.style.cssText = `
    padding: 8px;
    border-radius: 8px;
    border: 1px solid rgba(124,77,255,0.35);
    cursor: pointer;
    background: #f5f1ff;
    color: #6035c7;
    font-weight: 600;
    font-size: 13px;
  `;

  const speechStatus = document.createElement("small");
  speechStatus.style.cssText = "color:#666;font-size:11px;text-align:center;min-height:14px;";

  previewBtn.addEventListener("click", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();

    if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
      speechStatus.textContent = "Thiết bị/trình duyệt không hỗ trợ đọc văn bản.";
      return;
    }

    const textToSpeak = selectedText.trim();
    if (!textToSpeak) return;

    // Hủy lượt đọc trước để có thể nghe lại hoặc nghe từ khác ngay.
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(textToSpeak);
    utterance.pitch = 1;

    chrome.storage.local.get(["speechVoiceURI", "speechLanguage", "speechRate"], (res) => {
      const speechRate = Number.isFinite(Number(res.speechRate))
        ? Math.min(2, Math.max(0.5, Number(res.speechRate)))
        : 0.9;
      utterance.rate = speechRate;
      const language = res.speechLanguage || "en";
      const voices = window.speechSynthesis.getVoices();
      const matchesLanguage = (voice) => voice.lang.toLowerCase() === language.toLowerCase()
        || voice.lang.toLowerCase().startsWith(`${language.toLowerCase()}-`);
      const savedVoice = voices.find((voice) => voice.voiceURI === (res.speechVoiceURI || "") && matchesLanguage(voice));
      const languageVoice = voices.find(matchesLanguage);
      const voice = savedVoice || languageVoice;
      utterance.lang = voice?.lang || language;
      if (voice) utterance.voice = voice;
      window.speechSynthesis.speak(utterance);
    });

    utterance.onstart = () => { speechStatus.textContent = "Đang phát âm…"; };
    utterance.onend = () => { speechStatus.textContent = ""; };
    utterance.onerror = (event) => {
      speechStatus.textContent = event.error === "canceled" ? "" : "Không thể phát âm trên thiết bị này.";
    };

  });

  const btn = document.createElement("button");
  btn.innerText = "Save";

  btn.style.cssText = `
  padding: 8px;
  border-radius: 8px;
  border: none;
  cursor: pointer;

  background: linear-gradient(135deg, #00C2FF, #7C4DFF);
  color: white;

  font-weight: 600;
  font-size: 13px;

  transition: transform 0.15s ease, box-shadow 0.15s ease;

  box-shadow: 0 6px 14px rgba(124,77,255,0.25);
`;

  btn.addEventListener("mouseenter", () => {
    btn.style.transform = "scale(1.02)";
    btn.style.boxShadow = "0 8px 18px rgba(124,77,255,0.35)";
  });

  btn.addEventListener("mouseleave", () => {
    btn.style.transform = "scale(1)";
    btn.style.boxShadow = "0 6px 14px rgba(124,77,255,0.25)";
  });

  btn.addEventListener("mousedown", (ev) => {
    ev.preventDefault();

    chrome.storage.local.get(["vocab"], (res) => {
      const vocab = res.vocab || [];

      const existsFun = (item) =>
        item.word.toLowerCase() === selectedText.toLowerCase() &&
        (item.category || "default") === (categorySelect.value || "default");

      const exists = vocab.some(existsFun);
      const existsVoca = vocab.find(existsFun);

      if (exists) {
        const ok = confirm(
          `Từ này đã tồn tại trong category này: ${existsVoca.meaning}(${existsVoca.pos}). \nBạn có muốn lưu đè mới không?`,
        );

        if (!ok) return;
      }

      chrome.runtime.sendMessage({
        type: "SAVE_WORD",
        text: selectedText,
        meaning: meaningInput.value || "",
        pos: posInput.value || "",
        category: categorySelect.value || "default",
      });

      removePanel();
      removeIcon();
    });
  });

  panel.appendChild(meaningInput);
  panel.appendChild(posInput);
  panel.appendChild(categorySelect);
  panel.appendChild(previewBtn);
  panel.appendChild(speechStatus);
  panel.appendChild(btn);

  document.body.appendChild(panel);
}
