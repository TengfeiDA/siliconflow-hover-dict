const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

const SF_ENDPOINT = 'https://api.siliconflow.cn/v1/chat/completions';

// Default prompt — mirrors the one the plugin sends at runtime so the
// benchmark numbers reflect actual user-visible latency.
const DEFAULT_PROMPT = {
  system:
    'You are an English-English dictionary that explains how a word is used in a specific passage. Reply ONLY in English, 1-2 sentences, under 50 words. No translations.',
  user:
    'In the passage below, what does the word "bank" mean as used here? Explain its meaning in this specific context.\n\nPassage:\n"""She sat on the bank of the river, watching the swift current carry fallen leaves downstream."""'
};

// Live prompt — edited by the user; starts as the default, then loaded from
// storage if the user has previously saved a custom version.
let benchPrompt = { ...DEFAULT_PROMPT };

function get(keys) {
  return new Promise((r) => chrome.storage.local.get(keys, (v) => r(v || {})));
}
function set(obj) {
  return new Promise((r) => chrome.storage.local.set(obj, r));
}
function flash(selector, msg, kind) {
  const el = $(selector);
  if (!el) return;
  el.textContent = msg;
  el.style.color = kind === 'ok' ? '#7ee28f' : kind === 'err' ? '#ff9a9a' : '#9a9aa5';
}

// ---------- Basic settings -------------------------------------------------

function buildPresetDropdown() {
  const sel = $('#modelPreset');
  for (const grp of window.SF_MODELS) {
    const og = document.createElement('optgroup');
    og.label = grp.group;
    for (const m of grp.models) {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = m;
      og.appendChild(opt);
    }
    sel.appendChild(og);
  }
}

async function loadSettings() {
  const { apiKey = '', model = 'Qwen/Qwen2.5-72B-Instruct', temperature = 0.2, enabledOrigins = [] } =
    await get(['apiKey', 'model', 'temperature', 'enabledOrigins']);
  $('#apiKey').value = apiKey;
  $('#model').value = model;
  $('#temperature').value = temperature;
  $('#tempVal').textContent = Number(temperature).toFixed(2);
  refreshSelectButtons(); // highlight the current model in bench list

  const ul = $('#origins');
  ul.innerHTML = '';
  if (!enabledOrigins.length) {
    const li = document.createElement('li');
    li.textContent = '(none)';
    li.style.color = '#9a9aa5';
    ul.appendChild(li);
  } else {
    for (const o of enabledOrigins) {
      const li = document.createElement('li');
      li.textContent = o + '  ';
      const btn = document.createElement('button');
      btn.textContent = '移除';
      btn.style.padding = '2px 8px';
      btn.addEventListener('click', async () => {
        const cur = (await get(['enabledOrigins'])).enabledOrigins || [];
        await set({ enabledOrigins: cur.filter((x) => x !== o) });
        loadSettings();
      });
      li.appendChild(btn);
      ul.appendChild(li);
    }
  }
}

$('#toggleKey').addEventListener('click', () => {
  const inp = $('#apiKey');
  if (inp.type === 'password') {
    inp.type = 'text';
    $('#toggleKey').textContent = '隐藏';
  } else {
    inp.type = 'password';
    $('#toggleKey').textContent = '显示';
  }
});

$('#temperature').addEventListener('input', (e) => {
  $('#tempVal').textContent = Number(e.target.value).toFixed(2);
});

$('#modelPreset').addEventListener('change', (e) => {
  if (e.target.value) $('#model').value = e.target.value;
  e.target.value = '';
});

$('#save').addEventListener('click', async () => {
  await set({
    apiKey: $('#apiKey').value.trim(),
    model: $('#model').value.trim() || 'Qwen/Qwen2.5-72B-Instruct',
    temperature: Number($('#temperature').value)
  });
  flash('#status', '已保存 ✓', 'ok');
  refreshSelectButtons();
});

$('#test').addEventListener('click', async () => {
  flash('#status', '测试中…', '');
  const apiKey = $('#apiKey').value.trim();
  const model = $('#model').value.trim() || 'Qwen/Qwen2.5-72B-Instruct';
  if (!apiKey) return flash('#status', '请先填入 API Key', 'err');
  try {
    const t0 = performance.now();
    const r = await fetch(SF_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: benchPrompt.system },
          { role: 'user', content: benchPrompt.user }
        ],
        temperature: 0.2,
        stream: false
      })
    });
    const ms = Math.round(performance.now() - t0);
    if (!r.ok) {
      let msg = '';
      try { msg = (await r.json())?.error?.message || ''; } catch (_) {}
      return flash('#status', `失败 ${r.status} ${msg} (${ms}ms)`, 'err');
    }
    const j = await r.json();
    const content = (j.choices?.[0]?.message?.content || '').trim();
    flash('#status', `✓ ${ms}ms  "${content.slice(0, 50)}${content.length > 50 ? '…' : ''}"`, 'ok');
  } catch (e) {
    flash('#status', '失败：' + (e.message || e), 'err');
  }
});

