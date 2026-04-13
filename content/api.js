// content/api.js
// Exposes a global `SFHoverAPI` used by content.js. Loaded before content.js
// via manifest `content_scripts.js` order.

(function () {
  const DICT_ENDPOINT = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
  const SF_ENDPOINT = 'https://api.siliconflow.cn/v1/chat/completions';
  const DEFAULT_MODEL = 'Qwen/Qwen2.5-72B-Instruct';

  // ---------------------------------------------------------------------
  // Definition cache. Free Dictionary API sits in the US, a cold lookup from
  // China can easily be 500–1200ms. Caching shrinks repeat lookups to ~1ms.
  //
  // Layers:
  //   memCache  – in-memory Map, instant for repeats inside the same tab
  //   diskCache – chrome.storage.local, shared across tabs and page reloads
  //
  // Keys are lowercased words. Values carry a timestamp so we can TTL them
  // (30 days) to avoid unbounded growth on heavy readers.
  // ---------------------------------------------------------------------
  const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  const CACHE_MAX_ENTRIES = 5000;
  const memCache = new Map();
  let diskCachePromise = null;

  function loadDiskCache() {
    if (!diskCachePromise) {
      diskCachePromise = new Promise((resolve) => {
        chrome.storage.local.get(['defCache'], (v) => {
          const raw = (v && v.defCache) || {};
          // Seed memory cache from disk for instant repeats.
          const now = Date.now();
          for (const k of Object.keys(raw)) {
            const ent = raw[k];
            if (ent && ent.ts && now - ent.ts < CACHE_TTL_MS) {
              memCache.set(k, ent.data);
            }
          }
          resolve(raw);
        });
      });
    }
    return diskCachePromise;
  }

  let writeTimer = null;
  let pendingDisk = null;
  async function writeDiskCache(key, data) {
    const disk = await loadDiskCache();
    if (!pendingDisk) pendingDisk = disk;
    pendingDisk[key] = { ts: Date.now(), data };

    // Trim if too large (drop oldest by ts).
    const keys = Object.keys(pendingDisk);
    if (keys.length > CACHE_MAX_ENTRIES) {
      keys.sort((a, b) => (pendingDisk[a].ts || 0) - (pendingDisk[b].ts || 0));
      const drop = keys.slice(0, keys.length - CACHE_MAX_ENTRIES);
      for (const k of drop) delete pendingDisk[k];
    }

    // Debounce writes (user may hover many words in a few seconds).
    if (writeTimer) clearTimeout(writeTimer);
    writeTimer = setTimeout(() => {
      const snapshot = pendingDisk;
      pendingDisk = null;
      writeTimer = null;
      chrome.storage.local.set({ defCache: snapshot });
    }, 400);
  }

  function cacheGet(word) {
    return memCache.get(word.toLowerCase());
  }
  function cachePut(word, data) {
    const key = word.toLowerCase();
    memCache.set(key, data);
    writeDiskCache(key, data);
  }
  // Kick off disk load as soon as api.js runs so the first hover is already warm.
  loadDiskCache();

  function getConfig() {
    return new Promise((resolve, reject) => {
      try {
        chrome.storage.local.get(['apiKey', 'model', 'temperature'], (cfg) => {
          if (chrome.runtime.lastError) {
            reject(new Error('__CTX_INVALIDATED__'));
            return;
          }
          resolve(cfg || {});
        });
      } catch (e) {
        // chrome.storage.local.get throws synchronously when the extension
        // context has been invalidated (e.g. after a reload without refreshing
        // the page).
        if (String(e).toLowerCase().includes('invalidated')) {
          reject(new Error('__CTX_INVALIDATED__'));
        } else {
          reject(e);
        }
      }
    });
  }

  // --- Free Dictionary API ----------------------------------------------
  function parseDictionaryApi(json) {
    if (!Array.isArray(json) || !json.length) return null;
    const entry = json[0];
    const phonetic =
      entry.phonetic ||
      (entry.phonetics || []).map((p) => p.text).find(Boolean) ||
      '';
    const meanings = entry.meanings || [];
    const parts = [];
    for (const m of meanings.slice(0, 2)) {
      const def = (m.definitions || [])[0];
      if (def && def.definition) {
        parts.push(`(${m.partOfSpeech}) ${def.definition}`);
      }
    }
    if (!parts.length) return null;
    return {
      word: entry.word || '',
      phonetic,
      definition: parts.join('\n'),
      source: 'dictionary'
    };
  }

  async function fetchDictionaryDef(word) {
    try {
      const r = await fetch(
        DICT_ENDPOINT + encodeURIComponent(word.toLowerCase())
      );
      if (!r.ok) return null;
      return parseDictionaryApi(await r.json());
    } catch (_) {
      return null;
    }
  }

  // --- SiliconFlow chat completion --------------------------------------
  // Returns { content, model, ms } so callers can surface which model was
  // actually used and how long the call took.
  async function callSiliconFlow(messages, { temperatureOverride } = {}) {
    const { apiKey, model, temperature } = await getConfig();
    if (!apiKey) {
      throw new Error('API Key 未设置。请在扩展设置中填入硅基流动 API Key。');
    }
    const actualModel = model || DEFAULT_MODEL;
    const body = {
      model: actualModel,
      messages,
      temperature: temperatureOverride ?? (temperature ?? 0.2),
      stream: false
    };
    const t0 = performance.now();
    const resp = await fetch(SF_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify(body)
    });
    const ms = Math.round(performance.now() - t0);
    if (!resp.ok) {
      // Strip any auth info before surfacing.
      const status = resp.status;
      let detail = '';
      try {
        const j = await resp.json();
        detail = j?.error?.message || j?.message || '';
      } catch (_) {}
      throw new Error(`SiliconFlow API ${status}${detail ? ': ' + detail : ''}`);
    }
    const j = await resp.json();
    const content = (j.choices?.[0]?.message?.content || '').trim();
    return { content, model: actualModel, ms };
  }

  async function fetchLLMSimpleDef(word) {
    const { content, model, ms } = await callSiliconFlow([
      {
        role: 'system',
        content:
          'You are an English-English dictionary. Reply ONLY in English with a single concise definition (under 25 words). No translations, no examples.'
      },
      { role: 'user', content: `Define the English word: "${word}"` }
    ]);
    return {
      word,
      phonetic: '',
      definition: content || '(no definition)',
      source: 'llm',
      model,
      ms
    };
  }

  async function fetchContextualMeaning(word, context) {
    const trimmed = (context || '').slice(0, 1200);
    const { content, model, ms } = await callSiliconFlow([
      {
        role: 'system',
        content:
          'You are an English-English dictionary that explains how a word is used in a specific passage. Reply ONLY in English, 1-2 sentences, under 50 words. No translations.'
      },
      {
        role: 'user',
        content: `In the passage below, what does the word "${word}" mean as used here? Explain its meaning in this specific context.\n\nPassage:\n"""${trimmed}"""`
      }
    ]);
    return {
      word,
      phonetic: '',
      definition: content || '(no response)',
      source: 'llm-context',
      model,
      ms
    };
  }

  async function fetchSimpleDef(word) {
    // 1) Cache: memory + persisted chrome.storage.local.
    await loadDiskCache(); // cheap after first call
    const cached = cacheGet(word);
    if (cached) return cached;

    // 2) Free Dictionary API.
    const dict = await fetchDictionaryDef(word);
    if (dict) {
      cachePut(word, dict);
      return dict;
    }

    // 3) Fallback to LLM. Cache that too so variants / proper nouns don't
    //    keep burning tokens across reloads.
    const llm = await fetchLLMSimpleDef(word);
    if (llm && llm.definition && llm.definition !== '(no definition)') {
      cachePut(word, llm);
    }
    return llm;
  }

  // Warm up the TLS connection to api.dictionaryapi.dev so the first real
  // lookup after the page loads doesn't pay the DNS + TLS handshake cost.
  // We fire-and-forget a tiny HEAD-ish GET; the dictionary API doesn't
  // actually support HEAD, so we target a common word and discard the body.
  let warmedUp = false;
  function warmUpDictionary() {
    if (warmedUp) return;
    warmedUp = true;
    try {
      fetch(DICT_ENDPOINT + 'the', { method: 'GET', cache: 'force-cache' })
        .then((r) => r && r.ok && r.json())
        .then((j) => {
          // Seed cache with a few ultra-common words for free.
          try {
            const parsed = parseDictionaryApi(j);
            if (parsed) cachePut('the', parsed);
          } catch (_) {}
        })
        .catch(() => {});
    } catch (_) {}
  }
  warmUpDictionary();

  // Expose
  window.SFHoverAPI = {
    fetchSimpleDef,
    fetchContextualMeaning,
    callSiliconFlow,
    cacheGet // exposed so content.js can show instant results without a loading flash
  };
})();
