/**
 * TextWatery — Popup Script
 * Manages the popup UI: list, search, quick create/edit/delete, toggle.
 */

'use strict';

// ─── State ────────────────────────────────────────────────────────────────────

let allSnippets = [];
let allFolders = [];
let settings = {};
let editingId = null;
let searchQuery = '';

// ─── DOM refs ──────────────────────────────────────────────────────────────────

const enableToggle = document.getElementById('enableToggle');
const statusBar = document.getElementById('statusBar');
const statusText = document.getElementById('statusText');
const snippetCountEl = document.getElementById('snippetCount');
const searchInput = document.getElementById('searchInput');
const snippetList = document.getElementById('snippetList');
const loadingState = document.getElementById('loadingState');
const emptyState = document.getElementById('emptyState');
const newSnippetArea = document.getElementById('newSnippetArea');
const newSnippetBtn = document.getElementById('newSnippetBtn');
const cancelNewBtn = document.getElementById('cancelNewBtn');
const saveNewBtn = document.getElementById('saveNewBtn');
const openDashboardBtn = document.getElementById('openDashboardBtn');
const newShortcode = document.getElementById('newShortcode');
const newTitle = document.getElementById('newTitle');
const newBody = document.getElementById('newBody');

// ─── Init ──────────────────────────────────────────────────────────────────────

async function init() {
  await loadData();
  bindEvents();
}

async function loadData() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'GET_ALL_DATA' }, (response) => {
      if (chrome.runtime.lastError || !response) {
        loadingState.style.display = 'none';
        emptyState.style.display = 'flex';
        resolve();
        return;
      }
      allSnippets = response.snippets || [];
      allFolders = response.folders || [];
      settings = response.settings || { enabled: true, showIndicator: true };

      enableToggle.checked = settings.enabled !== false;
      updateStatusBar();
      renderSnippets();
      loadingState.style.display = 'none';
      resolve();
    });
  });
}

// ─── Rendering ────────────────────────────────────────────────────────────────

function getFilteredSnippets() {
  if (!searchQuery) return allSnippets;
  const q = searchQuery.toLowerCase();
  return allSnippets.filter(
    (s) =>
      s.shortcode?.toLowerCase().includes(q) ||
      s.title?.toLowerCase().includes(q) ||
      s.body?.toLowerCase().includes(q)
  );
}

function renderSnippets() {
  const filtered = getFilteredSnippets();

  snippetCountEl.textContent = allSnippets.length;

  // Remove existing snippet items
  const existing = snippetList.querySelectorAll('.snippet-item');
  existing.forEach((el) => el.remove());

  if (filtered.length === 0) {
    emptyState.style.display = 'flex';
    return;
  }

  emptyState.style.display = 'none';

  filtered.forEach((snippet) => {
    if (editingId === snippet.id) {
      snippetList.appendChild(renderEditRow(snippet));
    } else {
      snippetList.appendChild(renderSnippetRow(snippet));
    }
  });
}

function renderSnippetRow(snippet) {
  const item = document.createElement('div');
  item.className = 'snippet-item';
  item.dataset.id = snippet.id;

  item.innerHTML = `
    <span class="snippet-code" title="${escHtml(snippet.shortcode)}">${escHtml(snippet.shortcode)}</span>
    <div class="snippet-info">
      <div class="snippet-title">${escHtml(snippet.title || 'Untitled')}</div>
      <div class="snippet-preview">${escHtml((snippet.body || '').slice(0, 60))}</div>
    </div>
    <div class="snippet-actions">
      <button class="icon-btn edit" title="Edit" data-id="${snippet.id}">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
        </svg>
      </button>
      <button class="icon-btn delete" title="Delete" data-id="${snippet.id}">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/>
          <path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/>
        </svg>
      </button>
    </div>
  `;

  item.querySelector('.edit').addEventListener('click', (e) => {
    e.stopPropagation();
    startEdit(snippet.id);
  });

  item.querySelector('.delete').addEventListener('click', (e) => {
    e.stopPropagation();
    deleteSnippet(snippet.id);
  });

  return item;
}

