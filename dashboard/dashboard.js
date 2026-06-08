/**
 * TextWatery — Dashboard Script
 * Full snippet management: CRUD, folders, import/export, settings, Supabase sync.
 */

'use strict';

// ─── State ────────────────────────────────────────────────────────────────────

let allSnippets = [];
let allFolders = [];
let settings = {};
let currentView = 'snippets';
let editingSnippetId = null;
let editingFolderId = null;
let searchQuery = '';
let folderFilter = '';

// Supabase state
let supabase = null;
let supabaseSession = null;

// ─── DOM refs ──────────────────────────────────────────────────────────────────

const navItems = document.querySelectorAll('.nav-item');
const views = document.querySelectorAll('.view');

// Snippets
const snippetBadge = document.getElementById('snippetBadge');
const snippetSearch = document.getElementById('snippetSearch');
const folderFilter$ = document.getElementById('folderFilter');
const addSnippetBtn = document.getElementById('addSnippetBtn');
const editorPanel = document.getElementById('editorPanel');
const editorTitleEl = document.getElementById('editorTitle');
const closeEditorBtn = document.getElementById('closeEditorBtn');
const cancelEditorBtn = document.getElementById('cancelEditorBtn');
const saveEditorBtn = document.getElementById('saveEditorBtn');
const editorShortcode = document.getElementById('editorShortcode');
const editorTitle2 = document.getElementById('editorTitle2');
const editorBody = document.getElementById('editorBody');
const editorFolder = document.getElementById('editorFolder');
const snippetTableBody = document.getElementById('snippetTableBody');

// Folders
const addFolderBtn = document.getElementById('addFolderBtn');
const folderGrid = document.getElementById('folderGrid');
const folderModal = document.getElementById('folderModal');
const folderModalTitle = document.getElementById('folderModalTitle');
const closeFolderModal = document.getElementById('closeFolderModal');
const cancelFolderModal = document.getElementById('cancelFolderModal');
const saveFolderModal = document.getElementById('saveFolderModal');
const folderName = document.getElementById('folderName');

// Import / Export
const exportBtn = document.getElementById('exportBtn');
const importBtn = document.getElementById('importBtn');
const importFileInput = document.getElementById('importFileInput');
const importResult = document.getElementById('importResult');

// Settings
const settingEnabled = document.getElementById('settingEnabled');
const settingIndicator = document.getElementById('settingIndicator');
const globalToggle = document.getElementById('globalToggle');

// Sync
const syncStatus = document.getElementById('syncStatus');
const syncLoginPanel = document.getElementById('syncLoginPanel');
const syncAuthenticatedPanel = document.getElementById('syncAuthenticatedPanel');
const supabaseUrlInput = document.getElementById('supabaseUrl');
const supabaseKeyInput = document.getElementById('supabaseKey');
const saveSupabaseBtn = document.getElementById('saveSupabaseBtn');
const clearSupabaseBtn = document.getElementById('clearSupabaseBtn');
const supabaseAuthPanel = document.getElementById('supabaseAuthPanel');
const syncEmailInput = document.getElementById('syncEmail');
const syncPasswordInput = document.getElementById('syncPassword');
const syncError = document.getElementById('syncError');
const signInBtn = document.getElementById('signInBtn');
const signUpBtn = document.getElementById('signUpBtn');
const syncNowBtn = document.getElementById('syncNowBtn');
const signOutBtn = document.getElementById('signOutBtn');
const syncUserEmail = document.getElementById('syncUserEmail');

// Toast
const toastEl = document.getElementById('toast');

// ─── Init ──────────────────────────────────────────────────────────────────────

async function init() {
  await loadData();
  bindNavigation();
  bindSnippets();
  bindFolders();
  bindImportExport();
  bindSettings();
  bindSync();
  renderAll();
}

async function loadData() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'GET_ALL_DATA' }, (response) => {
      if (!response) { resolve(); return; }
      allSnippets = response.snippets || [];
      allFolders = response.folders || [];
      settings = response.settings || {};
      resolve();
    });
  });
}

