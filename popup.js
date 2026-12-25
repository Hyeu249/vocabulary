let currentIndex = 0;
let searchKeyword = "";

function getData(cb, targetCateOnly) {
  chrome.storage.local.get(["vocab", "targetCategory"], (res) => {
    let vocab = res.vocab || [];
    const targetCategory = res.targetCategory || ["default"];
    if (targetCateOnly) {
      vocab = vocab.filter((v) => targetCategory.includes(v.category));
    }
    cb(vocab);
  });
}

function renderList() {
  getData((list) => {
    const container = document.getElementById("listView");

    // filter search
    const filteredList = list.filter((v) => {
      const keyword = searchKeyword.toLowerCase();

      return (
        v.word?.toLowerCase().includes(keyword) ||
        v.meaning?.toLowerCase().includes(keyword) ||
        v.pos?.toLowerCase().includes(keyword) ||
        v.category?.toLowerCase().includes(keyword)
      );
    });

    if (list.length === 0) {
      container.innerHTML = "<p>No words yet</p>";
      return;
    }

    container.innerHTML = `
      <div style="margin-bottom:12px;">
        <input
          id="searchInput"
          placeholder="Search word..."
          value="${searchKeyword}"
          style="
            width:100%;
            padding:8px 10px;
            border:1px solid #ddd;
            border-radius:8px;
            outline:none;
            box-sizing:border-box;
          "
        />
      </div>

      ${
        filteredList.length === 0
          ? "<p>No matching words</p>"
          : filteredList
              .map(
                (v) => `
<div class="item" style="
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:10px;
  margin-bottom:8px;
">

  <div style="flex:1; min-width:0;">
    <div style="display:flex; align-items:center; gap:6px;">
      <b>${v.word}</b>
      <i style="color:#666;">(${v.pos || ""})</i>

      <span style="
        font-size:10px;
        background:#eee;
        padding:2px 6px;
        border-radius:6px;
        color:#333;
      ">
        ${
          (v.category || "default").length > 5
            ? (v.category || "default").slice(0, 5) + "..."
            : v.category || "default"
        }
      </span>
    </div>

    <small style="display:block; color:#555; margin-top:2px;">
      ${v.meaning || ""}
    </small>
  </div>

  <div 
    class="mastered-class"
    data-id="${v.id}"
    style="cursor:pointer;font-size:10px;user-select:none;"
  >
      ${v.mastered ? "\u2B50" : "\u2606"}

  </div>

  <button class="del" data-id="${v.id}"
    style="
      cursor:pointer;
      background:red;
      color:white;
      border:none;
      padding:4px 6px;
      border-radius:4px;
      flex-shrink:0;
    ">
    Delete
  </button>
</div>
              `,
              )
              .join("")
      }
    `;

    // search listener
    document.getElementById("searchInput").oninput = (e) => {
      searchKeyword = e.target.value;
      renderList();
    };

    document.querySelectorAll(".mastered-class").forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.id;

        getData((list) => {
          const newList = list.map((v) => {
            if (v.id === id) v.mastered = !v.mastered;
            return v;
          });

          chrome.storage.local.set({ vocab: newList }, renderList);
        });
      };
    });

    document.querySelectorAll(".del").forEach((btn) => {
      btn.onclick = () => {
        const ok = confirm("Bạn có chắc muốn xoá mục này không?");
        if (!ok) return;

        const id = btn.dataset.id;

        getData((list) => {
          const newList = list.filter((v) => v.id !== id);
          chrome.storage.local.set({ vocab: newList }, renderList);
        });
      };
    });
  }, true);
}

let showMeaning = false;

