/**
 * TextWatery — Content Script
 * Handles shortcode detection and text replacement on all web pages.
 */

(function () {
  'use strict';

  // ─── State ────────────────────────────────────────────────────────────────

  let snippets = [];
  let enabled = true;
  let showIndicator = true;

  // Buffer of characters typed since the last word-break in the active element
  let typingBuffer = '';
  let activeElement = null;

  // Debounce timer for storage fetch
  let snippetFetchTimer = null;

  // ─── Word-break characters ────────────────────────────────────────────────

  const WORD_BREAK_CHARS = new Set([' ', '\t', '\n', '\r']);

  // Characters that trigger expansion (space, enter, common punctuation)
  const TRIGGER_CHARS = new Set([' ', '\n', '\r', '\t', '.', ',', '!', '?', ':', ';', ')', ']', '}', '"', "'", ' ']);

  // Input types we should skip
  const SKIP_INPUT_TYPES = new Set([
    'password', 'number', 'email', 'tel', 'url',
    'date', 'time', 'datetime-local', 'month', 'week',
    'range', 'color', 'file', 'hidden', 'submit', 'reset', 'button', 'image'
  ]);

  // ─── Initialization ───────────────────────────────────────────────────────

  function init() {
    loadSnippets();
    attachListeners();

    // Listen for settings/snippet updates from background
    chrome.runtime.onMessage.addListener(handleMessage);
  }

  function handleMessage(msg) {
    if (msg.type === 'SNIPPETS_UPDATED') {
      snippets = msg.snippets || [];
    }
    if (msg.type === 'SETTINGS_UPDATED') {
      enabled = msg.settings?.enabled ?? true;
      showIndicator = msg.settings?.showIndicator ?? true;
    }
  }

  function loadSnippets() {
    chrome.runtime.sendMessage({ type: 'GET_SNIPPETS' }, (response) => {
      if (chrome.runtime.lastError) return;
      if (response) {
        snippets = response.snippets || [];
        enabled = response.settings?.enabled ?? true;
        showIndicator = response.settings?.showIndicator ?? true;
      }
    });
  }

  // ─── Element helpers ──────────────────────────────────────────────────────

  function isTextInput(el) {
    if (!el) return false;
    const tag = el.tagName;
    if (tag === 'TEXTAREA') return true;
    if (tag === 'INPUT') {
      const type = (el.type || 'text').toLowerCase();
      return !SKIP_INPUT_TYPES.has(type);
    }
    if (el.isContentEditable || el.contentEditable === 'true') return true;
    return false;
  }

  function isContentEditable(el) {
    return el && (el.isContentEditable || el.contentEditable === 'true');
  }

  // ─── Buffer management ────────────────────────────────────────────────────

  function resetBuffer() {
    typingBuffer = '';
  }

  function appendToBuffer(char) {
    typingBuffer += char;
    // Keep buffer at reasonable size to avoid memory bloat
    if (typingBuffer.length > 128) {
      typingBuffer = typingBuffer.slice(-64);
    }
  }

  // ─── Event listeners ──────────────────────────────────────────────────────

  function attachListeners() {
    // Use capture to intercept before other handlers where possible
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('input', onInput, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('mousedown', onMouseDown, true);
    document.addEventListener('paste', onPaste, true);
  }

  function onFocusIn(e) {
    const el = e.target;
    if (isTextInput(el)) {
      if (activeElement !== el) {
        resetBuffer();
        activeElement = el;
      }
    } else {
      activeElement = null;
      resetBuffer();
    }
  }

  function onFocusOut() {
    resetBuffer();
  }

  function onMouseDown() {
    // Clicking resets buffer (cursor moved)
    resetBuffer();
  }

  function onPaste() {
    // Pasting resets buffer
    resetBuffer();
  }

  function onKeyDown(e) {
    if (!enabled) return;
    const el = e.target;
    if (!isTextInput(el)) return;

    // Arrow keys, Home/End, Delete/Backspace, Escape → reset buffer
    if (
      e.key === 'ArrowLeft' || e.key === 'ArrowRight' ||
      e.key === 'ArrowUp' || e.key === 'ArrowDown' ||
      e.key === 'Home' || e.key === 'End' ||
      e.key === 'PageUp' || e.key === 'PageDown' ||
      e.key === 'Delete' || e.key === 'Escape'
    ) {
      resetBuffer();
      return;
    }

    if (e.key === 'Backspace') {
      // Pop last character from buffer
      typingBuffer = typingBuffer.slice(0, -1);
      return;
    }

    // Ignore modifier-only combos (Ctrl+C, Ctrl+V, etc.)
    if (e.ctrlKey || e.metaKey || e.altKey) {
      return;
    }
  }

  function onInput(e) {
    if (!enabled) return;
    const el = e.target;
    if (!isTextInput(el)) return;

    // We rely on the 'data' property of InputEvent for the typed character
    const inputEvent = e;
    const inputType = inputEvent.inputType || '';

    if (inputType === 'deleteContentBackward' || inputType === 'deleteWordBackward') {
      typingBuffer = typingBuffer.slice(0, -1);
      return;
    }

    if (inputType === 'deleteContentForward') {
      return; // Delete key, buffer already reset in keydown
    }

    if (inputType === 'insertFromPaste' || inputType === 'insertFromDrop') {
      resetBuffer();
      return;
    }

    const char = inputEvent.data;
    if (!char) return;

    // For multi-character inputs (composition, autocomplete) reset buffer
    if (char.length > 1) {
      resetBuffer();
      // Re-seed buffer with what's actually in the field up to cursor
      reseedBufferFromField(el);
      return;
    }

    if (WORD_BREAK_CHARS.has(char) && !TRIGGER_CHARS.has(char)) {
      // Pure word-break that is not a trigger — reset buffer
      appendToBuffer(char);
      resetBuffer();
      return;
    }

    if (TRIGGER_CHARS.has(char)) {
      // Append first, then check for expansion
      appendToBuffer(char);
      tryExpand(el, char);
    } else {
      appendToBuffer(char);
    }
  }

  function reseedBufferFromField(el) {
    // After composition/autocomplete, re-build buffer from current word
    if (isContentEditable(el)) {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      const textNode = range.startContainer;
      if (textNode.nodeType !== Node.TEXT_NODE) return;
      const text = textNode.textContent.slice(0, range.startOffset);
      const lastBreak = Math.max(
        text.lastIndexOf(' '),
        text.lastIndexOf('\n'),
        text.lastIndexOf('\t')
      );
      typingBuffer = text.slice(lastBreak + 1);
    } else {
      const text = el.value.slice(0, el.selectionStart);
      const lastBreak = Math.max(
        text.lastIndexOf(' '),
        text.lastIndexOf('\n'),
        text.lastIndexOf('\t')
      );
      typingBuffer = text.slice(lastBreak + 1);
    }
  }

  // ─── Snippet matching ─────────────────────────────────────────────────────

  function tryExpand(el, triggerChar) {
    if (!snippets.length) return;

    // The buffer includes the trigger char; the shortcode is buffer minus trigger
    const bufferWithoutTrigger = typingBuffer.slice(0, -1);
    if (!bufferWithoutTrigger) return;

    // Find matching snippet — longest match wins
    let matched = null;
    for (const snippet of snippets) {
      const sc = snippet.shortcode;
      if (!sc) continue;

      // Check if buffer ends with this shortcode
      if (bufferWithoutTrigger === sc || bufferWithoutTrigger.endsWith(sc)) {
        // Make sure shortcode starts at word boundary
        if (bufferWithoutTrigger.length > sc.length) {
          const charBefore = bufferWithoutTrigger[bufferWithoutTrigger.length - sc.length - 1];
          if (!WORD_BREAK_CHARS.has(charBefore)) continue;
        }
        if (!matched || sc.length > matched.shortcode.length) {
          matched = snippet;
        }
      }
    }

    if (!matched) return;

    // Perform the replacement
    const shortcode = matched.shortcode;
    const expansion = matched.body;

    // Include the trigger char in what we replace only if it's a space/tab/newline
    const includesTrigger = WORD_BREAK_CHARS.has(triggerChar);

    performReplacement(el, shortcode, expansion, triggerChar, includesTrigger);

    // Reset buffer after successful expansion
    resetBuffer();

    if (showIndicator) {
      showExpansionIndicator(el, matched.title || shortcode);
    }

    // Notify guide page (if open) for the expansion log
    chrome.runtime.sendMessage({
      type: 'EXPANSION_EVENT',
      shortcode: matched.shortcode,
      title: matched.title || matched.shortcode
    }).catch(() => {});
  }

  // ─── Text replacement ─────────────────────────────────────────────────────

  function performReplacement(el, shortcode, expansion, triggerChar, includesTrigger) {
    // TinyMCE editor body: use TinyMCE API for reliable replacement
    if (el.tagName === 'BODY' && el.classList.contains('mce-content-body')) {
      const ok = replaceInTinyMCE(el, shortcode, expansion, triggerChar, includesTrigger);
      if (ok) return;
    }

    if (isContentEditable(el)) {
      replaceInContentEditable(shortcode, expansion, triggerChar, includesTrigger);
    } else {
      replaceInInput(el, shortcode, expansion, triggerChar, includesTrigger);
    }
  }

  function replaceInTinyMCE(body, shortcode, expansion, triggerChar, includesTrigger) {
    try {
      // TinyMCE instance lives in the srcdoc iframe's parent (same origin via srcdoc inheritance)
      const tinyMCE = window.tinymce || window.parent?.tinymce;
      if (!tinyMCE) return false;

      const editorId = body.dataset.id;
      const editor = editorId
        ? (tinyMCE.get(editorId) || tinyMCE.activeEditor)
        : tinyMCE.activeEditor;
      if (!editor || editor.removed) return false;

      const charsToDelete = shortcode.length + (includesTrigger ? 1 : 0);
      const suffix = includesTrigger ? '' : triggerChar;

      const sel = editor.selection;
      const rng = sel.getRng();
      const container = rng.startContainer;
      if (!container || container.nodeType !== Node.TEXT_NODE) return false;

      const cursorOffset = rng.startOffset;
      const startOffset = cursorOffset - charsToDelete;
      if (startOffset < 0) return false;

      // Verify shortcode is actually there
      const textContent = container.textContent;
      const candidate = textContent.slice(startOffset, startOffset + shortcode.length);
      if (candidate !== shortcode) return false;

      // Select exactly the shortcode + trigger char
      const selRng = editor.dom.createRng();
      selRng.setStart(container, startOffset);
      selRng.setEnd(container, cursorOffset);
      sel.setRng(selRng);

      // Insert via native execCommand — TinyMCE tracks this via MutationObserver
      const inserted = document.execCommand('insertText', false, expansion + suffix);
      if (!inserted) {
        // Fallback: TinyMCE's own insertContent (treats input as HTML — escape it)
        const escaped = (expansion + suffix)
          .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
          .replace(/\n/g, '<br>');
        editor.selection.setContent(escaped);
      }

      editor.nodeChanged();
      editor.fire('change');
      return true;
    } catch {
      return false;
    }
  }

  function replaceInInput(el, shortcode, expansion, triggerChar, includesTrigger) {
    const value = el.value;
    const cursorPos = el.selectionStart;

    // The shortcode + trigger char ends at cursor
    const charsToRemove = shortcode.length + (includesTrigger ? 1 : 0);
    const start = cursorPos - charsToRemove;

    if (start < 0) return;

    const before = value.slice(0, start);
    const after = value.slice(cursorPos);

    // Append trigger char after expansion if it's not a space (e.g. punctuation stays)
    const suffix = includesTrigger ? '' : triggerChar;
    const newValue = before + expansion + suffix + after;
    const newCursor = before.length + expansion.length + suffix.length;

    // React/Vue compatibility: use native setter
    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(el), 'value'
    )?.set || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;

    if (nativeInputValueSetter) {
      nativeInputValueSetter.call(el, newValue);
    } else {
      el.value = newValue;
    }

    el.setSelectionRange(newCursor, newCursor);

    // Dispatch events for framework compatibility
    el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, data: expansion }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function replaceInContentEditable(shortcode, expansion, triggerChar, includesTrigger) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;

    const range = sel.getRangeAt(0);
    if (!range.collapsed) return; // Don't expand if there's a selection

    const container = range.startContainer;
    if (container.nodeType !== Node.TEXT_NODE) return;

    const text = container.textContent;
    const offset = range.startOffset;

    // The shortcode + trigger char ends at offset
    const charsToRemove = shortcode.length + (includesTrigger ? 1 : 0);
    const start = offset - charsToRemove;

    if (start < 0) return;

    // Verify the shortcode is actually there
    const candidate = text.slice(start, offset - (includesTrigger ? 1 : 0));
    if (candidate !== shortcode) return;

    const suffix = includesTrigger ? '' : triggerChar;
    const replacementText = expansion + suffix;

    // Select the shortcode (+ trigger) range
    const deleteRange = document.createRange();
    deleteRange.setStart(container, start);
    deleteRange.setEnd(container, offset);

    sel.removeAllRanges();
    sel.addRange(deleteRange);

    // Insert the expansion — execCommand works best across contenteditable implementations
    const inserted = document.execCommand('insertText', false, replacementText);
    if (!inserted) {
      // Fallback: manual DOM manipulation
      deleteRange.deleteContents();
      const textNode = document.createTextNode(replacementText);
      deleteRange.insertNode(textNode);
      // Move cursor to end of inserted text
      const newRange = document.createRange();
      newRange.setStartAfter(textNode);
      newRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(newRange);
    }
  }

  // ─── Visual indicator ─────────────────────────────────────────────────────

  let indicatorEl = null;
  let indicatorTimer = null;

  function showExpansionIndicator(el, label) {
    if (!indicatorEl) {
      indicatorEl = document.createElement('div');
      indicatorEl.id = 'textwatery-indicator';
      indicatorEl.style.cssText = `
        position: fixed;
        z-index: 2147483647;
        background: #0284C7;
        color: #fff;
        font-family: system-ui, -apple-system, sans-serif;
        font-size: 12px;
        font-weight: 500;
        padding: 4px 10px;
        border-radius: 6px;
        pointer-events: none;
        box-shadow: 0 2px 8px rgba(0,0,0,0.18);
        opacity: 0;
        transition: opacity 0.15s ease;
        white-space: nowrap;
        max-width: 220px;
        overflow: hidden;
        text-overflow: ellipsis;
      `;
      document.body.appendChild(indicatorEl);
    }

    const rect = el.getBoundingClientRect();
    const top = Math.max(4, rect.top - 34);
    const left = Math.min(rect.left, window.innerWidth - 230);

    indicatorEl.textContent = `Expanded: ${label}`;
    indicatorEl.style.top = top + 'px';
    indicatorEl.style.left = left + 'px';
    indicatorEl.style.opacity = '1';

    clearTimeout(indicatorTimer);
    indicatorTimer = setTimeout(() => {
      if (indicatorEl) indicatorEl.style.opacity = '0';
    }, 1800);
  }

  // ─── Google Docs support ─────────────────────────────────────────────────────
  // Google Docs uses a hidden about:blank iframe to capture keyboard events,
  // and renders text on a <canvas>. We cannot replace text directly.
  // Strategy: detect shortcode → copy expansion to clipboard → show "Ctrl+V" toast.

  function isGoogleDocsInputIframe() {
    try {
      return (
        window.location.href === 'about:blank' &&
        window.parent !== window &&
        window.parent.location.hostname === 'docs.google.com'
      );
    } catch {
      return false;
    }
  }

  function initGoogleDocs() {
    // Window-level capture runs before Google Docs' own handlers in this iframe
    window.addEventListener('keydown', onKeyDownGoogleDocs, true);
  }

  function onKeyDownGoogleDocs(e) {
    if (!enabled || !e.isTrusted) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    // Navigation / deletion resets buffer
    if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown',
         'Home','End','Delete','Escape','PageUp','PageDown'].includes(e.key)) {
      resetBuffer();
      return;
    }

    if (e.key === 'Backspace') {
      typingBuffer = typingBuffer.slice(0, -1);
      return;
    }

    if (e.key.length !== 1) return;

    appendToBuffer(e.key);

    if (TRIGGER_CHARS.has(e.key)) {
      const bufWithoutTrigger = typingBuffer.slice(0, -1);
      const matched = findMatch(bufWithoutTrigger);
      if (matched) {
        resetBuffer();
        expandGoogleDocs(matched);
      } else if (WORD_BREAK_CHARS.has(e.key)) {
        resetBuffer();
      }
    }
  }

  function findMatch(bufferWithoutTrigger) {
    if (!snippets.length || !bufferWithoutTrigger) return null;
    let matched = null;
    for (const snippet of snippets) {
      const sc = snippet.shortcode;
      if (!sc) continue;
      if (bufferWithoutTrigger === sc || bufferWithoutTrigger.endsWith(sc)) {
        if (bufferWithoutTrigger.length > sc.length) {
          const charBefore = bufferWithoutTrigger[bufferWithoutTrigger.length - sc.length - 1];
          if (!WORD_BREAK_CHARS.has(charBefore)) continue;
        }
        if (!matched || sc.length > matched.shortcode.length) {
          matched = snippet;
        }
      }
    }
    return matched;
  }

  async function expandGoogleDocs(snippet) {
    let clipboardOk = false;
    try {
      await navigator.clipboard.writeText(snippet.body);
      clipboardOk = true;
    } catch {
      // Clipboard write failed — show error hint
    }
    showGoogleDocsToast(snippet.shortcode, clipboardOk);
  }

  function showGoogleDocsToast(shortcode, clipboardOk) {
    // Toast must be in the PARENT (main Google Docs) window since the iframe is off-screen
    const parentDoc = window.parent.document;
    parentDoc.getElementById('tw-gdocs-toast')?.remove();

    const toast = parentDoc.createElement('div');
    toast.id = 'tw-gdocs-toast';
    toast.style.cssText = `
      position: fixed;
      bottom: 28px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 2147483647;
      background: ${clipboardOk ? '#0284C7' : '#dc2626'};
      color: #fff;
      font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
      font-size: 14px;
      font-weight: 500;
      padding: 12px 20px 12px 16px;
      border-radius: 10px;
      box-shadow: 0 6px 24px rgba(0,0,0,0.28);
      display: flex;
      align-items: center;
      gap: 10px;
      white-space: nowrap;
      animation: tw-slide-up 0.2s ease;
    `;

    if (clipboardOk) {
      toast.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" style="flex-shrink:0"><polyline points="20 6 9 17 4 12"/></svg>
        <span><strong>${shortcode}</strong> kopieret til udklipsholder</span>
        <span style="opacity:0.8">— tryk</span>
        <kbd style="background:rgba(255,255,255,0.25);padding:2px 8px;border-radius:5px;font-family:inherit;font-size:13px;border:1px solid rgba(255,255,255,0.3)">Ctrl+V</kbd>
        <span style="opacity:0.8">for at indsætte</span>
        <button id="tw-gdocs-close" style="background:none;border:none;color:#fff;font-size:20px;cursor:pointer;padding:0 0 0 6px;line-height:1;opacity:0.7;margin-left:4px">×</button>
      `;
    } else {
      toast.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" style="flex-shrink:0"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
        <span>Kunne ikke kopiere snippet — klik i dokumentet og prøv igen</span>
      `;
    }

    // Inject keyframes into parent document if not already there
    if (!parentDoc.getElementById('tw-keyframes')) {
      const style = parentDoc.createElement('style');
      style.id = 'tw-keyframes';
      style.textContent = '@keyframes tw-slide-up{from{opacity:0;transform:translateX(-50%) translateY(10px)}to{opacity:1;transform:translateX(-50%) translateY(0)}}';
      parentDoc.head.appendChild(style);
    }

    parentDoc.body.appendChild(toast);
    parentDoc.getElementById('tw-gdocs-close')?.addEventListener('click', () => toast.remove());
    setTimeout(() => toast.remove(), clipboardOk ? 12000 : 5000);
  }

  // ─── Boot ─────────────────────────────────────────────────────────────────

  if (window.location.href.startsWith('chrome-extension://')) {
    // Skip extension pages
  } else if (isGoogleDocsInputIframe()) {
    // Google Docs keyboard input iframe — use clipboard-based expansion
    loadSnippets();
    chrome.runtime.onMessage.addListener(handleMessage);
    initGoogleDocs();
  } else {
    init();
  }
})();