// ─── Navigation ───────────────────────────────────────────────────────────────

function bindNavigation() {
  navItems.forEach((item) => {
    item.addEventListener('click', () => {
      const view = item.dataset.view;
      switchView(view);
    });
  });
}

function switchView(view) {
  currentView = view;
  navItems.forEach((n) => n.classList.toggle('active', n.dataset.view === view));
  views.forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
}

// ─── Snippet rendering ────────────────────────────────────────────────────────

function getFilteredSnippets() {
  let list = allSnippets;
  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    list = list.filter(
      (s) =>
        s.shortcode?.toLowerCase().includes(q) ||
        s.title?.toLowerCase().includes(q) ||
        s.body?.toLowerCase().includes(q)
    );
  }
  if (folderFilter) {
    list = list.filter((s) => s.folderId === folderFilter);
  }
  return list;
}

function renderAll() {
  renderFolderOptions();
  renderSnippetTable();
  renderFolderGrid();
  updateSettingsUI();
  updateSyncUI();
}

function renderFolderOptions() {
  // Populate folder filter selects
  const filterOptions = '<option value="">All folders</option>' +
    allFolders.map((f) => `<option value="${escHtml(f.id)}">${escHtml(f.name)}</option>`).join('');
  folderFilter$.innerHTML = filterOptions;
  folderFilter$.value = folderFilter;

  const editorFolderOptions = '<option value="">No folder</option>' +
    allFolders.map((f) => `<option value="${escHtml(f.id)}">${escHtml(f.name)}</option>`).join('');
  editorFolder.innerHTML = editorFolderOptions;
}

