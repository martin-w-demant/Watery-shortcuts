/**
 * TextWatery — Background Service Worker
 * Manages storage, snippet sync, and message routing.
 */

'use strict';

// ─── Default data ────────────────────────────────────────────────────────────

const DEFAULT_SNIPPETS = [
  {
    id: crypto.randomUUID(),
    shortcode: '/ty',
    title: 'Thank You',
    body: 'Thank you so much for reaching out! I appreciate your message and will get back to you as soon as possible.',
    folderId: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  },
  {
    id: crypto.randomUUID(),
    shortcode: '/addr',
    title: 'My Address',
    body: '123 Ocean View Drive\nCopenhagen, DK-1050\nDenmark',
    folderId: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  },
  {
    id: crypto.randomUUID(),
    shortcode: '/brb',
    title: 'Be Right Back',
    body: "I'll be right back shortly — give me just a moment!",
    folderId: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  },
  {
    id: crypto.randomUUID(),
    shortcode: '/sig',
    title: 'Email Signature',
    body: 'Best regards,\nMartin\nTextWatery Team\nhttps://watery.com',
    folderId: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }
];

const DEFAULT_FOLDERS = [
  {
    id: crypto.randomUUID(),
    name: 'Personal',
    triggerMode: 'word_break',
    createdAt: new Date().toISOString()
  }
];

const DEFAULT_SETTINGS = {
  enabled: true,
  showIndicator: true,
  supabaseUrl: '',
  supabaseAnonKey: '',
  supabaseEnabled: false
};

// ─── Install / Upgrade ───────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') {
    await chrome.storage.sync.set({
      snippets: DEFAULT_SNIPPETS,
      folders: DEFAULT_FOLDERS,
      settings: DEFAULT_SETTINGS
    });
    console.log('[TextWatery] Extension installed. Default snippets loaded.');
  } else if (details.reason === 'update') {
    // Merge in any new settings keys without overwriting user data
    const existing = await chrome.storage.sync.get('settings');
    const merged = { ...DEFAULT_SETTINGS, ...(existing.settings || {}) };
    await chrome.storage.sync.set({ settings: merged });
    console.log('[TextWatery] Extension updated.');
  }
});

