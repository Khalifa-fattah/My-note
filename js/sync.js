/* مفكرتي — المزامنة عبر GitHub Gist (نصوص وبيانات تنظيمية فقط، بدون ملفات الوسائط)
   - رمز وصول شخصي (Classic) بصلاحية gist فقط، يُحفظ محلياً على الجهاز.
   - Gist سري باسم الوصف mufakkirati-sync وملف mufakkirati.json.
   - الدمج بالمعرّف: لكل ملاحظة/موضوع ختم زمني، وعلامات حذف (tombstones)، فلا تُفقد بيانات أي جهاز. */
const SYNC_TOKEN_KEY = 'mufakkirati_gist_token';
const SYNC_GIST_KEY = 'mufakkirati_gist_id';
const SYNC_LAST_KEY = 'mufakkirati_gist_last';
const SYNC_DEVICE_KEY = 'mufakkirati_device_id';
const SYNC_FILE = 'mufakkirati.json';
const SYNC_DESC = 'mufakkirati-sync';
const TOMBSTONE_TTL = 90 * 86400000;
const DEFAULT_NOTE_IDS = new Set(['n1']);
const DEFAULT_THREAD_IDS = new Set(['ideas', 'tasks', 'links', 'reading']);

let syncing = false;
let syncTimer = null;
let syncStatusText = '';

function syncGet(key) { try { return localStorage.getItem(key) || ''; } catch (error) { return ''; } }
function syncSet(key, value) { try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch (error) {} }

function syncDeviceId() {
  let id = syncGet(SYNC_DEVICE_KEY);
  if (!id) { id = 'dev_' + Math.random().toString(36).slice(2, 10); syncSet(SYNC_DEVICE_KEY, id); }
  return id;
}