function renderSnippetTable() {
  const filtered = getFilteredSnippets();
  snippetBadge.textContent = allSnippets.length;

  if (filtered.length === 0) {
    snippetTableBody.innerHTML = `<tr class="empty-row"><td colspan="5">${
      searchQuery ? 'No snippets match your search.' : 'No snippets yet — create your first one above.'
    }</td></tr>`;
    return;
  }

  snippetTableBody.innerHTML = filtered.map((s) => {
    const folder = allFolders.find((f) => f.id === s.folderId);
    return `
      <tr data-id="${s.id}">
        <td><span class="code-chip">${escHtml(s.shortcode)}</span></td>
        <td>${escHtml(s.title || '')}</td>
        <td><span class="preview-text">${escHtml((s.body || '').slice(0, 60))}</span></td>
        <td>${folder ? `<span class="folder-chip">${escHtml(folder.name)}</span>` : '<span style="color:var(--gray-300)">—</span>'}</td>
        <td>
          <div class="row-actions">
            <button class="icon-btn edit-snippet" data-id="${s.id}" title="Edit">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
              </svg>
            </button>
            <button class="icon-btn delete delete-snippet" data-id="${s.id}" title="Delete">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/>
                <path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/>
              </svg>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  snippetTableBody.querySelectorAll('.edit-snippet').forEach((btn) => {
    btn.addEventListener('click', () => openEditor(btn.dataset.id));
  });

  snippetTableBody.querySelectorAll('.delete-snippet').forEach((btn) => {
    btn.addEventListener('click', () => deleteSnippet(btn.dataset.id));
  });
}

// ─── Snippet editor ───────────────────────────────────────────────────────────

function openEditor(snippetId) {
  editingSnippetId = snippetId || null;

  if (snippetId) {
    const s = allSnippets.find((x) => x.id === snippetId);
    if (!s) return;
    editorTitleEl.textContent = 'Edit snippet';
    editorShortcode.value = s.shortcode || '';
    editorTitle2.value = s.title || '';
    editorBody.value = s.body || '';
    editorFolder.value = s.folderId || '';
  } else {
    editorTitleEl.textContent = 'New snippet';
    editorShortcode.value = '';
    editorTitle2.value = '';
    editorBody.value = '';
    editorFolder.value = '';
  }

  editorPanel.style.display = 'block';
  editorShortcode.focus();
  editorPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function closeEditor() {
  editorPanel.style.display = 'none';
  editingSnippetId = null;
}

function saveEditor() {
  const shortcode = editorShortcode.value.trim();
  const title = editorTitle2.value.trim();
  const body = editorBody.value;
  const folderId = editorFolder.value || null;

  if (!shortcode) {
    editorShortcode.focus();
    showToast('Shortcode is required.');
    return;
  }

  const snippet = {
    id: editingSnippetId || generateId(),
    shortcode,
    title: title || shortcode,
    body,
    folderId
  };

  chrome.runtime.sendMessage({ type: 'SAVE_SNIPPET', snippet }, (response) => {
    if (response?.ok) {
      allSnippets = response.snippets;
      closeEditor();
      renderSnippetTable();
      showToast(editingSnippetId ? 'Snippet updated.' : 'Snippet created.');
    }
  });
}

function deleteSnippet(id) {
  if (!confirm('Delete this snippet?')) return;
  chrome.runtime.sendMessage({ type: 'DELETE_SNIPPET', id }, (response) => {
    if (response?.ok) {
      allSnippets = response.snippets;
      if (editingSnippetId === id) closeEditor();
      renderSnippetTable();
      showToast('Snippet deleted.');
    }
  });
}

function bindSnippets() {
  addSnippetBtn.addEventListener('click', () => openEditor(null));
  closeEditorBtn.addEventListener('click', closeEditor);
  cancelEditorBtn.addEventListener('click', closeEditor);
  saveEditorBtn.addEventListener('click', saveEditor);

  editorBody.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) saveEditor();
  });

  snippetSearch.addEventListener('input', () => {
    searchQuery = snippetSearch.value;
    renderSnippetTable();
  });

  folderFilter$.addEventListener('change', () => {
    folderFilter = folderFilter$.value;
    renderSnippetTable();
  });
}

// ─── Folder management ────────────────────────────────────────────────────────

function renderFolderGrid() {
  if (allFolders.length === 0) {
    folderGrid.innerHTML = '<div class="empty-state">No folders yet. Create one to group your snippets.</div>';
    return;
  }

  folderGrid.innerHTML = allFolders.map((f) => {
    const count = allSnippets.filter((s) => s.folderId === f.id).length;
    return `
      <div class="folder-card" data-folder-id="${f.id}">
        <div class="folder-card-icon">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
          </svg>
        </div>
        <div class="folder-card-name">${escHtml(f.name)}</div>
        <div class="folder-card-count">${count} snippet${count !== 1 ? 's' : ''}</div>
        <div class="folder-card-actions">
          <button class="btn btn-ghost btn-sm edit-folder" data-id="${f.id}" style="font-size:12px;height:26px;padding:0 10px;">Edit</button>
          <button class="btn btn-danger btn-sm delete-folder" data-id="${f.id}" style="font-size:12px;height:26px;padding:0 10px;">Delete</button>
        </div>
      </div>
    `;
  }).join('');

  folderGrid.querySelectorAll('.edit-folder').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openFolderModal(btn.dataset.id);
    });
  });

  folderGrid.querySelectorAll('.delete-folder').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteFolder(btn.dataset.id);
    });
  });

  folderGrid.querySelectorAll('.folder-card').forEach((card) => {
    card.addEventListener('click', () => {
      folderFilter = card.dataset.folderId;
      switchView('snippets');
      folderFilter$.value = folderFilter;
      renderSnippetTable();
    });
  });
}

function openFolderModal(folderId) {
  editingFolderId = folderId || null;
  if (folderId) {
    const f = allFolders.find((x) => x.id === folderId);
    folderName.value = f?.name || '';
    folderModalTitle.textContent = 'Edit folder';
  } else {
    folderName.value = '';
    folderModalTitle.textContent = 'New folder';
  }
  folderModal.style.display = 'flex';
  setTimeout(() => folderName.focus(), 80);
}

function closeFolderModalFn() {
  folderModal.style.display = 'none';
  editingFolderId = null;
}

function saveFolderModalFn() {
  const name = folderName.value.trim();
  if (!name) { folderName.focus(); return; }

  const folder = {
    id: editingFolderId || generateId(),
    name,
    triggerMode: 'word_break'
  };

  chrome.runtime.sendMessage({ type: 'SAVE_FOLDER', folder }, (response) => {
    if (response?.ok) {
      allFolders = response.folders;
      closeFolderModalFn();
      renderFolderGrid();
      renderFolderOptions();
      showToast(editingFolderId ? 'Folder updated.' : 'Folder created.');
    }
  });
}

function deleteFolder(id) {
  const folder = allFolders.find((f) => f.id === id);
  if (!confirm(`Delete folder "${folder?.name || id}"? Snippets in it will be unassigned.`)) return;

  chrome.runtime.sendMessage({ type: 'DELETE_FOLDER', id }, (response) => {
    if (response?.ok) {
      allFolders = response.folders;
      allSnippets = response.snippets;
      if (folderFilter === id) folderFilter = '';
      renderFolderGrid();
      renderFolderOptions();
      renderSnippetTable();
      showToast('Folder deleted.');
    }
  });
}

function bindFolders() {
  addFolderBtn.addEventListener('click', () => openFolderModal(null));
  closeFolderModal.addEventListener('click', closeFolderModalFn);
  cancelFolderModal.addEventListener('click', closeFolderModalFn);
  saveFolderModal.addEventListener('click', saveFolderModalFn);
  folderModal.addEventListener('click', (e) => {
    if (e.target === folderModal) closeFolderModalFn();
  });
  folderName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') saveFolderModalFn();
    if (e.key === 'Escape') closeFolderModalFn();
  });
}

// ─── Import / Export ──────────────────────────────────────────────────────────

function bindImportExport() {
  exportBtn.addEventListener('click', exportData);
  importBtn.addEventListener('click', () => importFileInput.click());
  importFileInput.addEventListener('change', handleImportFile);
}

function exportData() {
  const data = {
    version: 1,
    exportedAt: new Date().toISOString(),
    snippets: allSnippets,
    folders: allFolders
  };

  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `textwatery-export-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Snippets exported.');
}

function handleImportFile(e) {
  const file = e.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const data = JSON.parse(ev.target.result);
      const importSnippets = data.snippets || (Array.isArray(data) ? data : []);
      const importFolders = data.folders || [];

      if (!Array.isArray(importSnippets)) throw new Error('Invalid format');

      chrome.runtime.sendMessage(
        { type: 'IMPORT_DATA', snippets: importSnippets, folders: importFolders },
        (response) => {
          if (response?.ok) {
            allSnippets = response.snippets;
            allFolders = response.folders;
            renderAll();
            importResult.textContent = `Imported ${response.imported} new snippet${response.imported !== 1 ? 's' : ''}.`;
            importResult.style.display = 'block';
            setTimeout(() => { importResult.style.display = 'none'; }, 4000);
          }
        }
      );
    } catch {
      importResult.textContent = 'Invalid file format. Please use a TextWatery JSON export.';
      importResult.style.background = '#fee2e2';
      importResult.style.borderColor = '#fecaca';
      importResult.style.color = '#dc2626';
      importResult.style.display = 'block';
    }
  };
  reader.readAsText(file);
  // Reset input so same file can be re-imported
  importFileInput.value = '';
}

