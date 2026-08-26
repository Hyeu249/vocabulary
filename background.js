chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "SAVE_WORD") {
    chrome.storage.local.get(["vocab"], (res) => {
      const vocab = res.vocab || [];

      const word = msg.text.toLowerCase();
      const category = msg.category || "default";

      const index = vocab.findIndex(
        (item) =>
          item.word.toLowerCase() === word &&
          (item.category || "default") === category,
      );

      const newItem = {
        id: index !== -1 ? vocab[index].id : crypto.randomUUID(),
        word: msg.text,
        meaning: msg.meaning,
        pos: msg.pos,
        time: new Date().toLocaleString(),
        category,
      };

      if (index !== -1) {
        // 🔁 ghi đè
        vocab[index] = newItem;
      } else {
        // ➕ tạo mới
        vocab.push(newItem);
      }

      chrome.storage.local.set({ vocab });
    });
  }
});