/* ---------- الأختام والتغييرات ---------- */
function stableStringify(value) {
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().filter(key => value[key] !== undefined)
      .map(key => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

function quickHash(text) {
  let h1 = 5381, h2 = 52711;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = (h1 * 33) ^ code;
    h2 = (h2 * 33) ^ code;
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + text.length.toString(36);
}

function syncNote(note) {
  const { source, preview, ...rest } = note;
  if (source || preview || note.attachment) rest.attachment = true;
  return rest;
}

function syncThread(thread) {
  return { id: thread.id, title: thread.title, icon: thread.icon || '', pinned: Boolean(thread.pinned), lastTime: thread.lastTime || '' };
}

function ensureSyncMeta() {
  if (!state.syncMeta || typeof state.syncMeta !== 'object') state.syncMeta = {};
  const meta = state.syncMeta;
  meta.notes = meta.notes || {};
  meta.threads = meta.threads || {};
  meta.dead = meta.dead || {};
  meta.dead.notes = meta.dead.notes || {};
  meta.dead.threads = meta.dead.threads || {};
  return meta;
}

function resetSyncMeta() {
  delete state.syncMeta;
}

/** يحدّث أختام العناصر المتغيرة ويسجّل علامات الحذف */
function touchChanged(now = Date.now()) {
  const meta = ensureSyncMeta();
  const seenNotes = new Set();
  const seenThreads = new Set();
  state.threads.forEach(thread => {
    seenThreads.add(thread.id);
    const threadHash = quickHash(stableStringify(syncThread(thread)));
    const threadMeta = meta.threads[thread.id];
    if (!threadMeta) {
      meta.threads[thread.id] = { h: threadHash, t: DEFAULT_THREAD_IDS.has(thread.id) ? 0 : now };
      delete meta.dead.threads[thread.id];
    } else if (threadMeta.h !== threadHash) {
      threadMeta.h = threadHash;
      threadMeta.t = now;
    }
    thread.notes.forEach(note => {
      seenNotes.add(note.id);
      const noteHash = quickHash(stableStringify({ ...syncNote(note), _th: thread.id }));
      const noteMeta = meta.notes[note.id];
      if (!noteMeta) {
        meta.notes[note.id] = { h: noteHash, t: DEFAULT_NOTE_IDS.has(note.id) ? 0 : now };
        delete meta.dead.notes[note.id];
      } else if (noteMeta.h !== noteHash) {
        noteMeta.h = noteHash;
        noteMeta.t = now;
      }
    });
  });
  Object.keys(meta.notes).forEach(id => {
    if (!seenNotes.has(id)) { meta.dead.notes[id] = now; delete meta.notes[id]; }
  });
  Object.keys(meta.threads).forEach(id => {
    if (!seenThreads.has(id)) { meta.dead.threads[id] = now; delete meta.threads[id]; }
  });
  ['notes', 'threads'].forEach(kind => {
    Object.keys(meta.dead[kind]).forEach(id => {
      if (now - meta.dead[kind][id] > TOMBSTONE_TTL) delete meta.dead[kind][id];
    });
  });
  return meta;
}

/* ---------- الحمولة ---------- */
function buildPayload() {
  const meta = ensureSyncMeta();
  const threads = [];
  const notes = [];
  state.threads.forEach(thread => {
    threads.push({ ...syncThread(thread), t: meta.threads[thread.id]?.t || 0 });
    thread.notes.forEach(note => {
      notes.push({ threadId: thread.id, t: meta.notes[note.id]?.t || 0, n: syncNote(note) });
    });
  });
  return {
    v: 2,
    savedAt: new Date().toISOString(),
    device: syncDeviceId(),
    threads,
    notes,
    deleted: { notes: { ...meta.dead.notes }, threads: { ...meta.dead.threads } }
  };
}

function canonicalPayload(payload) {
  const byId = (a, b) => String(a.id || a.n?.id).localeCompare(String(b.id || b.n?.id));
  return stableStringify({
    threads: [...(payload.threads || [])].sort(byId),
    notes: [...(payload.notes || [])].sort(byId),
    deleted: payload.deleted || {}
  });
}

/* ---------- الدمج ---------- */
function mergeRemote(remote) {
  const meta = ensureSyncMeta();
  const remoteDead = remote.deleted || {};
  const remoteDeadNotes = remoteDead.notes || {};
  const remoteDeadThreads = remoteDead.threads || {};
  let changed = false;
  const stamps = { notes: {}, threads: {} };

  /* المواضيع */
  const remoteThreads = new Map((remote.threads || []).map(item => [item.id, item]));
  const allThreadIds = new Set([...state.threads.map(t => t.id), ...remoteThreads.keys()]);
  const removedThreads = new Set();
  allThreadIds.forEach(id => {
    const local = state.threads.find(t => t.id === id);
    const incoming = remoteThreads.get(id);
    const localStamp = meta.threads[id]?.t ?? 0;
    const deadStamp = Math.max(remoteDeadThreads[id] || 0, meta.dead.threads[id] || 0);
    if (local && incoming) {
      if (deadStamp > Math.max(localStamp, incoming.t || 0)) { removedThreads.add(id); return; }
      if ((incoming.t || 0) > localStamp) {
        local.title = incoming.title; local.icon = incoming.icon; local.lastTime = incoming.lastTime;
        if (incoming.pinned) local.pinned = true; else delete local.pinned;
        stamps.threads[id] = incoming.t || 0;
        changed = true;
      } else stamps.threads[id] = localStamp;
    } else if (local) {
      if (deadStamp > localStamp) { removedThreads.add(id); return; }
      stamps.threads[id] = localStamp;
    } else if (incoming) {
      if (deadStamp > (incoming.t || 0)) return;
      const created = { id, title: incoming.title, icon: incoming.icon || 'chat', lastTime: incoming.lastTime || '', notes: [] };
      if (incoming.pinned) created.pinned = true;
      state.threads.push(created);
      stamps.threads[id] = incoming.t || 0;
      changed = true;
    }
  });
  if (removedThreads.size) {
    state.threads = state.threads.filter(thread => {
      if (!removedThreads.has(thread.id)) return true;
      thread.notes.forEach(note => { if (note.reminderAt) Platform.cancelReminder(note.id); });
      meta.dead.threads[thread.id] = Math.max(remoteDeadThreads[thread.id] || 0, meta.dead.threads[thread.id] || 0);
      return false;
    });
    changed = true;
  }

  /* الملاحظات */
  const localNotes = new Map();
  state.threads.forEach(thread => thread.notes.forEach(note => localNotes.set(note.id, { note, thread })));
  const remoteNotes = new Map((remote.notes || []).map(item => [item.n?.id, item]).filter(([id]) => id));
  const allNoteIds = new Set([...localNotes.keys(), ...remoteNotes.keys()]);
  allNoteIds.forEach(id => {
    const local = localNotes.get(id);
    const incoming = remoteNotes.get(id);
    const localStamp = meta.notes[id]?.t ?? 0;
    const incomingStamp = incoming?.t || 0;
    const deadStamp = Math.max(remoteDeadNotes[id] || 0, meta.dead.notes[id] || 0);
    const targetThread = incoming && state.threads.find(t => t.id === incoming.threadId);

    if (local && incoming && targetThread) {
      if (deadStamp > Math.max(localStamp, incomingStamp)) {
        removeLocalNote(id, local, deadStamp); changed = true; return;
      }
      if (incomingStamp > localStamp) {
        const merged = { ...incoming.n };
        ['source', 'preview', 'reminderAt'].forEach(key => { if (local.note[key] && !merged[key]) merged[key] = local.note[key]; });
        if (!incoming.n.reminderAt && local.note.reminderAt) { Platform.cancelReminder(id); delete merged.reminderAt; }
        if (local.thread.id !== targetThread.id) {
          local.thread.notes = local.thread.notes.filter(note => note.id !== id);
          targetThread.notes.push(merged);
        } else {
          local.thread.notes[local.thread.notes.indexOf(local.note)] = merged;
        }
        stamps.notes[id] = incomingStamp;
        changed = true;
      } else stamps.notes[id] = localStamp;
    } else if (local) {
      if (deadStamp > localStamp) { removeLocalNote(id, local, deadStamp); changed = true; return; }
      stamps.notes[id] = localStamp;
    } else if (incoming && targetThread) {
      if (deadStamp > incomingStamp) return;
      targetThread.notes.push({ ...incoming.n });
      stamps.notes[id] = incomingStamp;
      changed = true;
    }
  });

  if (changed) {
    state.threads.forEach(thread => {
      const order = new Map(thread.notes.map((note, index) => [note.id, index]));
      thread.notes.sort((a, b) => {
        const da = parseNoteDate(a)?.getTime();
        const db = parseNoteDate(b)?.getTime();
        if (da != null && db != null && da !== db) return da - db;
        return order.get(a.id) - order.get(b.id);
      });
    });
    if (!state.threads.some(thread => thread.id === state.activeThreadId)) state.activeThreadId = state.threads[0]?.id;
  }

  /* أعد حساب البصمات مع الاحتفاظ بالأختام المختارة */
  const newMeta = { notes: {}, threads: {}, dead: meta.dead };
  state.threads.forEach(thread => {
    newMeta.threads[thread.id] = { h: quickHash(stableStringify(syncThread(thread))), t: stamps.threads[thread.id] ?? meta.threads[thread.id]?.t ?? Date.now() };
    thread.notes.forEach(note => {
      newMeta.notes[note.id] = {
        h: quickHash(stableStringify({ ...syncNote(note), _th: thread.id })),
        t: stamps.notes[note.id] ?? meta.notes[note.id]?.t ?? Date.now()
      };
    });
  });
  Object.entries(remoteDeadNotes).forEach(([id, t]) => {
    if (!newMeta.notes[id] && (newMeta.dead.notes[id] || 0) < t) newMeta.dead.notes[id] = t;
  });
  Object.entries(remoteDeadThreads).forEach(([id, t]) => {
    if (!newMeta.threads[id] && (newMeta.dead.threads[id] || 0) < t) newMeta.dead.threads[id] = t;
  });
  state.syncMeta = newMeta;
  return changed;
}

function removeLocalNote(id, entry, deadStamp) {
  entry.thread.notes = entry.thread.notes.filter(note => note.id !== id);
  if (entry.note.reminderAt) Platform.cancelReminder(id);
  ensureSyncMeta().dead.notes[id] = deadStamp;
}

/* ---------- واجهة GitHub ---------- */
class SyncError extends Error {}

async function ghFetch(path, options = {}, useAuth = true) {
  const token = syncGet(SYNC_TOKEN_KEY);
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(options.headers || {}) };
  if (useAuth) headers.Authorization = 'Bearer ' + token;
  if (options.body) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(path.startsWith('http') ? path : 'https://api.github.com' + path, { ...options, headers });
  } catch (error) {
    throw new SyncError('تعذر الاتصال بالإنترنت');
  }
  if (response.status === 401) throw new SyncError('الرمز غير صالح أو منتهي');
  if (response.status === 403 || response.status === 429) throw new SyncError('رفض GitHub الطلب (صلاحية الرمز أو حد الطلبات)');
  if (response.status === 404) throw new SyncError('NOT_FOUND');
  if (!response.ok) throw new SyncError('خطأ من GitHub (' + response.status + ')');
  return response;
}