// ─── Settings ─────────────────────────────────────────────────────────────────

function updateSettingsUI() {
  settingEnabled.checked = settings.enabled !== false;
  settingIndicator.checked = settings.showIndicator !== false;
  globalToggle.checked = settings.enabled !== false;

  supabaseUrlInput.value = settings.supabaseUrl || '';
  supabaseKeyInput.value = settings.supabaseAnonKey || '';
}

function saveSetting(key, value) {
  settings[key] = value;
  chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings }, () => {
    globalToggle.checked = settings.enabled !== false;
  });
}

function bindSettings() {
  settingEnabled.addEventListener('change', () => saveSetting('enabled', settingEnabled.checked));
  settingIndicator.addEventListener('change', () => saveSetting('showIndicator', settingIndicator.checked));
  globalToggle.addEventListener('change', () => {
    settingEnabled.checked = globalToggle.checked;
    saveSetting('enabled', globalToggle.checked);
  });
}

// ─── Supabase sync ────────────────────────────────────────────────────────────

function updateSyncUI() {
  const hasConfig = !!(settings.supabaseUrl && settings.supabaseAnonKey);

  if (hasConfig) {
    supabaseAuthPanel.style.display = 'block';
  } else {
    supabaseAuthPanel.style.display = 'none';
  }

  if (supabaseSession) {
    syncStatus.textContent = 'Synced';
    syncStatus.className = 'badge badge-success';
    syncLoginPanel.style.display = 'none';
    syncAuthenticatedPanel.style.display = 'block';
    syncUserEmail.textContent = `Signed in as ${supabaseSession.user?.email || '—'}`;
  } else {
    syncStatus.textContent = 'Local only';
    syncStatus.className = 'badge badge-info';
    syncLoginPanel.style.display = 'block';
    syncAuthenticatedPanel.style.display = 'none';
  }
}

