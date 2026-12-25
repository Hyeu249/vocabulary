const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const root = path.resolve(__dirname, '..');

function createBackgroundHarness() {
  let messageListener;
  const data = {};
  const chrome = {
    runtime: {
      lastError: undefined,
      onMessage: { addListener(listener) { messageListener = listener; } },
    },
    storage: {
      local: {
        get(defaults, callback) { callback({ ...structuredClone(defaults), ...structuredClone(data) }); },
        set(values, callback) { Object.assign(data, structuredClone(values)); callback?.(); },
      },
    },
  };
  const source = fs.readFileSync(path.join(root, 'background.js'), 'utf8');
  vm.runInNewContext(source, { chrome, crypto: webcrypto, Date, Math, Promise, String, Boolean });
  return {
    data,
    send(message) {
      return new Promise((resolve) => {
        const keepAlive = messageListener(message, {}, resolve);
        if (keepAlive === false) resolve(undefined);
      });
    },
  };
}

test('Manifest references existing extension entry points', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(fs.existsSync(path.join(root, manifest.background.service_worker)));
  assert.ok(fs.existsSync(path.join(root, manifest.action.default_popup)));
  for (const script of manifest.content_scripts.flatMap((entry) => entry.js)) {
    assert.ok(fs.existsSync(path.join(root, script)), `${script} should exist`);
  }
});

test('Popup uses external assets and does not contain inline scripts', () => {
  const html = fs.readFileSync(path.join(root, 'popup.html'), 'utf8');
  assert.match(html, /href="popup\.css"/);
  assert.match(html, /src="popup\.js"/);
  assert.doesNotMatch(html, /<script\s*>/i);
});

test('User-controlled vocabulary is not rendered through HTML injection sinks', () => {
  const popup = fs.readFileSync(path.join(root, 'popup.js'), 'utf8');
  const content = fs.readFileSync(path.join(root, 'content.js'), 'utf8');
  assert.doesNotMatch(popup + content, /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML\s*\(/);
});

test('Background saves a valid word and registers its category', async () => {
  const harness = createBackgroundHarness();
  const result = await harness.send({ type: 'SAVE_WORD', text: '  resilient  ', meaning: 'Able to recover', pos: 'adjective', category: 'Work' });
  assert.equal(result.ok, true);
  assert.equal(harness.data.vocab.length, 1);
  assert.equal(harness.data.vocab[0].word, 'resilient');
  assert.equal(harness.data.vocab[0].category, 'Work');
  assert.ok(harness.data.categories.includes('Work'));
});

test('Background updates a duplicate in the same category and preserves mastered status', async () => {
  const harness = createBackgroundHarness();
  await harness.send({ type: 'SAVE_WORD', text: 'Focus', meaning: 'First', category: 'Study' });
  const originalId = harness.data.vocab[0].id;
  harness.data.vocab[0].mastered = true;
  const result = await harness.send({ type: 'SAVE_WORD', text: ' focus ', meaning: 'Updated', category: 'Study' });
  assert.equal(result.ok, true);
  assert.equal(result.updated, true);
  assert.equal(harness.data.vocab.length, 1);
  assert.equal(harness.data.vocab[0].id, originalId);
  assert.equal(harness.data.vocab[0].meaning, 'Updated');
  assert.equal(harness.data.vocab[0].mastered, true);
});

test('Background rejects invalid messages without changing storage', async () => {
  const harness = createBackgroundHarness();
  const result = await harness.send({ type: 'SAVE_WORD', text: { html: '<script>' } });
  assert.equal(result.ok, false);
  assert.equal(harness.data.vocab, undefined);
});

test('Background serializes concurrent saves without losing entries', async () => {
  const harness = createBackgroundHarness();
  const results = await Promise.all([
    harness.send({ type: 'SAVE_WORD', text: 'alpha', category: 'default' }),
    harness.send({ type: 'SAVE_WORD', text: 'beta', category: 'default' }),
    harness.send({ type: 'SAVE_WORD', text: 'gamma', category: 'default' }),
  ]);
  assert.ok(results.every((result) => result.ok));
  assert.deepEqual(harness.data.vocab.map((item) => item.word).sort(), ['alpha', 'beta', 'gamma']);
});

test('Dashboard statistics are scoped to selected categories', () => {
  const popup = fs.readFileSync(path.join(root, 'popup.js'), 'utf8');
  assert.match(popup, /const selectedVocabulary = vocab\.filter\(\(item\) => targetCategory\.includes\(item\.category\)\)/);
  assert.match(popup, /selectedVocabulary\.filter\(\(item\) => item\.mastered\)/);
  assert.match(popup, /selectedVocabulary\.filter\(\(item\) => !item\.mastered\)/);
});

test('I know this reveals the meaning, marks the word mastered, then becomes Next', () => {
  const popup = fs.readFileSync(path.join(root, 'popup.js'), 'utf8');
  assert.match(popup, /showMeaning = true;[\s\S]*?target\.mastered = true/);
  assert.match(popup, /revealedCard\?\.id === item\.id \? "Next →"/);
  assert.match(popup, /action === "flash-known-next"/);
});

test('Clicking edit form fields does not trigger list actions or rerender', () => {
  const popup = fs.readFileSync(path.join(root, 'popup.js'), 'utf8');
  assert.match(popup, /\$\("#listView"\)\.addEventListener\(["']click["'],\s*async\s*\(event\)\s*=>\s*\{\s*\/\/[\s\S]*?const button = event\.target\.closest\(["']button\[data-action\]["']\)/);
});


test('Edit Save changes button submits the form instead of acting as a plain button', () => {
  const popup = fs.readFileSync(path.join(root, 'popup.js'), 'utf8');
  assert.match(popup, /button\.type = action === "save-edit-button" \? "submit" : "button"/);
  assert.match(popup, /addEventListener\(["']submit["'],\s*async\s*\(event\)\s*=>\s*\{[\s\S]*?event\.preventDefault\(\)[\s\S]*?handleListAction\(["']save-edit["'],\s*editingId,\s*event\.target\)/);
});