async function readGistFile(gist) {
  const file = gist.files?.[SYNC_FILE];
  if (!file) return null;
  let text = file.content;
  if (file.truncated || text == null) {
    const response = await ghFetch(file.raw_url, {}, false);
    text = await response.text();
  }
  try { return JSON.parse(text); } catch (error) { throw new SyncError('ملف المزامنة تالف'); }
}

async function findGist() {
  const savedId = syncGet(SYNC_GIST_KEY);
  if (savedId) {
    try { return await (await ghFetch('/gists/' + savedId)).json(); }
    catch (error) { if (error.message !== 'NOT_FOUND') throw error; syncSet(SYNC_GIST_KEY, ''); }
  }
  for (let page = 1; page <= 5; page += 1) {
    const list = await (await ghFetch('/gists?per_page=100&page=' + page)).json();
    const match = list.find(item => item.description === SYNC_DESC && item.files?.[SYNC_FILE]);
    if (match) {
      syncSet(SYNC_GIST_KEY, match.id);
      return await (await ghFetch('/gists/' + match.id)).json();
    }
    if (list.length < 100) break;
  }
  return null;
}

/* ---------- التنفيذ ---------- */
function syncConnected() { return Boolean(syncGet(SYNC_TOKEN_KEY)); }

function setSyncStatus(text) {
  syncStatusText = text;
  renderSyncPanel();
}