function renderFlashcard() {
  getData((list) => {
    const container = document.getElementById("flashView");
    const filteredList = list.filter((v) => !v.mastered);

    if (filteredList.length == 0) {
      container.innerHTML = "<p>No words</p>";
      return;
    }

    const item = filteredList[currentIndex % filteredList.length];

    container.innerHTML = `
  <div class="card" style="position:relative;">
  <div
    style="display:flex;
      flex-direction:row;
      align-items:center;
      position:absolute;
      top:10px;
      right:20px;
      cursor:pointer;
      user-select:none;
      gap:10px;
      height:25px;"
  >
    <div
        id="resetBtn" 
        style="font-size:20px;"
    >
      ${"\u{1F504}"}
    </div>
    <div
        data-id="${item.id}"
        id="starBtn"
        style="font-size:20px;"
    >
      ${showMeaning ? "\u2B50" : "\u2606"}
    </div>
  </div>
    <!-- ⭐ STAR BUTTON -->

    <h2>${item.word}</h2>
    <p>${item.pos || ""}</p>
    <p
      style="position:absolute;
        top:10px;
        left:10px;
        cursor:pointer;
        user-select:none;"
    >${currentIndex + 1} / ${filteredList.length}</p>

    <hr/>

    <p id="meaning">
      ${showMeaning ? item.meaning || "" : "**********"}
    </p>

    <div style="margin-top:10px;user-select:none;">
      <button id="prev"><</button>
      <button id="toggle">Show/hide</button>
      <button id="next">></button>
    </div>
  </div>
`;

    document.getElementById("resetBtn").onclick = (e) => {
      getData((list) => {
        const ok = confirm(
          "Bạn có chắc muốn reset star của tất cả từ vựng này không?",
        );
        if (!ok) return;

        const btn = e.target;

        const newList = list.map((v) => {
          v.mastered = false;
          return v;
        });

        chrome.storage.local.set({ vocab: newList }, () => {
          renderFlashcard();
        });
      });
    };
    document.getElementById("starBtn").onclick = (e) => {
      getData((list) => {
        if (!showMeaning) {
          showMeaning = true;
          renderFlashcard();
          return;
        }
        const btn = e.target;
        const id = btn.dataset.id;

        const newList = list.map((v) => {
          if (v.id === id) {
            showMeaning = false;
            v.mastered = !v.mastered;
          }
          return v;
        });

        chrome.storage.local.set({ vocab: newList }, () => {
          renderFlashcard();
        });
      });
    };

    document.getElementById("prev").onclick = () => {
      if (currentIndex == 0) return;
      currentIndex--;
      showMeaning = false;
      renderFlashcard();
    };

    document.getElementById("next").onclick = () => {
      if (currentIndex > filteredList.length - 2) return;

      currentIndex++;
      showMeaning = false;
      renderFlashcard();
    };

    document.getElementById("toggle").onclick = () => {
      showMeaning = !showMeaning;
      renderFlashcard();
    };
  }, true);
}

// Tabs
document.getElementById("tabList").onclick = () => {
  document.getElementById("listView").style.display = "block";
  document.getElementById("flashView").style.display = "none";

  document.getElementById("tabList").classList.add("active");
  document.getElementById("tabFlash").classList.remove("active");

  renderList();
};

document.getElementById("tabFlash").onclick = () => {
  document.getElementById("listView").style.display = "none";
  document.getElementById("flashView").style.display = "block";

  document.getElementById("tabFlash").classList.add("active");
  document.getElementById("tabList").classList.remove("active");

  renderFlashcard();
};

// init
document.addEventListener("DOMContentLoaded", () => {
  renderList();
});

function showView(view) {
  document.getElementById("listView").style.display = "none";
  document.getElementById("flashView").style.display = "none";
  document.getElementById("settingsView").style.display = "none";

  document.getElementById("tabList").classList.remove("active");
  document.getElementById("tabFlash").classList.remove("active");
  document.getElementById("tabSettings").classList.remove("active");

  if (view === "list") {
    document.getElementById("listView").style.display = "block";
    document.getElementById("tabList").classList.add("active");
    renderList();
  }

  if (view === "flash") {
    document.getElementById("flashView").style.display = "block";
    document.getElementById("tabFlash").classList.add("active");
    renderFlashcard();
  }

  if (view === "settings") {
    document.getElementById("settingsView").style.display = "block";
    document.getElementById("tabSettings").classList.add("active");
    renderSettings();
  }
}