// ---------- Prompt editor --------------------------------------------------

async function loadBenchPrompt() {
  const { benchPromptCustom } = await get(['benchPromptCustom']);
  if (benchPromptCustom && benchPromptCustom.system && benchPromptCustom.user) {
    benchPrompt = { ...benchPromptCustom };
  }
  $('#benchSystem').value = benchPrompt.system;
  $('#benchUser').value = benchPrompt.user;
  updatePromptBadge();
}

function updatePromptBadge() {
  const badge = $('#promptBadge');
  const isCustom =
    benchPrompt.system !== DEFAULT_PROMPT.system ||
    benchPrompt.user !== DEFAULT_PROMPT.user;
  badge.textContent = isCustom ? '已修改' : '默认';
  badge.classList.toggle('custom', isCustom);
}

$('#benchPromptReset').addEventListener('click', () => {
  benchPrompt = { ...DEFAULT_PROMPT };
  $('#benchSystem').value = benchPrompt.system;
  $('#benchUser').value = benchPrompt.user;
  updatePromptBadge();
  flash('#promptStatus', '已还原默认', '');
});

$('#benchPromptSave').addEventListener('click', async () => {
  benchPrompt = {
    system: $('#benchSystem').value.trim() || DEFAULT_PROMPT.system,
    user: $('#benchUser').value.trim() || DEFAULT_PROMPT.user
  };
  await set({ benchPromptCustom: benchPrompt });
  updatePromptBadge();
  flash('#promptStatus', '已保存 ✓', 'ok');
});

// Live preview: update badge as user types (unsaved)
['#benchSystem', '#benchUser'].forEach((sel) => {
  $(sel).addEventListener('input', () => {
    const sys = $('#benchSystem').value.trim();
    const usr = $('#benchUser').value.trim();
    const isCustom = sys !== DEFAULT_PROMPT.system || usr !== DEFAULT_PROMPT.user;
    const badge = $('#promptBadge');
    badge.textContent = isCustom ? '已修改（未保存）' : '默认';
    badge.classList.toggle('custom', isCustom);
  });
});

// ---------- Benchmark panel -----------------------------------------------

let benchResults = {};
let benchRunning = false;
let benchAbort = null;

async function loadBenchResults() {
  const { benchResults: saved = {} } = await get(['benchResults']);
  benchResults = saved || {};
}

async function saveBenchResults() {
  await set({ benchResults });
}

// Set a model as current (updates the Model text field + persists).
async function applyModel(model) {
  $('#model').value = model;
  await set({ model });
  flash('#status', `已切换到 ${model}`, 'ok');
  refreshSelectButtons();
}

function buildBenchList() {
  const container = $('#benchList');
  container.innerHTML = '';

  for (const grp of window.SF_MODELS) {
    const h = document.createElement('div');
    h.className = 'bench-group-h';
    h.textContent = grp.group;
    container.appendChild(h);

    for (const m of grp.models) {
      // Use a plain div so button clicks don't toggle the checkbox.
      const row = document.createElement('div');
      row.className = 'bench-item';

      // Checkbox + clickable name label
      const cbId = 'cb-' + m.replace(/[^a-zA-Z0-9]/g, '_');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.id = cbId;
      cb.value = m;
      cb.dataset.model = m;
      row.appendChild(cb);

      const nameLabel = document.createElement('label');
      nameLabel.htmlFor = cbId;
      nameLabel.className = 'bench-item-name';
      nameLabel.textContent = m;
      nameLabel.title = m;
      row.appendChild(nameLabel);

      // "Thinking" badge for reasoning models
      if (window.SF_THINKING_RE.test(m)) {
        const warn = document.createElement('span');
        warn.className = 'thinking';
        warn.textContent = 'thinking';
        warn.title = '推理/Thinking 模型通常响应时间长，不推荐作为划词插件的默认模型';
        row.appendChild(warn);
      }

      // Previous latency (from stored results)
      const prev = document.createElement('span');
      prev.className = 'prev-latency';
      prev.dataset.model = m;
      row.appendChild(prev);

      // "选用" button — sets this model as the current default
      const selBtn = document.createElement('button');
      selBtn.className = 'select-btn';
      selBtn.dataset.model = m;
      selBtn.textContent = '选用';
      selBtn.title = `将 ${m} 设为默认模型`;
      selBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        applyModel(m);
      });
      row.appendChild(selBtn);

      container.appendChild(row);
    }
  }

  refreshPreviousLatencies();
}