function renderEditRow(snippet) {
  const item = document.createElement('div');
  item.className = 'snippet-item editing';
  item.dataset.id = snippet.id;

  item.innerHTML = `
    <div class="form-row">
      <input type="text" class="input-field shortcode-field edit-shortcode" value="${escHtml(snippet.shortcode)}" placeholder="/shortcode" />
      <input type="text" class="input-field edit-title" value="${escHtml(snippet.title || '')}" placeholder="Title" />
    </div>
    <textarea class="input-field textarea-field edit-body" rows="3">${escHtml(snippet.body || '')}</textarea>
    <div class="form-actions">
      <button class="btn btn-ghost edit-cancel">Cancel</button>
      <button class="btn btn-primary edit-save">Save</button>
    </div>
  `;

  item.querySelector('.edit-cancel').addEventListener('click', () => {
    editingId = null;
    renderSnippets();
  });

  item.querySelector('.edit-save').addEventListener('click', () => {
    const sc = item.querySelector('.edit-shortcode').value.trim();
    const title = item.querySelector('.edit-title').value.trim();
    const body = item.querySelector('.edit-body').value;

    if (!sc) {
      item.querySelector('.edit-shortcode').focus();
      return;
    }

    saveSnippet({
      ...snippet,
      shortcode: sc,
      title: title || sc,
      body
    });
  });

  return item;
}

// ─── CRUD operations ──────────────────────────────────────────────────────────

function saveSnippet(snippet) {
  chrome.runtime.sendMessage({ type: 'SAVE_SNIPPET', snippet }, (response) => {
    if (response?.ok) {
      allSnippets = response.snippets;
      editingId = null;
      renderSnippets();
    }
  });
}

function deleteSnippet(id) {
  chrome.runtime.sendMessage({ type: 'DELETE_SNIPPET', id }, (response) => {
    if (response?.ok) {
      allSnippets = response.snippets;
      if (editingId === id) editingId = null;
      renderSnippets();
    }
  });
}

function startEdit(id) {
  editingId = id;
  closeNewForm();
  renderSnippets();
  // Scroll to the editing row
  const row = snippetList.querySelector(`[data-id="${id}"]`);
  if (row) row.scrollIntoView({ block: 'nearest' });
}

// ─── New snippet form ────────────────────────────────────────────────────────

function openNewForm() {
  editingId = null;
  renderSnippets();
  newSnippetArea.style.display = 'flex';
  newShortcode.value = '';
  newTitle.value = '';
  newBody.value = '';
  newShortcode.focus();
}

function closeNewForm() {
  newSnippetArea.style.display = 'none';
}

function createNewSnippet() {
  const shortcode = newShortcode.value.trim();
  const title = newTitle.value.trim();
  const body = newBody.value;

  if (!shortcode) {
    newShortcode.focus();
    return;
  }

  const snippet = {
    id: generateId(),
    shortcode,
    title: title || shortcode,
    body,
    folderId: null
  };

  saveSnippet(snippet);
  closeNewForm();
}

// ─── Status bar ───────────────────────────────────────────────────────────────

function updateStatusBar() {
  const on = settings.enabled !== false;
  enableToggle.checked = on;
  if (on) {
    statusBar.classList.remove('disabled');
    statusText.innerHTML = `Active — <span id="snippetCount">${allSnippets.length}</span> snippets`;
  } else {
    statusBar.classList.add('disabled');
    statusText.innerHTML = `<span id="snippetCount">${allSnippets.length}</span> snippets — disabled`;
  }
}

// ─── Event bindings ───────────────────────────────────────────────────────────

function bindEvents() {
  enableToggle.addEventListener('change', () => {
    settings.enabled = enableToggle.checked;
    chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings }, () => {
      updateStatusBar();
    });
  });

  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    editingId = null;
    renderSnippets();
  });

  newSnippetBtn.addEventListener('click', () => {
    if (newSnippetArea.style.display === 'none') {
      openNewForm();
    } else {
      closeNewForm();
    }
  });

  cancelNewBtn.addEventListener('click', closeNewForm);

  saveNewBtn.addEventListener('click', createNewSnippet);

  newBody.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      createNewSnippet();
    }
  });

  openDashboardBtn.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html') });
    window.close();
  });

  document.getElementById('openGuideBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('guide/guide.html') });
    window.close();
  });

  // Listen for updates from background
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'SNIPPETS_UPDATED') {
      allSnippets = msg.snippets || [];
      renderSnippets();
      updateStatusBar();
    }
    if (msg.type === 'SETTINGS_UPDATED') {
      settings = msg.settings || settings;
      updateStatusBar();
    }
  });
}

// ─── Utilities ────────────────────────────────────────────────────────────────

function escHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function generateId() {
  return ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, (c) =>
    (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)
  );
}

// ─── Boot ─────────────────────────────────────────────────────────────────────

init();
