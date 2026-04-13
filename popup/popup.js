const $ = (s) => document.querySelector(s);

function getActiveTab() {
  return new Promise((resolve) =>
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => resolve(tabs[0]))
  );
}

function storageGet(keys) {
  return new Promise((resolve) => chrome.storage.local.get(keys, (v) => resolve(v || {})));
}
function storageSet(obj) {
  return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
}

async function init() {
  const tab = await getActiveTab();
  let origin = '';
  try { origin = new URL(tab.url).origin; } catch (_) {}
  $('#origin').textContent = origin;

  const { enabledOrigins = [], vocab = {} } = await storageGet(['enabledOrigins', 'vocab']);
  const enabled = origin && enabledOrigins.includes(origin);
  $('#toggle').checked = enabled;
  $('#toggle').disabled = !origin || origin === 'null';

  $('#toggle').addEventListener('change', async (e) => {
    const cur = (await storageGet(['enabledOrigins'])).enabledOrigins || [];
    let next;
    if (e.target.checked) {
      next = cur.includes(origin) ? cur : [...cur, origin];
    } else {
      next = cur.filter((o) => o !== origin);
    }
    await storageSet({ enabledOrigins: next });
    // reload the tab so content script re-reads state immediately
    // (not strictly needed; content.js listens to storage changes)
  });

  // stats
  let groups = 0, words = 0;
  for (const k of Object.keys(vocab)) {
    groups++;
    words += (vocab[k] || []).length;
  }
  $('#stats').textContent = `${groups} groups · ${words} words`;

  $('#exportMd').addEventListener('click', () => exportAs('md'));
  $('#exportJson').addEventListener('click', () => exportAs('json'));
  $('#clear').addEventListener('click', async () => {
    if (!confirm('Clear the entire vocabulary book?')) return;
    await storageSet({ vocab: {} });
    $('#stats').textContent = '0 groups · 0 words';
  });

  $('#openOptions').addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });
}

async function exportAs(fmt) {
  const { vocab = {} } = await storageGet(['vocab']);
  let content = '';
  let mime = '';
  let filename = '';
  const stamp = new Date().toISOString().slice(0, 10);
  if (fmt === 'json') {
    content = JSON.stringify(vocab, null, 2);
    mime = 'application/json';
    filename = `vocab-${stamp}.json`;
  } else {
    const lines = [];
    const keys = Object.keys(vocab).sort();
    for (const k of keys) {
      lines.push(`## ${k}`);
      lines.push('');
      for (const item of vocab[k]) {
        const tag = item.mode === 'llm-context' ? ' _(context)_' : '';
        const def = (item.definition || '').replace(/\n+/g, ' ');
        lines.push(`- **${item.word}**${tag} — ${def}`);
      }
      lines.push('');
    }
    content = lines.join('\n');
    mime = 'text/markdown';
    filename = `vocab-${stamp}.md`;
  }
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  chrome.downloads.download({ url, filename, saveAs: true }, () => {
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  });
}

init();