function refreshPreviousLatencies() {
  for (const span of $$('.prev-latency')) {
    const m = span.dataset.model;
    const r = benchResults[m];
    if (!r || r.status === 'running') {
      span.textContent = '';
    } else if (r.ok) {
      span.textContent = r.ms < 1000 ? `${r.ms}ms` : `${(r.ms / 1000).toFixed(1)}s`;
      span.style.color = r.ms < 1500 ? '#7ee28f' : r.ms < 4000 ? '#ffcc66' : '#ff9a9a';
    } else {
      span.textContent = 'err';
      span.style.color = '#ff9a9a';
    }
  }
}

// Highlight the "选用" button for the currently active model.
function refreshSelectButtons() {
  const current = $('#model').value.trim();
  for (const btn of $$('.select-btn')) {
    btn.classList.toggle('active', btn.dataset.model === current);
    btn.textContent = btn.dataset.model === current ? '✓ 使用中' : '选用';
  }
}

function selectedBenchModels() {
  return $$('.bench-item input[type="checkbox"]:checked').map((c) => c.value);
}

function setChecked(predicate) {
  for (const cb of $$('.bench-item input[type="checkbox"]')) {
    cb.checked = predicate(cb.value);
  }
}

$('#benchSelectRecommended').addEventListener('click', () => {
  const rec = new Set(window.SF_RECOMMENDED);
  setChecked((m) => rec.has(m));
});
$('#benchSelectAll').addEventListener('click', () => setChecked(() => true));
$('#benchSelectNone').addEventListener('click', () => setChecked(() => false));
$('#benchSelectUntested').addEventListener('click', () => {
  setChecked((m) => !benchResults[m]);
});

$('#benchClear').addEventListener('click', async () => {
  if (!confirm('清空所有测速结果？')) return;
  benchResults = {};
  await saveBenchResults();
  renderBenchTable();
  refreshPreviousLatencies();
  flash('#benchStatus', '已清空', '');
});

$('#benchRun').addEventListener('click', async () => {
  if (benchRunning) return;
  const apiKey = $('#apiKey').value.trim();
  if (!apiKey) return flash('#benchStatus', '请先填入 API Key 并保存', 'err');
  const models = selectedBenchModels();
  if (!models.length) return flash('#benchStatus', '请先勾选要测的模型', 'err');
  const concurrency = Math.max(1, Math.min(8, Number($('#benchConcurrency').value) || 4));
  // Use the live textarea values (possibly unsaved) as the prompt.
  const livePrompt = {
    system: $('#benchSystem').value.trim() || DEFAULT_PROMPT.system,
    user: $('#benchUser').value.trim() || DEFAULT_PROMPT.user
  };
  await runBenchmark(models, apiKey, concurrency, livePrompt);
});

$('#benchCancel').addEventListener('click', () => {
  if (benchAbort) benchAbort.abort();
});

async function runBenchmark(models, apiKey, concurrency, prompt) {
  benchRunning = true;
  benchAbort = new AbortController();
  $('#benchRun').disabled = true;
  $('#benchCancel').disabled = false;
  flash('#benchStatus', `测试中 0/${models.length}…`, '');

  for (const m of models) {
    benchResults[m] = { ms: null, ok: null, status: 'running', ts: Date.now() };
  }
  renderBenchTable();

  let done = 0;
  let idx = 0;
  const total = models.length;

  async function worker() {
    while (idx < total) {
      if (benchAbort.signal.aborted) return;
      const my = idx++;
      const m = models[my];
      const res = await benchOne(m, apiKey, benchAbort.signal, prompt);
      benchResults[m] = { ...res, ts: Date.now() };
      done++;
      flash('#benchStatus', `测试中 ${done}/${total}…`, '');
      renderBenchTable();
      refreshPreviousLatencies();
      saveBenchResults();
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, total) }, worker);
  await Promise.all(workers);

  benchRunning = false;
  benchAbort = null;
  $('#benchRun').disabled = false;
  $('#benchCancel').disabled = true;
  const okCount = models.filter((m) => benchResults[m]?.ok).length;
  const abortedCount = models.filter((m) => benchResults[m]?.status === 'aborted').length;
  flash(
    '#benchStatus',
    `完成：${okCount}/${total} 成功${abortedCount ? `，${abortedCount} 已取消` : ''}`,
    okCount ? 'ok' : 'err'
  );
  await saveBenchResults();
  renderBenchTable();
}