document.getElementById("tabList").onclick = () => showView("list");
document.getElementById("tabFlash").onclick = () => showView("flash");
document.getElementById("tabSettings").onclick = () => showView("settings");

// ===============================
// CLEAN SETTINGS UI (REFRACTORED)
// ===============================

// ===============================
// CLEAN SETTINGS UI (SIMPLIFIED)
// ===============================

function renderSettings() {
  const container = document.getElementById("settingsView");

  chrome.storage.local.get(
    [
      "categories",
      "targetCategory",
      "autoSpeakOnSelect",
      "speechVoiceURI",
      "speechLanguage",
      "speechRate",
    ],
    (res) => {
      const categories = res.categories || ["default"];
      const targetCategory = res.targetCategory || ["default"];
      const autoSpeakOnSelect = res.autoSpeakOnSelect === true;
      const speechVoiceURI = res.speechVoiceURI || "";
      const speechLanguage = res.speechLanguage || "en";
      let speechRate = Number.isFinite(Number(res.speechRate))
        ? Math.min(2, Math.max(0.5, Number(res.speechRate)))
        : 0.9;

      container.innerHTML = `
      <div class="settings">
        <!-- AUTOMATIC PRONUNCIATION -->
        <div class="card">
          <h3>Pronunciation</h3>
          <label style="display:flex; align-items:center; justify-content:space-between; gap:12px; cursor:pointer;">
            <span>
              <strong>Auto-play when selecting text</strong>
              <small style="display:block; color:#666; margin-top:4px;">Automatically pronounce highlighted text using your device voice.</small>
            </span>
            <input id="autoSpeakOnSelect" type="checkbox" ${autoSpeakOnSelect ? "checked" : ""} style="width:18px; height:18px; flex-shrink:0; cursor:pointer;" />
          </label>
          <div style="margin-top:14px; text-align:left;">
            <label for="speechLanguageSelect" style="display:block; font-weight:600; margin-bottom:6px;">Language</label>
            <select id="speechLanguageSelect" style="width:100%; padding:9px; border:1px solid #ddd; border-radius:8px; background:#fff; margin-bottom:10px;"></select>
            <label for="speechRate" style="display:flex; justify-content:space-between; font-weight:600; margin:12px 0 6px;">
              <span>Reading speed</span>
              <output id="speechRateValue">${speechRate.toFixed(1)}x</output>
            </label>
            <input id="speechRate" type="range" min="0.5" max="2" step="0.1" value="${speechRate}" style="width:100%; accent-color:#6d4aff;" />
            <small style="display:block; color:#666; margin:2px 0 12px;">0.5x (slow) – 2.0x (fast)</small>
            <label for="speechVoiceSelect" style="display:block; font-weight:600; margin-bottom:6px;">Voice</label>
            <select id="speechVoiceSelect" style="width:100%; padding:9px; border:1px solid #ddd; border-radius:8px; background:#fff;">
              <option value="">System default voice</option>
            </select>
            <button id="previewVoice" type="button" style="margin-top:8px; padding:8px 12px; border:1px solid #ddd; border-radius:8px; background:#f5f1ff; color:#6035c7; cursor:pointer;">Preview voice</button>
            <small id="voiceStatus" style="display:block; color:#666; margin-top:6px;">Uses voices installed on your device.</small>
          </div>
        </div>

        <!-- CREATE CATEGORY -->
        <div class="card">
          <h3>Create Category</h3>
          <div style="display:flex; gap:8px; margin-top:8px;">
            <input id="newCat" placeholder="New category..."
              style="flex:1; padding:8px; border:1px solid #ddd; border-radius:8px;" />
            <button id="addCat" 
              style="padding:8px 12px; border:none; border-radius:8px; background:#4f46e5; color:white; cursor:pointer;">
              Add
            </button>
          </div>
        </div>

        <!-- CATEGORY LIST (SELECTABLE) -->
        <div class="card">
          <h3>Categories</h3>
          <ul class="cat-list">
            ${categories
              .map((c) => {
                const checked = targetCategory.includes(c) ? "checked" : "";
                return `
                  <li class="cat-item">
                    <label style="display:flex; align-items:center; gap:8px; flex:1; cursor:pointer;">
                      <input type="checkbox" class="catSelect" value="${c}" ${checked} />
                      <span class="cat-name">${c}</span>
                    </label>

                    <button class="delCat" data-cat="${c}" ${c === "default" ? "disabled" : ""}>
                      Delete
                    </button>
                  </li>
                `;
              })
              .join("")}
          </ul>
        </div>

        <!-- CLEAR -->
        <div class="card">
          <button id="clearAll" class="danger-btn">
            Clear all words
          </button>
        </div>

        <div class="card">
            <button id="exportJson" class="danger-btn" style="background:#2563eb;">
                Export vocab (.json)
            </button>
        </div>

        <div class="card">
        <input type="file" id="importJson" accept=".json" />
        </div>

      </div>
    `;

      // Lưu tuỳ chọn tự động phát âm ngay khi thay đổi.
      document.getElementById("autoSpeakOnSelect").onchange = (e) => {
        chrome.storage.local.set({ autoSpeakOnSelect: e.target.checked });
      };

      // Chọn ngôn ngữ trước, sau đó chỉ hiển thị các giọng thuộc ngôn ngữ đó.
      const languageSelect = document.getElementById("speechLanguageSelect");
      const voiceSelect = document.getElementById("speechVoiceSelect");
      const voiceStatus = document.getElementById("voiceStatus");
      const speechRateInput = document.getElementById("speechRate");
      const speechRateValue = document.getElementById("speechRateValue");
      speechRateInput.oninput = () => {
        const rate = Number(speechRateInput.value);
        speechRate = rate;
        speechRateValue.textContent = `${rate.toFixed(1)}x`;
        chrome.storage.local.set({ speechRate: rate });
      };
      let availableVoices = [];
      let selectedLanguage = speechLanguage;

      const languageNames = (() => {
        try {
          return new Intl.DisplayNames(["en"], { type: "language" });
        } catch (_) {
          return null;
        }
      })();
      const languageLabel = (code) => languageNames?.of(code) || code;
      const languageMatches = (voice, language) =>
        voice.lang.toLowerCase() === language.toLowerCase() ||
        voice.lang.toLowerCase().startsWith(`${language.toLowerCase()}-`);

      const populateVoiceOptions = () => {
        const matching = availableVoices.filter((voice) =>
          languageMatches(voice, selectedLanguage),
        );
        voiceSelect.innerHTML =
          '<option value="">System default for this language</option>';
        matching
          .slice()
          .sort((a, b) => a.name.localeCompare(b.name))
          .forEach((voice) => {
            const option = document.createElement("option");
            option.value = voice.voiceURI;
            option.textContent = `${voice.name} (${voice.lang})${voice.default ? " — default" : ""}`;
            voiceSelect.appendChild(option);
          });

        const savedVoice = matching.find(
          (voice) => voice.voiceURI === speechVoiceURI,
        );
        voiceSelect.value = savedVoice ? savedVoice.voiceURI : "";
        voiceStatus.textContent = matching.length
          ? `${matching.length} voice(s) available for ${languageLabel(selectedLanguage)}.`
          : `No installed voices found for ${languageLabel(selectedLanguage)}. Add one in your device's speech settings.`;
      };

      const populateVoices = () => {
        if (!window.speechSynthesis) {
          voiceStatus.textContent =
            "Speech synthesis is not supported by this browser.";
          return;
        }
        availableVoices = window.speechSynthesis.getVoices();
        const languages = [
          ...new Set(
            availableVoices
              .map((voice) => {
                const parts = voice.lang.toLowerCase().split("-");
                return parts[0];
              })
              .filter(Boolean),
          ),
        ];
        if (!languages.includes("en")) languages.unshift("en");
        if (!languages.includes(selectedLanguage))
          selectedLanguage = languages.includes("en")
            ? "en"
            : languages[0] || "en";

        languageSelect.innerHTML = "";
        languages.sort((a, b) =>
          a === "en"
            ? -1
            : b === "en"
              ? 1
              : languageLabel(a).localeCompare(languageLabel(b)),
        );
        languages.forEach((language) => {
          const option = document.createElement("option");
          option.value = language;
          option.textContent = `${languageLabel(language)} (${language})`;
          languageSelect.appendChild(option);
        });
        languageSelect.value = selectedLanguage;
        populateVoiceOptions();
      };

      populateVoices();
      if (window.speechSynthesis)
        window.speechSynthesis.onvoiceschanged = populateVoices;

      languageSelect.onchange = () => {
        selectedLanguage = languageSelect.value;
        chrome.storage.local.set({
          speechLanguage: selectedLanguage,
          speechVoiceURI: "",
        });
        populateVoiceOptions();
      };

      voiceSelect.onchange = () => {
        chrome.storage.local.set({
          speechVoiceURI: voiceSelect.value,
          speechLanguage: selectedLanguage,
        });
      };

      document.getElementById("previewVoice").onclick = () => {
        if (
          !("speechSynthesis" in window) ||
          !("SpeechSynthesisUtterance" in window)
        ) {
          voiceStatus.textContent =
            "Speech synthesis is not supported by this browser.";
          return;
        }
        window.speechSynthesis.cancel();
        const samples = {
          en: "Hello! This is a preview of your selected English voice.",
          vi: "Xin chào! Đây là giọng đọc bạn đã chọn.",
          fr: "Bonjour ! Voici un aperçu de la voix sélectionnée.",
          de: "Hallo! Dies ist eine Vorschau der ausgewählten Stimme.",
          es: "¡Hola! Esta es una prueba de la voz seleccionada.",
          ja: "こんにちは。選択した音声のプレビューです。",
          zh: "你好，这是所选语音的试听。",
          ko: "안녕하세요. 선택한 음성 미리 듣기입니다.",
        };
        const utterance = new SpeechSynthesisUtterance(
          samples[selectedLanguage] || "Hello! This is a voice preview.",
        );
        const selectedVoice = availableVoices.find(
          (voice) => voice.voiceURI === voiceSelect.value,
        );
        const fallbackVoice = availableVoices.find((voice) =>
          languageMatches(voice, selectedLanguage),
        );
        const voice = selectedVoice || fallbackVoice;
        utterance.lang = voice?.lang || selectedLanguage;
        if (voice) utterance.voice = voice;
        utterance.rate = speechRate;
        utterance.onstart = () => {
          voiceStatus.textContent = "Playing voice preview…";
        };
        utterance.onend = () => {
          voiceStatus.textContent = "Preview finished.";
        };
        utterance.onerror = () => {
          voiceStatus.textContent = "Could not play this voice.";
        };
        window.speechSynthesis.speak(utterance);
      };

      document.getElementById("importJson").onchange = (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();

        reader.onload = (event) => {
          try {
            const imported = JSON.parse(event.target.result);

            if (!Array.isArray(imported)) {
              alert("Invalid JSON format");
              return;
            }

            chrome.storage.local.get(["categories"], (res) => {
              const categories = res.categories || ["default"];
              const newCategories = getAllCategories(imported);

              function getAllCategories(arr) {
                return [
                  ...new Set(
                    arr
                      .map((item) => item.category) // Lấy ra tất cả các category
                      .filter((category) => category !== undefined), // Lọc bỏ những item không có trường category (như phần tử đầu tiên)
                  ),
                ];
              }

              chrome.storage.local.set({
                categories: [...new Set([...categories, ...newCategories])],
              });
            });

            chrome.storage.local.get(["vocab"], (res) => {
              const current = res.vocab || [];

              // merge theo id (tránh trùng)
              const map = new Map();

              current.forEach((v) => map.set(v.id, v));

              imported.forEach((v) => {
                if (!v.id) v.id = crypto.randomUUID(); // fallback
                map.set(v.id, v);
              });

              const merged = Array.from(map.values());

              chrome.storage.local.set({ vocab: merged }, () => {
                alert("Import success!");
                renderSettings();
              });
            });
          } catch (err) {
            alert("Invalid JSON file");
          }
        };

        reader.readAsText(file);
      };

      document.getElementById("exportJson").onclick = () => {
        chrome.storage.local.get(["vocab"], (res) => {
          const vocab = res.vocab || [];

          if (vocab.length === 0) {
            alert("No vocab to export");
            return;
          }

          const json = JSON.stringify(vocab, null, 2);

          const blob = new Blob([json], { type: "application/json" });
          const url = URL.createObjectURL(blob);

          const a = document.createElement("a");
          a.href = url;
          a.download = "vocab.json";
          a.click();

          URL.revokeObjectURL(url);
        });
      };

      // =====================
      // ADD CATEGORY
      // =====================
      document.getElementById("addCat").onclick = () => {
        const input = document.getElementById("newCat");
        const val = input.value.trim();
        if (!val) return;

        if (categories.includes(val)) {
          alert("Category already exists");
          return;
        }

        chrome.storage.local.set(
          { categories: [...categories, val] },
          renderSettings,
        );
      };

      // =====================
      // DELETE CATEGORY
      // =====================
      document.querySelectorAll(".delCat").forEach((btn) => {
        btn.onclick = () => {
          const cat = btn.dataset.cat;
          if (cat === "default") return;

          chrome.storage.local.get(["vocab"], (res) => {
            let vocab = res.vocab || [];

            vocab = vocab.map((v) =>
              v.category === cat ? { ...v, category: "default" } : v,
            );

            const newCats = categories.filter((c) => c !== cat);

            chrome.storage.local.set(
              { categories: newCats, vocab },
              renderSettings,
            );
          });
        };
      });

      // =====================
      // CATEGORY SELECT (FILTER)
      // =====================
      document.querySelectorAll(".catSelect").forEach((cb) => {
        cb.onchange = () => {
          const checked = Array.from(
            document.querySelectorAll(".catSelect:checked"),
          ).map((el) => el.value);

          chrome.storage.local.set({
            targetCategory: checked.length ? checked : ["default"],
          });
        };
      });

      // =====================
      // CLEAR ALL
      // =====================
      document.getElementById("clearAll").onclick = () => {
        const ok = confirm("Bạn có chắc muốn xoá tất cả từ vựng này không?");
        if (!ok) return;
        chrome.storage.local.set({ vocab: [] }, renderSettings);
      };
    },
  );
}

// ===============================
// SIMPLE STYLES (inject once)
// ===============================

if (!document.getElementById("settingsStyle")) {
  const style = document.createElement("style");
  style.id = "settingsStyle";
  style.innerHTML = `
    .settings { max-width: 420px; margin: 0 auto; font-family: Arial; }
    .card { background: #fff; padding: 12px; border-radius: 12px; margin-bottom: 12px; box-shadow: 0 2px 8px rgba(0,0,0,0.05); }

    .cat-list { list-style:none; padding:0; margin:0; }
    .cat-item { display:flex; justify-content:space-between; align-items:center; padding:6px 8px; background:#f9fafb; border-radius:8px; margin-bottom:6px; }
    .cat-name { font-weight:500; }

    button { transition:0.2s; }
    button:hover { opacity:0.85; }

    .danger-btn { width:100%; padding:10px; border:none; border-radius:8px; background:#ef4444; color:white; cursor:pointer; }
    .delCat { background:#ef4444; border:none; color:white; padding:4px 8px; border-radius:6px; cursor:pointer; }
    .delCat:disabled { background:#ccc; cursor:not-allowed; }
  `;
  document.head.appendChild(style);
}
