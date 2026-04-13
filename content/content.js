// content/content.js
// Hover-to-define logic. Relies on window.SFHoverAPI from content/api.js.

(function () {
  const HOVER_DELAY_MS = 1000;
  const WORD_RE = /[A-Za-z][A-Za-z'-]*/;
  const WORD_CHAR_RE = /[A-Za-z'-]/;

  let enabled = false;
  let host = null; // host element for Shadow DOM
  let shadow = null;
  let box = null;
  let wordEl, phoneticEl, defEl, metaEl, footerEl;

  let currentWord = null; // the word currently displayed / pending
  let currentMode = null; // 'dict' | 'llm-context'
  let currentContext = '';
  let hoverTimer = null;
  let lastMouse = { x: 0, y: 0 };
  let lastTarget = null;

  // When non-null, the floater is "sticky" and should not be replaced by
  // accidental mouse movement / scrolling. Cleared by:
  //   - mousedown outside the floater
  //   - Escape key
  //   - click-to-save on the floater
  // Currently only set to 'selection' when a text selection triggers an LLM
  // contextual lookup — this keeps the result visible while the user reads.
  let sourceLock = null;

  // ---------- init ------------------------------------------------------
  async function init() {
    const cfg = await chromeGet(['enabledOrigins']);
    const list = Array.isArray(cfg.enabledOrigins) ? cfg.enabledOrigins : [];
    enabled = list.includes(location.origin);

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes.enabledOrigins) return;
      const v = changes.enabledOrigins.newValue || [];
      const nowEnabled = v.includes(location.origin);
      if (nowEnabled !== enabled) {
        enabled = nowEnabled;
        if (!enabled) hideBox();
      }
    });

    installFloater();
    document.addEventListener('mousemove', onMouseMove, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('mousedown', onMouseDown, true);
    document.addEventListener('mouseup', onMouseUp, true);
    window.addEventListener('scroll', () => { if (!sourceLock) hideBox(); }, true);
    window.addEventListener('blur', hideBox);
  }

  function chromeGet(keys) {
    return new Promise((resolve) =>
      chrome.storage.local.get(keys, (v) => resolve(v || {}))
    );
  }

  // ---------- floater ---------------------------------------------------
  function installFloater() {
    host = document.createElement('div');
    host.className = 'sf-hover-root';
    host.style.all = 'initial';
    host.style.position = 'fixed';
    host.style.top = '0';
    host.style.left = '0';
    host.style.zIndex = '2147483000';
    host.style.pointerEvents = 'none';
    shadow = host.attachShadow({ mode: 'open' });

    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = chrome.runtime.getURL('content/hover.css');
    shadow.appendChild(link);

    box = document.createElement('div');
    box.className = 'sf-hover-box';
    box.innerHTML = `
      <div>
        <span class="sf-hover-word"></span>
        <span class="sf-hover-phonetic"></span>
        <span class="sf-hover-badge"></span>
      </div>
      <div class="sf-hover-def"></div>
      <div class="sf-hover-meta"></div>
      <div class="sf-hover-footer">
        <span>⌥ context · click to save</span>
        <span class="sf-hover-status"></span>
      </div>
    `;
    box.style.display = 'none';
    shadow.appendChild(box);

    wordEl = shadow.querySelector('.sf-hover-word');
    phoneticEl = shadow.querySelector('.sf-hover-phonetic');
    defEl = shadow.querySelector('.sf-hover-def');
    metaEl = shadow.querySelector('.sf-hover-meta');
    footerEl = shadow.querySelector('.sf-hover-status');
    const badgeEl = shadow.querySelector('.sf-hover-badge');
    box._badgeEl = badgeEl;

    box.addEventListener('click', onBoxClick);
    box.addEventListener('mouseenter', () => {
      // keep visible when hovering the box itself
      cancelHide();
    });
    box.addEventListener('mouseleave', () => {
      scheduleHide();
    });

    (document.documentElement || document.body).appendChild(host);
  }

  function showBoxAt(x, y) {
    box.style.display = 'block';
    // position
    const pad = 14;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // temporarily measure
    box.style.left = '0px';
    box.style.top = '0px';
    box.classList.add('sf-visible');
    const rect = box.getBoundingClientRect();
    let left = x + pad;
    let top = y + pad;
    if (left + rect.width > vw - 8) left = Math.max(8, x - pad - rect.width);
    if (top + rect.height > vh - 8) top = Math.max(8, y - pad - rect.height);
    box.style.left = left + 'px';
    box.style.top = top + 'px';
  }

  function hideBox() {
    if (!box) return;
    box.classList.remove('sf-visible', 'sf-saved');
    box.style.display = 'none';
    if (metaEl) metaEl.textContent = '';
    currentWord = null;
    currentMode = null;
    currentContext = '';
    sourceLock = null;
  }

  let hideTimer = null;
  function scheduleHide() {
    // Sticky mode: never auto-dismiss while the user is still reading a
    // selection result. They'll close it explicitly (click outside / Esc /
    // click the box to save).
    if (sourceLock) return;
    cancelHide();
    hideTimer = setTimeout(hideBox, 180);
  }
  function cancelHide() {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  }

  // Format a latency measurement for the meta line:
  //   < 1000ms  →  "xxx ms"
  //   >= 1000ms →  "x.x s"  (one decimal)
  function formatLatency(ms) {
    if (ms == null || !isFinite(ms)) return '';
    if (ms < 1000) return `${Math.round(ms)} ms`;
    return `${(ms / 1000).toFixed(1)} s`;
  }

  function renderResult(res, mode) {
    wordEl.textContent = res.word || currentWord || '';
    phoneticEl.textContent = res.phonetic || '';
    defEl.textContent = res.definition || '';
    defEl.classList.remove('sf-hover-loading', 'sf-hover-error');
    box._badgeEl.textContent =
      mode === 'llm-context' ? 'context' : res.source === 'llm' ? 'llm' : 'dict';
    // Show model + latency only when the answer actually came from the LLM.
    // Dict responses don't need it (they're ~free).
    metaEl.textContent = '';
    if ((mode === 'llm-context' || res.source === 'llm') && (res.model || res.ms != null)) {
      if (res.model) {
        const m = document.createElement('span');
        m.className = 'sf-hover-model';
        m.textContent = res.model;
        metaEl.appendChild(m);
      }
      if (res.ms != null) {
        const t = document.createElement('span');
        t.className = 'sf-hover-latency';
        t.textContent = formatLatency(res.ms);
        metaEl.appendChild(t);
      }
    }
    footerEl.textContent = '';
  }

  function renderLoading(word, label) {
    wordEl.textContent = word;
    phoneticEl.textContent = '';
    box._badgeEl.textContent = label;
    // Dictionary lookups are network-bound (Free Dictionary API). LLM calls
    // are compute-bound on the model side. Use different copy so users know
    // a "dict" spinner is NOT burning tokens.
    defEl.textContent = label === 'dict' ? '…looking up' : '…thinking';
    defEl.classList.add('sf-hover-loading');
    defEl.classList.remove('sf-hover-error');
    if (metaEl) metaEl.textContent = '';
    footerEl.textContent = '';
  }

  function renderError(msg) {
    // Chrome throws "Extension context invalidated" when the extension is
    // reloaded without the host page being refreshed. Surface a clear,
    // actionable message instead of the raw internal error string.
    const s = String(msg);
    if (s.includes('__CTX_INVALIDATED__') || s.toLowerCase().includes('invalidated')) {
      msg = '插件已更新，请刷新页面后继续使用（⌘R）';
    }
    defEl.textContent = msg;
    defEl.classList.add('sf-hover-error');
    defEl.classList.remove('sf-hover-loading');
  }

  // ---------- word detection -------------------------------------------
  function onMouseMove(e) {
    if (!enabled) return;
    lastMouse = { x: e.clientX, y: e.clientY };

    // If hovering on the floater itself, don't retrigger.
    if (e.target === host || (host && host.contains(e.target))) return;

    // Sticky mode: the floater is currently showing a selection result. Any
    // small mouse twitch (or even resting on another word) must NOT replace
    // or cancel it. The user dismisses it explicitly via click / Esc.
    if (sourceLock) {
      if (hoverTimer) {
        clearTimeout(hoverTimer);
        hoverTimer = null;
      }
      return;
    }

    const hit = wordAtPoint(e.clientX, e.clientY);
    if (!hit) {
      if (hoverTimer) {
        clearTimeout(hoverTimer);
        hoverTimer = null;
      }
      // don't hide immediately; let schedule handle it
      return;
    }

    if (hit.word === currentWord) return; // already showing / pending

    // new candidate word
    if (hoverTimer) clearTimeout(hoverTimer);
    lastTarget = hit;
    hoverTimer = setTimeout(() => triggerHover(hit, e.altKey), HOVER_DELAY_MS);
  }

  function wordAtPoint(x, y) {
    let node = null;
    let offset = 0;
    if (document.caretPositionFromPoint) {
      const pos = document.caretPositionFromPoint(x, y);
      if (!pos) return null;
      node = pos.offsetNode;
      offset = pos.offset;
    } else if (document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(x, y);
      if (!r) return null;
      node = r.startContainer;
      offset = r.startOffset;
    }
    if (!node || node.nodeType !== Node.TEXT_NODE) return null;
    const text = node.textContent;
    if (!text) return null;

    // Make sure the point is actually within a character rect (avoid matching
    // words far from cursor when caret snaps to end of line).
    let s = offset;
    let e = offset;
    // if caret at boundary where char is not letter, try offset-1
    if (!WORD_CHAR_RE.test(text[s] || '') && s > 0 && WORD_CHAR_RE.test(text[s - 1])) {
      s = s - 1;
      e = s;
    }
    if (!WORD_CHAR_RE.test(text[s] || '')) return null;
    while (s > 0 && WORD_CHAR_RE.test(text[s - 1])) s--;
    while (e < text.length && WORD_CHAR_RE.test(text[e])) e++;
    const word = text.slice(s, e);
    if (!word || word.length < 2 || !WORD_RE.test(word)) return null;

    // Verify cursor is actually over the word's client rect.
    try {
      const range = document.createRange();
      range.setStart(node, s);
      range.setEnd(node, e);
      const rects = range.getClientRects();
      let inside = false;
      for (const r of rects) {
        if (x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1) {
          inside = true;
          break;
        }
      }
      if (!inside) return null;
    } catch (_) {}

    return { word, node, start: s, end: e };
  }

  // Sentence-terminator characters: ASCII . ! ? and CJK 。！？；plus hard line breaks.
  const SENT_END_RE = /[.!?。！？\n\r]/;

  // Find the nearest block-ish ancestor that gives us a reasonable text scope.
  function nearestBlock(node) {
    let el = node && node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    while (el && el !== document.body) {
      const tag = el.tagName;
      if (
        tag === 'P' ||
        tag === 'LI' ||
        tag === 'ARTICLE' ||
        tag === 'BLOCKQUOTE' ||
        tag === 'TD' ||
        tag === 'SECTION' ||
        tag === 'DD' ||
        tag === 'DT' ||
        (tag === 'DIV' && ((el.innerText || '').length > 40))
      ) {
        return el;
      }
      el = el.parentElement;
    }
    return document.body;
  }

  // Extract the sentence surrounding a given DOM Range. The range may cover a
  // single hovered word or a user selection spanning multiple words. We walk
  // text nodes within the nearest block ancestor, concatenate them, locate the
  // range's start/end inside that concat string, then expand outward to the
  // previous and next sentence terminators.
  function extractSentenceFromRange(range) {
    try {
      const block = nearestBlock(range.commonAncestorContainer);
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, null);
      let concat = '';
      let startPos = -1;
      let endPos = -1;
      let n;
      while ((n = walker.nextNode())) {
        if (n === range.startContainer) startPos = concat.length + range.startOffset;
        if (n === range.endContainer) endPos = concat.length + range.endOffset;
        concat += n.textContent;
      }
      if (startPos < 0 || endPos < 0) {
        const raw = range.toString();
        return raw.replace(/\s+/g, ' ').trim();
      }

      // Expand left to the char after the previous sentence terminator.
      let s = startPos;
      while (s > 0 && !SENT_END_RE.test(concat[s - 1])) s--;
      // Expand right, including the trailing terminator if present.
      let e = endPos;
      while (e < concat.length && !SENT_END_RE.test(concat[e])) e++;
      if (e < concat.length) e++;

      let sentence = concat.slice(s, e).replace(/\s+/g, ' ').trim();
      // Safety cap so we never blow up the LLM prompt on pathological pages.
      if (sentence.length > 1500) sentence = sentence.slice(0, 1500);
      return sentence;
    } catch (_) {
      return range.toString().replace(/\s+/g, ' ').trim();
    }
  }

  // Build a Range that exactly covers a hovered word inside a text node.
  function rangeForWord(node, start, end) {
    const r = document.createRange();
    r.setStart(node, start);
    r.setEnd(node, end);
    return r;
  }

  // ---------- trigger ---------------------------------------------------
  async function triggerHover(hit, altHeld) {
    cancelHide();
    currentWord = hit.word;
    currentContext = extractSentenceFromRange(rangeForWord(hit.node, hit.start, hit.end));
    const useContext = !!altHeld;
    currentMode = useContext ? 'llm-context' : 'dict';

    // Lock the floater immediately so mouse movement / scroll can't dismiss it.
    // The user closes it explicitly: click outside, Esc, or click-to-save.
    sourceLock = 'hover';

    // Dict cache fast path: if we already know this word, render instantly
    // without any "looking up" flash.
    if (!useContext) {
      const cached = window.SFHoverAPI.cacheGet && window.SFHoverAPI.cacheGet(hit.word);
      if (cached) {
        renderResult(cached, 'dict');
        showBoxAt(lastMouse.x, lastMouse.y);
        return;
      }
    }

    renderLoading(hit.word, useContext ? 'context' : 'dict');
    showBoxAt(lastMouse.x, lastMouse.y);

    try {
      let res;
      if (useContext) {
        res = await window.SFHoverAPI.fetchContextualMeaning(hit.word, currentContext);
      } else {
        res = await window.SFHoverAPI.fetchSimpleDef(hit.word);
      }
      // In case the user moved on before the response arrived
      if (currentWord !== hit.word) return;
      renderResult(res, currentMode);
    } catch (err) {
      if (currentWord !== hit.word) return;
      renderError(String(err.message || err));
    }
  }

  // ---------- Selection → contextual meaning ---------------------------
  // Track the last non-collapsed selection we handled so a plain click that
  // only moves the caret (and thus leaves `lastSelectionText` alone) doesn't
  // retrigger the LLM.
  let lastSelectionText = '';
  let selectionMouseDownInsideHost = false;

  function onMouseDown(e) {
    if (!enabled) return;
    selectionMouseDownInsideHost = !!(host && host.contains(e.target));
    if (selectionMouseDownInsideHost) return;
    // A fresh mousedown outside the floater starts a new selection attempt;
    // forget the previous selection token so an identical re-selection still
    // triggers.
    lastSelectionText = '';
    // If a sticky selection popup is currently showing, dismiss it — the
    // user is starting a new interaction somewhere else on the page.
    if (sourceLock) hideBox();
  }

  function onMouseUp(e) {
    if (!enabled) return;
    // Clicks on the floater itself are handled by the click listener.
    if (host && host.contains(e.target)) return;
    // Defer one tick so `window.getSelection()` reflects the finished drag.
    setTimeout(() => handleSelection(e.clientX, e.clientY), 0);
  }

  function handleSelection(px, py) {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const raw = sel.toString();
    const text = raw.replace(/\s+/g, ' ').trim();
    if (!text) return;
    // Ignore absurdly long selections to keep prompts sane.
    if (text.length > 500) return;
    if (text === lastSelectionText) return;
    lastSelectionText = text;

    const range = sel.getRangeAt(0);
    // Skip selections that live inside our own floater.
    if (host && host.contains(range.commonAncestorContainer)) return;

    triggerSelectionContext(text, range, px, py);
  }

  async function triggerSelectionContext(text, range, px, py) {
    // Cancel any pending hover query — selection takes priority.
    if (hoverTimer) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
    }
    cancelHide();

    const context = extractSentenceFromRange(range) || text;
    currentWord = text;
    currentContext = context;
    currentMode = 'llm-context';
    // Lock the floater: no hover / scroll / mousemove is allowed to replace
    // it. User must click outside, press Escape, or click the box to save.
    sourceLock = 'selection';

    renderLoading(text, 'context');

    // Position just below the end of the selection when possible.
    let ax = px;
    let ay = py;
    try {
      const rects = range.getClientRects();
      const last = rects[rects.length - 1];
      if (last) {
        ax = last.right;
        ay = last.bottom;
      }
    } catch (_) {}
    showBoxAt(ax, ay);

    try {
      const res = await window.SFHoverAPI.fetchContextualMeaning(text, context);
      if (currentWord !== text) return;
      renderResult(res, 'llm-context');
    } catch (err) {
      if (currentWord !== text) return;
      renderError(String(err.message || err));
    }
  }

  // ---------- Option key switch ----------------------------------------
  function onKeyDown(e) {
    if (!enabled) return;
    // Escape always dismisses the floater, even when sticky.
    if (e.key === 'Escape' && box && box.style.display !== 'none') {
      hideBox();
      return;
    }
    if (e.key !== 'Alt') return;
    if (!currentWord || currentMode === 'llm-context') return;
    if (box.style.display === 'none') return;
    // Selection-triggered popup is already in context mode; no-op.
    // Hover-triggered popup (sourceLock === 'hover') still allows Option switch.
    if (sourceLock === 'selection') return;
    // switch to context mode
    currentMode = 'llm-context';
    const w = currentWord;
    renderLoading(w, 'context');
    window.SFHoverAPI
      .fetchContextualMeaning(w, currentContext)
      .then((res) => {
        if (currentWord !== w) return;
        renderResult(res, 'llm-context');
      })
      .catch((err) => {
        if (currentWord !== w) return;
        renderError(String(err.message || err));
      });
  }

  // ---------- click to save --------------------------------------------
  async function onBoxClick() {
    if (!currentWord) return;
    const word = currentWord;
    const definition = defEl.textContent || '';
    if (!definition || defEl.classList.contains('sf-hover-loading')) return;

    const date = new Date();
    const dateStr =
      date.getFullYear() +
      '-' +
      String(date.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(date.getDate()).padStart(2, '0');
    const key = `${document.title || location.hostname} - ${dateStr}`;

    const { vocab } = await chromeGet(['vocab']);
    const store = vocab && typeof vocab === 'object' ? vocab : {};
    const arr = Array.isArray(store[key]) ? store[key] : [];

    // dedupe by word within the same group
    if (!arr.some((x) => x.word?.toLowerCase() === word.toLowerCase())) {
      arr.push({
        word,
        definition,
        mode: currentMode || 'dict',
        url: location.href,
        title: document.title,
        ts: Date.now()
      });
      store[key] = arr;
      await new Promise((resolve) => chrome.storage.local.set({ vocab: store }, resolve));
    }

    box.classList.add('sf-saved');
    footerEl.textContent = '✓ saved';
    setTimeout(() => {
      hideBox();
    }, 600);
  }

  init();
})();