async function benchOne(model, apiKey, signal, prompt) {
  const t0 = performance.now();
  try {
    const r = await fetch(SF_ENDPOINT, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.user }
        ],
        temperature: 0.2,
        stream: false
      })
    });
    const ms = Math.round(performance.now() - t0);
    if (!r.ok) {
      let msg = '';
      try { msg = (await r.json())?.error?.message || ''; } catch (_) {}
      return { ms, ok: false, status: `HTTP ${r.status}`, err: (msg || '').slice(0, 200) };
    }
    const j = await r.json();
    // Store the full response (capped at 2000 chars) so users can compare quality.
    const response = (j.choices?.[0]?.message?.content || '').trim();
    const tokens = j.usage?.total_tokens ?? null;
    return { ms, ok: true, status: 'ok', response: response.slice(0, 2000), tokens };
  } catch (e) {
    const ms = Math.round(performance.now() - t0);
    if (e && e.name === 'AbortError') {
      return { ms, ok: false, status: 'aborted', err: 'cancelled' };
    }
    return { ms, ok: false, status: 'error', err: String(e.message || e).slice(0, 200) };
  }
}

function fmtMs(ms) {
  if (ms == null) return '—';
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function renderBenchTable() {
  const tbody = $('#benchTable tbody');
  tbody.innerHTML = '';

  const entries = Object.entries(benchResults);
  entries.sort((a, b) => {
    const ra = a[1], rb = b[1];
    const keyA = ra.status === 'running' ? 0 : ra.ok ? 1 : 2;
    const keyB = rb.status === 'running' ? 0 : rb.ok ? 1 : 2;
    if (keyA !== keyB) return keyA - keyB;
    if (ra.ok && rb.ok) return (ra.ms || 0) - (rb.ms || 0);
    return a[0].localeCompare(b[0]);
  });

  for (const [model, r] of entries) {
    const tr = document.createElement('tr');
    if (r.status === 'running') tr.classList.add('running');

    // Model name
    const tdM = document.createElement('td');
    tdM.className = 'model-cell';
    tdM.textContent = model;
    tr.appendChild(tdM);

    // Latency
    const tdL = document.createElement('td');
    tdL.className = 'latency';
    tdL.textContent = r.status === 'running' ? '…' : fmtMs(r.ms);
    if (r.ok) {
      tdL.style.color = r.ms < 1500 ? '#7ee28f' : r.ms < 4000 ? '#ffcc66' : '#ff9a9a';
    }
    tr.appendChild(tdL);

    // Tokens
    const tdT = document.createElement('td');
    tdT.textContent = r.tokens != null ? r.tokens : '—';
    tr.appendChild(tdT);

    // Status
    const tdS = document.createElement('td');
    if (r.status === 'running') {
      tdS.textContent = 'running…';
    } else if (r.ok) {
      tdS.textContent = 'ok';
      tdS.className = 'status-ok';
    } else {
      tdS.textContent = r.status || 'err';
      tdS.className = 'status-err';
      if (r.err) tdS.title = r.err;
    }
    tr.appendChild(tdS);

    // Full response (previously truncated "sample", now multi-line)
    const tdR = document.createElement('td');
    tdR.className = 'response-cell';
    if (r.status === 'running') {
      tdR.textContent = '等待回答…';
    } else if (r.ok) {
      tdR.textContent = r.response || r.sample || '';   // 'sample' for back-compat
    } else {
      tdR.textContent = r.err || '';
      tdR.style.color = '#ff9a9a';
    }
    tr.appendChild(tdR);

    tbody.appendChild(tr);
  }
}

// ---------- boot -----------------------------------------------------------

async function init() {
  buildPresetDropdown();
  buildBenchList();
  await Promise.all([loadBenchResults(), loadBenchPrompt()]);
  renderBenchTable();
  refreshPreviousLatencies();
  const rec = new Set(window.SF_RECOMMENDED);
  setChecked((m) => rec.has(m));
  await loadSettings(); // also calls refreshSelectButtons()
}

init();