function initSupabase() {
  const url = settings.supabaseUrl;
  const key = settings.supabaseAnonKey;
  if (!url || !key) return;

  // Supabase JS is loaded via CDN script tag — check if available
  if (typeof window.supabase?.createClient === 'function') {
    supabase = window.supabase.createClient(url, key);

    // Restore session from storage
    chrome.storage.local.get('supabaseSession', (data) => {
      if (data.supabaseSession) {
        supabaseSession = data.supabaseSession;
        updateSyncUI();
      }
    });
  }
}

function showSyncError(msg) {
  syncError.textContent = msg;
  syncError.style.display = 'block';
}

function hideSyncError() {
  syncError.style.display = 'none';
}

async function handleSignIn() {
  if (!supabase) {
    showSyncError('Please save your Supabase URL and key first.');
    return;
  }
  hideSyncError();

  const email = syncEmailInput.value.trim();
  const password = syncPasswordInput.value;

  if (!email || !password) {
    showSyncError('Email and password are required.');
    return;
  }

  signInBtn.disabled = true;
  signInBtn.textContent = 'Signing in…';

  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    supabaseSession = data.session;
    await chrome.storage.local.set({ supabaseSession });
    updateSyncUI();
    showToast('Signed in successfully.');
    await syncNow();
  } catch (err) {
    showSyncError(err.message || 'Sign in failed.');
  } finally {
    signInBtn.disabled = false;
    signInBtn.textContent = 'Sign in';
  }
}

async function handleSignUp() {
  if (!supabase) {
    showSyncError('Please save your Supabase URL and key first.');
    return;
  }
  hideSyncError();

  const email = syncEmailInput.value.trim();
  const password = syncPasswordInput.value;

  if (!email || !password) {
    showSyncError('Email and password are required.');
    return;
  }

  signUpBtn.disabled = true;
  signUpBtn.textContent = 'Creating account…';

  try {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw error;
    supabaseSession = data.session;
    if (supabaseSession) {
      await chrome.storage.local.set({ supabaseSession });
      updateSyncUI();
      showToast('Account created and signed in.');
    } else {
      showSyncError('Account created! Check your email to confirm before signing in.');
    }
  } catch (err) {
    showSyncError(err.message || 'Sign up failed.');
  } finally {
    signUpBtn.disabled = false;
    signUpBtn.textContent = 'Create account';
  }
}