// ─── Message handler ──────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  switch (msg.type) {

    case 'GET_SNIPPETS':
      chrome.storage.sync.get(['snippets', 'settings']).then((data) => {
        sendResponse({
          snippets: data.snippets || [],
          settings: data.settings || DEFAULT_SETTINGS
        });
      });
      return true; // Keep channel open for async response

    case 'SAVE_SNIPPET': {
      const snippet = msg.snippet;
      chrome.storage.sync.get('snippets').then(async (data) => {
        let snippets = data.snippets || [];
        const idx = snippets.findIndex((s) => s.id === snippet.id);
        if (idx >= 0) {
          snippets[idx] = { ...snippet, updatedAt: new Date().toISOString() };
        } else {
          snippets.push({ ...snippet, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
        }
        await chrome.storage.sync.set({ snippets });
        broadcastToTabs({ type: 'SNIPPETS_UPDATED', snippets });
        sendResponse({ ok: true, snippets });
      });
      return true;
    }

    case 'DELETE_SNIPPET': {
      const id = msg.id;
      chrome.storage.sync.get('snippets').then(async (data) => {
        const snippets = (data.snippets || []).filter((s) => s.id !== id);
        await chrome.storage.sync.set({ snippets });
        broadcastToTabs({ type: 'SNIPPETS_UPDATED', snippets });
        sendResponse({ ok: true, snippets });
      });
      return true;
    }

    case 'SAVE_FOLDER': {
      const folder = msg.folder;
      chrome.storage.sync.get('folders').then(async (data) => {
        let folders = data.folders || [];
        const idx = folders.findIndex((f) => f.id === folder.id);
        if (idx >= 0) {
          folders[idx] = folder;
        } else {
          folders.push({ ...folder, createdAt: new Date().toISOString() });
        }
        await chrome.storage.sync.set({ folders });
        sendResponse({ ok: true, folders });
      });
      return true;
    }

    case 'DELETE_FOLDER': {
      const folderId = msg.id;
      chrome.storage.sync.get(['folders', 'snippets']).then(async (data) => {
        const folders = (data.folders || []).filter((f) => f.id !== folderId);
        // Unassign snippets from deleted folder
        const snippets = (data.snippets || []).map((s) =>
          s.folderId === folderId ? { ...s, folderId: null } : s
        );
        await chrome.storage.sync.set({ folders, snippets });
        broadcastToTabs({ type: 'SNIPPETS_UPDATED', snippets });
        sendResponse({ ok: true, folders, snippets });
      });
      return true;
    }

    case 'GET_ALL_DATA':
      chrome.storage.sync.get(['snippets', 'folders', 'settings']).then((data) => {
        sendResponse({
          snippets: data.snippets || [],
          folders: data.folders || [],
          settings: data.settings || DEFAULT_SETTINGS
        });
      });
      return true;

    case 'SAVE_SETTINGS': {
      const settings = msg.settings;
      chrome.storage.sync.set({ settings }).then(async () => {
        broadcastToTabs({ type: 'SETTINGS_UPDATED', settings });
        sendResponse({ ok: true });
      });
      return true;
    }

    case 'IMPORT_DATA': {
      const { snippets: importSnippets, folders: importFolders } = msg;
      chrome.storage.sync.get(['snippets', 'folders']).then(async (data) => {
        // Merge: skip duplicates by id
        const existingIds = new Set((data.snippets || []).map((s) => s.id));
        const newSnippets = importSnippets.filter((s) => !existingIds.has(s.id));

        const existingFolderIds = new Set((data.folders || []).map((f) => f.id));
        const newFolders = (importFolders || []).filter((f) => !existingFolderIds.has(f.id));

        const snippets = [...(data.snippets || []), ...newSnippets];
        const folders = [...(data.folders || []), ...newFolders];

        await chrome.storage.sync.set({ snippets, folders });
        broadcastToTabs({ type: 'SNIPPETS_UPDATED', snippets });
        sendResponse({ ok: true, imported: newSnippets.length, snippets, folders });
      });
      return true;
    }

    case 'REPLACE_ALL_DATA': {
      const { snippets, folders } = msg;
      chrome.storage.sync.set({ snippets, folders }).then(() => {
        broadcastToTabs({ type: 'SNIPPETS_UPDATED', snippets });
        sendResponse({ ok: true });
      });
      return true;
    }

    case 'EXPANSION_EVENT':
      // Forward to guide page if open
      broadcastToExtensionPages(msg);
      sendResponse({ ok: true });
      return true;

    default:
      sendResponse({ ok: false, error: 'Unknown message type' });
  }
});

// ─── Storage change listener ──────────────────────────────────────────────────

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'sync') return;
  // If snippets changed from another device (sync), broadcast to active tabs
  if (changes.snippets) {
    const snippets = changes.snippets.newValue || [];
    broadcastToTabs({ type: 'SNIPPETS_UPDATED', snippets });
  }
  if (changes.settings) {
    const settings = changes.settings.newValue || DEFAULT_SETTINGS;
    broadcastToTabs({ type: 'SETTINGS_UPDATED', settings });
  }
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function broadcastToExtensionPages(msg) {
  try {
    const views = chrome.extension.getViews({ type: 'tab' });
    for (const view of views) {
      if (view.chrome && view.chrome.runtime) {
        // Can't directly message extension views from service worker — use tabs approach
      }
    }
    // Broadcast to all tabs that are extension pages (guide, dashboard)
    const tabs = await chrome.tabs.query({ url: chrome.runtime.getURL('*') });
    for (const tab of tabs) {
      chrome.tabs.sendMessage(tab.id, msg).catch(() => {});
    }
  } catch {
    // Ignore
  }
}

async function broadcastToTabs(msg) {
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (tab.id && tab.url && !tab.url.startsWith('chrome://') && !tab.url.startsWith('chrome-extension://')) {
        chrome.tabs.sendMessage(tab.id, msg).catch(() => {
          // Tab may not have content script — ignore errors
        });
      }
    }
  } catch {
    // Ignore errors in broadcast
  }
}