async function syncNow(manual = false) {
  if (!syncConnected()) { if (manual) showToast('أدخل رمز GitHub أولاً', 'error'); return false; }
  if (syncing) return false;
  if (window.checklistEdit) { scheduleSync(8000); return false; }
  if (!navigator.onLine) { setSyncStatus('غير متصل بالإنترنت'); return false; }
  syncing = true;
  window.clearTimeout(syncTimer);
  setSyncStatus('جارٍ المزامنة...');
  try {
    touchChanged();
    let gist = await findGist();
    let remote = gist ? await readGistFile(gist) : null;
    if (remote && remote.v === 2) {
      if (mergeRemote(remote)) {
        stateDirty = true;
        await flushState();
        renderAll();
        if (typeof restoreReminders === 'function') restoreReminders();
      }
    }
    touchChanged();
    const payload = buildPayload();
    const same = remote && remote.v === 2 && canonicalPayload(remote) === canonicalPayload(payload);
    if (!gist) {
      const created = await (await ghFetch('/gists', {
        method: 'POST',
        body: JSON.stringify({ description: SYNC_DESC, public: false, files: { [SYNC_FILE]: { content: JSON.stringify(payload) } } })
      })).json();
      syncSet(SYNC_GIST_KEY, created.id);
    } else if (!same) {
      await ghFetch('/gists/' + gist.id, {
        method: 'PATCH',
        body: JSON.stringify({ files: { [SYNC_FILE]: { content: JSON.stringify(payload) } } })
      });
    }
    const now = new Date().toISOString();
    syncSet(SYNC_LAST_KEY, now);
    stateDirty = true;
    await flushState();
    setSyncStatus('');
    if (manual) showToast('تمت المزامنة');
    return true;
  } catch (error) {
    const message = error instanceof SyncError && error.message !== 'NOT_FOUND' ? error.message : 'تعذرت المزامنة';
    setSyncStatus(message);
    if (manual) showToast(message, 'error');
    return false;
  } finally {
    syncing = false;
  }
}

function scheduleSync(delay = 5000) {
  if (!syncConnected() || syncing) return;
  window.clearTimeout(syncTimer);
  syncTimer = window.setTimeout(() => syncNow(false), delay);
}

async function saveSyncToken() {
  const input = document.getElementById('sync-token');
  const token = (input?.value || '').trim();
  if (!/^(ghp_|github_pat_|gho_)?[A-Za-z0-9_]{20,}$/.test(token)) {
    showToast('أدخل رمز GitHub صحيحاً', 'error');
    return;
  }
  syncSet(SYNC_TOKEN_KEY, token);
  syncSet(SYNC_GIST_KEY, '');
  if (input) input.value = '';
  const ok = await syncNow(true);
  if (!ok && !syncConnected()) return;
  renderSyncPanel();
}

async function disconnectSync() {
  const confirmed = await appConfirm('فصل المزامنة', 'سيُحذف الرمز من هذا الجهاز فقط. تبقى ملاحظاتك هنا كما هي وكذلك النسخة في Gist.', 'فصل');
  if (!confirmed) return;
  window.clearTimeout(syncTimer);
  syncSet(SYNC_TOKEN_KEY, '');
  syncSet(SYNC_GIST_KEY, '');
  syncSet(SYNC_LAST_KEY, '');
  setSyncStatus('');
  showToast('تم فصل المزامنة');
}

function renderSyncPanel() {
  const statusEl = document.getElementById('sync-status');
  if (!statusEl) return;
  const connected = syncConnected();
  const last = syncGet(SYNC_LAST_KEY);
  let text;
  if (!connected) text = 'غير مرتبط';
  else if (syncStatusText) text = syncStatusText;
  else text = last ? 'آخر مزامنة: ' + (typeof relativeWhen === 'function' ? relativeWhen(new Date(last)) : new Date(last).toLocaleString('ar')) : 'مرتبط — لم تتم مزامنة بعد';
  statusEl.textContent = text;
  document.getElementById('sync-connect-group')?.classList.toggle('hidden', connected);
  document.getElementById('sync-connected-group')?.classList.toggle('hidden', !connected);
}

function initSync() {
  renderSyncPanel();
  if (syncConnected()) window.setTimeout(() => syncNow(false), 1500);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !syncConnected()) return;
    const last = Date.parse(syncGet(SYNC_LAST_KEY) || 0);
    if (Date.now() - last > 30000) scheduleSync(800);
  });
}