async function handleSignOut() {
  if (supabase) {
    await supabase.auth.signOut().catch(() => {});
  }
  supabaseSession = null;
  await chrome.storage.local.remove('supabaseSession');
  updateSyncUI();
  showToast('Signed out.');
}

async function syncNow() {
  if (!supabase || !supabaseSession) {
    showToast('Not connected to Supabase.');
    return;
  }

  syncNowBtn.disabled = true;
  syncNowBtn.textContent = 'Syncing…';

  try {
    const userId = supabaseSession.user.id;

    // Upsert local snippets to Supabase
    if (allSnippets.length > 0) {
      const rows = allSnippets.map((s) => ({
        id: s.id,
        user_id: userId,
        shortcode: s.shortcode,
        title: s.title,
        body: s.body,
        folder_id: s.folderId || null,
        created_at: s.createdAt,
        updated_at: s.updatedAt
      }));
      await supabase.from('snippets').upsert(rows, { onConflict: 'id' });
    }

    // Fetch snippets from Supabase (merge)
    const { data: remoteSnippets, error } = await supabase
      .from('snippets')
      .select('*')
      .eq('user_id', userId);

    if (error) throw error;

    if (remoteSnippets?.length) {
      const localIds = new Set(allSnippets.map((s) => s.id));
      const newRemote = remoteSnippets
        .filter((r) => !localIds.has(r.id))
        .map((r) => ({
          id: r.id,
          shortcode: r.shortcode,
          title: r.title,
          body: r.body,
          folderId: r.folder_id,
          createdAt: r.created_at,
          updatedAt: r.updated_at
        }));

      if (newRemote.length > 0) {
        allSnippets = [...allSnippets, ...newRemote];
        await new Promise((resolve) => {
          chrome.runtime.sendMessage(
            { type: 'REPLACE_ALL_DATA', snippets: allSnippets, folders: allFolders },
            resolve
          );
        });
        renderSnippetTable();
        showToast(`Synced — ${newRemote.length} new snippet${newRemote.length !== 1 ? 's' : ''} from cloud.`);
      } else {
        showToast('All snippets are up to date.');
      }
    } else {
      showToast('All snippets are up to date.');
    }
  } catch (err) {
    showToast('Sync error: ' + (err.message || 'Unknown error'));
  } finally {
    syncNowBtn.disabled = false;
    syncNowBtn.textContent = 'Sync now';
  }
}

function bindSync() {
  saveSupabaseBtn.addEventListener('click', () => {
    settings.supabaseUrl = supabaseUrlInput.value.trim();
    settings.supabaseAnonKey = supabaseKeyInput.value.trim();
    settings.supabaseEnabled = !!(settings.supabaseUrl && settings.supabaseAnonKey);
    chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings }, () => {
      initSupabase();
      updateSyncUI();
      showToast('Supabase settings saved.');
    });
  });

  clearSupabaseBtn.addEventListener('click', () => {
    supabaseUrlInput.value = '';
    supabaseKeyInput.value = '';
    settings.supabaseUrl = '';
    settings.supabaseAnonKey = '';
    settings.supabaseEnabled = false;
    supabase = null;
    supabaseSession = null;
    chrome.storage.local.remove('supabaseSession');
    chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings }, () => {
      updateSyncUI();
      showToast('Supabase settings cleared.');
    });
  });

  signInBtn.addEventListener('click', handleSignIn);
  signUpBtn.addEventListener('click', handleSignUp);
  signOutBtn.addEventListener('click', handleSignOut);
  syncNowBtn.addEventListener('click', syncNow);

  syncPasswordInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleSignIn();
  });
}

// ─── Toast ────────────────────────────────────────────────────────────────────

let toastTimer = null;

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.style.display = 'block';
  // Force reflow
  void toastEl.offsetWidth;
  toastEl.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('visible');
    setTimeout(() => { toastEl.style.display = 'none'; }, 200);
  }, 2800);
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
