/* مفكرتي — المنطق الأساسي: الحالة والتخزين والمواضيع والمحرر. (الفقاعات والتفاعل في chat.js، الأدوات في tools.js، الإعدادات في settings.js) */
const STORAGE_KEY = 'mufakkirati_notes_v3';
const $ = id => document.getElementById(id);

const defaultData = {
  activeThreadId: 'ideas',
  threads: [
    {
      id: 'ideas',
      title: 'أفكار المشاريع',
      icon: 'lightbulb',
      lastTime: '8:01 ص',
      notes: [
        {
          id: 'n1',
          type: 'text',
          dateGroup: 'أمس',
          time: '8:51 م',
          text: 'فكرة تطبيق بسيط لحفظ الملاحظات الشخصية على شكل محادثة سريعة مع تصنيف تلقائي للروابط والمهام اليومية بدون تعقيد.',
          pinned: true
        }
      ]
    },
    {
      id: 'tasks',
      title: 'مهام اليوم',
      icon: 'checklist',
      lastTime: 'اليوم',
      notes: []
    },
    {
      id: 'links',
      title: 'روابط ومقالات',
      icon: 'bookmark',
      lastTime: 'اليوم',
      notes: []
    },
    {
      id: 'reading',
      title: 'قائمة القراءة والكتب',
      icon: 'menu_book',
      lastTime: 'اليوم',
      notes: []
    }
  ]
};

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>'"]/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  }[character]));
}

function safeWebUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '#';
  } catch (error) {
    return '#';
  }
}

function isValidState(value) {
  return value && Array.isArray(value.threads) && value.threads.length > 0 &&
    value.threads.every(thread => thread && typeof thread.id === 'string' &&
      typeof thread.title === 'string' && Array.isArray(thread.notes));
}

/* ---------- التاريخ والوقت ---------- */
function parseNoteDate(note) {
  if (note?.createdAt) {
    const direct = new Date(note.createdAt);
    if (!Number.isNaN(direct.getTime())) return direct;
  }
  const match = /(\d{12,})/.exec(String(note?.id || ''));
  if (match) {
    const fromId = new Date(Number(match[1]));
    if (!Number.isNaN(fromId.getTime()) && fromId.getFullYear() > 2020) return fromId;
  }
  return null;
}

function formatClock(date) {
  const hours = date.getHours();
  return `${hours % 12 || 12}:${String(date.getMinutes()).padStart(2, '0')} ${hours >= 12 ? 'م' : 'ص'}`;
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function arabicDate(date, options) {
  try {
    return new Intl.DateTimeFormat('ar-u-nu-latn-ca-gregory', options).format(date);
  } catch (error) {
    return date.toLocaleDateString('ar', options);
  }
}

function dayLabel(date) {
  const diff = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86400000);
  if (diff === 0) return 'اليوم';
  if (diff === 1) return 'أمس';
  if (diff > 1 && diff < 7) return arabicDate(date, { weekday: 'long' });
  return arabicDate(date, { day: 'numeric', month: 'long', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}

function noteDayLabel(note) {
  const date = parseNoteDate(note);
  return date ? dayLabel(date) : (note.dateGroup || '');
}

function noteTimeLabel(note) {
  const date = parseNoteDate(note);
  return date ? formatClock(date) : (note.time || '');
}

function makeNote(type, extra = {}) {
  const now = new Date();
  return {
    id: 'note_' + now.getTime() + '_' + Math.random().toString(36).slice(2, 6),
    type,
    createdAt: now.toISOString(),
    dateGroup: 'اليوم',
    time: formatClock(now),
    ...extra
  };
}

function normalizeState(value) {
  value.threads.forEach(thread => {
    if (!Array.isArray(thread.notes)) thread.notes = [];
    thread.notes.forEach(note => {
      if (!note.createdAt) {
        const date = parseNoteDate(note);
        if (date) note.createdAt = date.toISOString();
      }
      if (note.type === 'checklist') {
        if (!Array.isArray(note.items)) note.items = [];
        note.items.forEach(item => { if (!Array.isArray(item.subitems)) item.subitems = []; });
        if (!note.title) note.title = 'قائمة مهام';
      }
    });
  });
  return value;
}

function activeThread() {
  return state.threads.find(thread => thread.id === state.activeThreadId) || state.threads[0];
}

function findNote(noteId) {
  return activeThread()?.notes.find(note => note.id === noteId);
}

/* ---------- الحالة ---------- */
let state = JSON.parse(JSON.stringify(defaultData));
try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    const parsed = JSON.parse(saved);
    if (isValidState(parsed)) state = parsed;
  }
} catch (e) {}
normalizeState(state);

if (!state.threads.some(thread => thread.id === state.activeThreadId)) {
  state.activeThreadId = state.threads[0].id;
}

let currentFilter = 'all';
let composerMode = 'text';
let pendingLinkImage = '';
let linkRecognitionTimer = null;
let pendingAttachment = null;
let checklistDraft = [];
let mediaRecorder = null;
let voiceChunks = [];
let voiceHoldActive = false;

/* ---------- عناصر الواجهة العامة ---------- */
function showEl(el) {
  if (!el) return;
  el.classList.remove('hidden');
  el.classList.add('flex');
}

function hideEl(el) {
  if (!el) return;
  el.classList.add('hidden');
  el.classList.remove('flex');
}

function showToast(message, tone = 'normal') {
  const toast = $('app-toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.remove('hidden');
  toast.style.backgroundColor = tone === 'error' ? '#dc2626' : '';
  toast.style.color = tone === 'error' ? '#ffffff' : '';
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.add('hidden'), 2800);
}

/* ---------- زر الرجوع في أندرويد: يغلق النافذة العلوية بدل الخروج من التطبيق ---------- */
const overlayStack = [];
let nativeBackActive = false;
let exitPromptOpen = false;
const historyQueue = [];
let historyBusy = false;

function runHistoryQueue() {
  if (historyBusy) return;
  const op = historyQueue.shift();
  if (!op) return;
  if (op === 'push') {
    try { history.pushState({ overlay: true }, ''); } catch (error) {}
    runHistoryQueue();
  } else {
    historyBusy = true;
    try { history.back(); } catch (error) { historyBusy = false; }
    window.setTimeout(() => {
      if (historyBusy) { historyBusy = false; runHistoryQueue(); }
    }, 500);
  }
}

function pushOverlay(id, close) {
  if (overlayStack.some(item => item.id === id)) return;
  overlayStack.push({ id, close });
  if (nativeBackActive) return;
  historyQueue.push('push');
  runHistoryQueue();
}

function popOverlay(id) {
  const index = overlayStack.findIndex(item => item.id === id);
  if (index < 0) return;
  overlayStack.splice(index, 1);
  if (nativeBackActive) return;
  historyQueue.push('back');
  runHistoryQueue();
}

function closeTopOverlay() {
  const top = overlayStack[overlayStack.length - 1];
  if (!top) return false;
  top.close(false);
  return true;
}

/* أندرويد: زر/إيماءة الرجوع تغلق النافذة العليا، وإن لم توجد نافذة تظهر نافذة تأكيد الخروج */
async function handleNativeBack() {
  if (closeTopOverlay()) return;
  if (exitPromptOpen) return;
  exitPromptOpen = true;
  const confirmed = await appConfirm('الخروج من التطبيق', 'هل تريد الخروج من مفكرتي؟', 'خروج');
  exitPromptOpen = false;
  if (confirmed) {
    await flushState();
    Platform.exitApp();
  }
}

window.addEventListener('popstate', () => {
  if (historyBusy) {
    historyBusy = false;
    runHistoryQueue();
    return;
  }
  const top = overlayStack.pop();
  if (top) top.close(true);
});

/* يمنع نقرة الإفلات بعد الضغط الطويل من تفعيل زر في القائمة التي ظهرت تحت الإصبع */
function guardMenu(id) {
  const el = $(id);
  if (!el) return;
  el.classList.add('menu-guard');
  window.setTimeout(() => el.classList.remove('menu-guard'), 500);
}

function openOverlay(id, closeFn) {
  showEl($(id));
  pushOverlay(id, closeFn);
}

function closeOverlay(id, fromHistory) {
  hideEl($(id));
  if (fromHistory !== true) popOverlay(id);
}

/* ---------- نوافذ الحوار ---------- */
function appAlert(title, message) {
  return appDialog({ title, message, confirmText: 'حسنًا' });
}

function appConfirm(title, message, confirmText = 'متابعة') {
  return appDialog({ title, message, confirmText, cancelText: 'إلغاء' });
}

function appPrompt(title, message, value = '') {
  return appDialog({ title, message, confirmText: 'حفظ', cancelText: 'إلغاء', input: true, value });
}

function appDialog(options) {
  const dialog = $('app-dialog');
  const input = $('app-dialog-input');
  $('app-dialog-title').textContent = options.title;
  $('app-dialog-message').textContent = options.message;
  $('app-dialog-confirm').textContent = options.confirmText || 'متابعة';
  $('app-dialog-cancel').textContent = options.cancelText || 'إلغاء';
  $('app-dialog-cancel').classList.toggle('hidden', !options.cancelText);
  input.classList.toggle('hidden', !options.input);
  input.value = options.value || '';
  const panel = $('app-dialog-panel');
  panel?.classList.toggle('max-w-sm', !options.input);
  panel?.classList.toggle('max-w-xl', Boolean(options.input));
  const fitDialogInput = () => {
    const limit = Math.round(window.innerHeight * 0.6);
    input.style.maxHeight = `${limit}px`;
    input.style.height = 'auto';
    input.style.height = `${Math.min(limit, Math.max(160, input.scrollHeight))}px`;
  };
  if (options.input) {
    input.rows = 8;
    input.oninput = fitDialogInput;
  }

  return new Promise(resolve => {
    let settled = false;
    const finish = (accepted, fromHistory) => {
      if (settled) return;
      settled = true;
      hideEl(dialog);
      $('app-dialog-confirm').onclick = null;
      $('app-dialog-cancel').onclick = null;
      input.oninput = null;
      dialog.onclick = null;
      if (fromHistory !== true) popOverlay('app-dialog');
      resolve(accepted ? (options.input ? input.value.trim() : true) : false);
    };
    $('app-dialog-confirm').onclick = () => finish(true);
    $('app-dialog-cancel').onclick = () => finish(false);
    dialog.onclick = event => { if (event.target === dialog) finish(false); };
    showEl(dialog);
    pushOverlay('app-dialog', fromHistory => finish(false, fromHistory));
    if (options.input) { fitDialogInput(); input.focus(); }
  });
}

/* ---------- التخزين: IndexedDB أساسي مع حفظ مؤجل ----------
   الحالة الخفيفة (نصوص وإعدادات) في مخزن app، والمرفقات الثقيلة (source/preview)
   في مخزن blobs منفصل بحيث لا تُعاد كتابتها مع كل حفظ. */
let dbPromise = null;
let saveTimer = null;
let stateDirty = false;
let blobsReady = false;
const blobSigs = new Map();

function openDataStore() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open('mufakkirati-db', 2);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('app')) db.createObjectStore('app');
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { dbPromise = null; reject(request.error); };
    });
  }
  return dbPromise;
}

function idbRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function blobSig(note) {
  return (note.source || '').length + ':' + (note.preview || '').length;
}

function hasHeavy(note) {
  return Boolean(note && (note.source || note.preview));
}

/* نسخة بلا مرفقات ثقيلة للتخزين الخفيف */
function lightState() {
  return {
    ...state,
    threads: state.threads.map(thread => ({
      ...thread,
      notes: thread.notes.map(note => {
        if (!hasHeavy(note)) return note;
        const { source, preview, ...rest } = note;
        return { ...rest, attachment: true };
      })
    }))
  };
}

async function loadPersistentState() {
  try {
    const db = await openDataStore();
    const record = await idbRequest(db.transaction('app', 'readonly').objectStore('app').get('current-state'));
    if (isValidState(record)) {
      state = normalizeState(record);
      if (!state.threads.some(thread => thread.id === state.activeThreadId)) {
        state.activeThreadId = state.threads[0].id;
      }
    }
    await hydrateBlobs(db);
    /* ترحيل الحالة القديمة: مرفقات مضمّنة داخل JSON تُنقل إلى مخزن blobs عند أول حفظ */
    const needsMigration = state.threads.some(thread => thread.notes.some(note => hasHeavy(note) && blobSigs.get(note.id) !== blobSig(note)));
    if (needsMigration) { stateDirty = true; flushState(); }
  } catch (error) {}
}

async function hydrateBlobs(db) {
  try {
    const store = db.transaction('blobs', 'readonly').objectStore('blobs');
    const keys = await idbRequest(store.getAllKeys());
    const values = await idbRequest(store.getAll());
    const byId = new Map();
    state.threads.forEach(thread => thread.notes.forEach(note => byId.set(note.id, note)));
    keys.forEach((key, index) => {
      const note = byId.get(key);
      const blob = values[index];
      if (!note || !blob) return;
      if (blob.source && !note.source) note.source = blob.source;
      if (blob.preview && !note.preview) note.preview = blob.preview;
      blobSigs.set(key, blobSig(note));
    });
    blobsReady = true;
  } catch (error) {
    blobsReady = false;
  }
}

function saveState(immediate = false) {
  stateDirty = true;
  window.clearTimeout(saveTimer);
  if (immediate) { flushState(); return; }
  saveTimer = window.setTimeout(flushState, 250);
}

let flushChain = Promise.resolve();
function flushState() {
  flushChain = flushChain.then(doFlushState, doFlushState);
  return flushChain;
}

async function doFlushState() {
  window.clearTimeout(saveTimer);
  saveTimer = null;
  if (!stateDirty) return;
  stateDirty = false;
  if (typeof touchChanged === 'function') { try { touchChanged(); } catch (error) {} }
  try {
    const db = await openDataStore();
    const heavy = new Map();
    state.threads.forEach(thread => thread.notes.forEach(note => { if (hasHeavy(note)) heavy.set(note.id, note); }));
    const light = lightState();
    await new Promise((resolve, reject) => {
      const transaction = db.transaction(['app', 'blobs'], 'readwrite');
      const blobStore = transaction.objectStore('blobs');
      heavy.forEach((note, id) => {
        const sig = blobSig(note);
        if (blobSigs.get(id) !== sig) {
          blobStore.put({ source: note.source || '', preview: note.preview || '' }, id);
          blobSigs.set(id, sig);
        }
      });
      if (blobsReady) {
        [...blobSigs.keys()].forEach(id => {
          if (!heavy.has(id)) { blobStore.delete(id); blobSigs.delete(id); }
        });
      }
      transaction.objectStore('app').put(light, 'current-state');
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    try { localStorage.removeItem(STORAGE_KEY); } catch (error) {}
  } catch (error) {
    blobSigs.clear();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (storageError) {
      showToast('تعذر حفظ البيانات: مساحة التخزين ممتلئة', 'error');
    }
  }
  if (typeof scheduleSync === 'function') scheduleSync();
}

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushState(); });
window.addEventListener('pagehide', flushState);

/* ---------- الوضع الداكن والقائمة الجانبية ---------- */
function syncDarkUi() {
  const isDark = document.documentElement.classList.contains('dark');
  const icon = $('theme-icon');
  if (icon) icon.textContent = isDark ? 'light_mode' : 'dark_mode';
  const toggle = $('dark-mode-switch');
  if (toggle) toggle.setAttribute('aria-checked', isDark ? 'true' : 'false');
}

function toggleThemeMode() {
  const isDark = document.documentElement.classList.toggle('dark');
  try { localStorage.setItem('mufakkirati_dark', isDark ? 'true' : 'false'); } catch (error) {}
  syncDarkUi();
}

function initDarkPreference() {
  let savedDark = null;
  try { savedDark = localStorage.getItem('mufakkirati_dark'); } catch (error) {}
  const dark = savedDark === 'true' || (savedDark === null && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  syncDarkUi();
}

function toggleSidebar(open, fromHistory) {
  const sidebar = $('topic-sidebar');
  const backdrop = $('sidebar-backdrop');
  const isMobile = window.matchMedia('(max-width: 1023px)').matches;
  if (open) {
    sidebar.classList.remove('translate-x-full');
    backdrop.classList.remove('hidden');
    if (isMobile) pushOverlay('sidebar', history => toggleSidebar(false, history));
  } else {
    sidebar.classList.add('translate-x-full');
    backdrop.classList.add('hidden');
    if (fromHistory !== true) popOverlay('sidebar');
  }
}

function toggleNewTopicModal(show, fromHistory) {
  const modal = $('new-topic-modal');
  if (show) {
    openOverlay('new-topic-modal', history => toggleNewTopicModal(false, history));
    $('new-topic-name').focus();
  } else {
    hideEl(modal);
    if (fromHistory !== true) popOverlay('new-topic-modal');
  }
}

/* ---------- المواضيع ---------- */
function createNewTopic(e) {
  e.preventDefault();
  const input = $('new-topic-name');
  const name = input.value.trim();
  if (!name) return;
  const newId = 'topic_' + Date.now();
  state.threads.unshift({
    id: newId,
    title: name,
    icon: 'chat_bubble_outline',
    lastTime: 'الآن',
    notes: [makeNote('text', { text: `بدأت محادثة جديدة لموضوع "${name}". اكتب أول ملاحظة لك بالأسفل.` })]
  });
  state.activeThreadId = newId;
  input.value = '';
  saveState();
  toggleNewTopicModal(false);
  renderAll();
  scrollChatToBottom(false);
}

function selectThread(id) {
  state.activeThreadId = id;
  if (typeof cancelMultiSelect === 'function' && multiSelectMode) cancelMultiSelect();
  clearReply();
  setFilter('all', false);
  saveState();
  toggleSidebar(false);
  renderAll();
  scrollChatToBottom(false);
}

async function deleteCurrentThread() {
  if (state.threads.length <= 1) {
    await appAlert('حذف المحادثة', 'لا يمكنك حذف آخر موضوع متبقي.');
    return;
  }
  const confirmed = await appConfirm('حذف المحادثة', 'هل أنت متأكد من حذف هذا الموضوع وجميع ملاحظاته؟', 'حذف');
  if (!confirmed) return;

  state.threads = state.threads.filter(t => t.id !== state.activeThreadId);
  state.activeThreadId = state.threads[0].id;
  clearReply();
  saveState();
  renderAll();
}

function setFilter(filter, shouldRender = true) {
  currentFilter = filter;
  document.querySelectorAll('.filter-chip').forEach(btn => {
    const active = btn.dataset.filter === filter;
    const padX = btn.dataset.filter === 'all' ? 'px-2 sm:px-3' : 'px-1.5 sm:px-3';
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    if (active) {
      btn.className = `filter-chip inline-flex items-center gap-0.5 sm:gap-1 ${padX} py-1 sm:py-1.5 rounded-full whitespace-nowrap shrink-0 bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container font-label text-[11px] sm:text-label-md transition-colors`;
    } else {
      btn.className = `filter-chip inline-flex items-center gap-0.5 sm:gap-1 ${padX} py-1 sm:py-1.5 rounded-full whitespace-nowrap shrink-0 bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest font-label text-[11px] sm:text-label-md transition-colors`;
    }
  });
  if (shouldRender) renderMessages();
}

function toggleMessageSearch() {
  const wrap = document.getElementById('message-search-wrap');
  const input = document.getElementById('message-search');
  const toggle = document.getElementById('message-search-toggle');
  if (!wrap || !input || !toggle) return;
  const opening = wrap.classList.contains('hidden');
  wrap.classList.toggle('hidden', !opening);
  wrap.classList.toggle('flex', opening);
  toggle.setAttribute('aria-expanded', opening ? 'true' : 'false');
  if (opening) {
    input.focus();
  } else {
    input.value = '';
    renderMessages();
  }
}

function closeMessageSearchOnEscape(event) {
  if (event.key === 'Escape') toggleMessageSearch();
  else if (event.key === 'Enter') { event.preventDefault(); stepSearchHit(event.shiftKey ? -1 : 1); }
}

/* ---------- المحرر ---------- */
const MODE_ACTIVE_CLASS = 'inline-flex items-center gap-1 px-2.5 sm:px-3.5 py-1 sm:py-1.5 rounded-full whitespace-nowrap shrink-0 bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container font-label text-label-md transition-colors';
const MODE_IDLE_CLASS = 'inline-flex items-center gap-1 px-2.5 sm:px-3.5 py-1 sm:py-1.5 rounded-full whitespace-nowrap shrink-0 bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high font-label text-label-md transition-colors';

function setComposerMode(mode, focus = true) {
  composerMode = mode;
  const input = $('note-input');
  const icon = $('composer-leading-icon');
  const fileControl = $('file-upload-control');
  const attachmentPreview = $('attachment-preview');
  const builder = $('checklist-builder');
  const addButton = $('checklist-add-btn');
  const micButton = $('voice-record-button');

  [['mode-text', 'text'], ['mode-checklist', 'checklist'], ['mode-link', 'link'], ['mode-file', 'file']].forEach(([id, key]) => {
    const btn = $(id);
    if (!btn) return;
    const isActive = mode === key;
    btn.className = isActive ? MODE_ACTIVE_CLASS : MODE_IDLE_CLASS;
    const pillIcon = btn.querySelector('.mode-pill-icon');
    if (pillIcon) {
      pillIcon.className = `mode-pill-icon material-symbols-outlined text-[15px] sm:text-label-lg ${isActive ? 'text-current' : 'text-light-primary dark:text-dark-primary'}`;
    }
  });

  icon?.classList.remove('hidden');
  icon?.classList.add('inline-block');
  /* الميكروفون في الوضع النصي فقط، ويحلّ مكان أيقونة الكتابة على اليمين */
  micButton?.classList.toggle('hidden', mode !== 'text');
  micButton?.classList.toggle('inline-flex', mode === 'text');
  if (mode === 'text' || mode === 'checklist') {
    icon?.classList.add('hidden');
    icon?.classList.remove('inline-block');
  }
  fileControl?.classList.add('hidden');
  fileControl?.classList.remove('flex');
  input.enterKeyHint = 'enter';

  if (mode === 'text') {
    input.placeholder = 'اكتب ملاحظتك هنا، أو الصق رابطاً لحفظه...';
    icon.textContent = 'edit_note';
  } else if (mode === 'checklist') {
    input.placeholder = 'اكتب مهمة ثم Enter لإضافتها...';
    icon.textContent = 'checklist';
    input.enterKeyHint = 'next';
  } else if (mode === 'file') {
    input.placeholder = 'وصف اختياري...';
    icon?.classList.add('hidden');
    icon?.classList.remove('inline-block');
    fileControl?.classList.remove('hidden');
    fileControl?.classList.add('flex');
  } else {
    input.placeholder = 'الصق رابط الموقع لحفظه مع معاينة...';
    icon.textContent = 'link';
  }

  const isChecklist = mode === 'checklist';
  builder?.classList.toggle('hidden', !isChecklist);
  builder?.classList.toggle('flex', isChecklist);
  addButton?.classList.toggle('hidden', !isChecklist);
  addButton?.classList.toggle('flex', isChecklist);
  if (isChecklist) renderChecklistDraft();

  if (attachmentPreview) {
    const showPreview = mode === 'file' && Boolean(pendingAttachment);
    attachmentPreview.classList.toggle('hidden', !showPreview);
    attachmentPreview.classList.toggle('flex', showPreview);
  }
  if (focus) input.focus();
}

function autoGrowElement(element, maxHeight = 160) {
  if (!element) return;
  element.style.height = 'auto';
  element.style.height = `${Math.min(maxHeight, Math.max(element.rows ? element.rows * 24 : 24, element.scrollHeight))}px`;
}

function composerMaxHeight() {
  return Math.min(160, Math.round(window.innerHeight * 0.35));
}

/* يتوسع الحقل مع النص حتى حدّ مناسب ثم يتمرر داخله، ويُبقي سطر الكتابة ظاهراً فوق لوحة المفاتيح */
function autoGrowComposer() {
  const input = $('note-input');
  if (!input) return;
  autoGrowElement(input, composerMaxHeight());
  if (input.scrollHeight > input.clientHeight && input.selectionStart === input.value.length) {
    input.scrollTop = input.scrollHeight;
  }
  if (document.activeElement === input) {
    window.requestAnimationFrame(() => input.scrollIntoView({ block: 'nearest' }));
  }
}

if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', () => {
    const input = $('note-input');
    if (input && document.activeElement === input) window.requestAnimationFrame(() => input.scrollIntoView({ block: 'nearest' }));
  });
}

function onComposerInput(event) {
  autoGrowComposer();
  if (composerMode === 'link') scheduleLinkRecognition(event);
  if (composerMode === 'checklist') {
    const field = event.target;
    if (field.value.includes('\n')) {
      const lines = field.value.split(/\r?\n/);
      const rest = lines.pop();
      addDraftItems(lines);
      field.value = rest;
      autoGrowComposer();
    }
  }
}

function onComposerKeydown(event) {
  if (event.key !== 'Enter' || event.isComposing) return;
  if (composerMode === 'checklist' && !event.shiftKey) {
    event.preventDefault();
    addDraftFromInput();
  } else if (event.ctrlKey || event.metaKey) {
    event.preventDefault();
    $('send-button')?.click();
  }
}

/* منشئ المهام: كل مهمة سطر مستقل يمكن تعديله وحذفه قبل الإرسال */
function addDraftItems(lines) {
  const cleaned = lines
    .map(line => String(line).replace(/^\s*(?:[-*•·▪◦]|\d+[.)\-])\s*/, '').trim())
    .filter(Boolean);
  if (!cleaned.length) return;
  checklistDraft.push(...cleaned);
  renderChecklistDraft();
  const list = $('checklist-draft-list');
  if (list) list.scrollTop = list.scrollHeight;
}

function addDraftFromInput() {
  const input = $('note-input');
  const value = input.value;
  if (value.trim()) addDraftItems(value.split(/\r?\n/));
  input.value = '';
  autoGrowComposer();
  input.focus();
}

function renderChecklistDraft() {
  const list = $('checklist-draft-list');
  const count = $('checklist-draft-count');
  const hint = $('checklist-draft-hint');
  if (!list) return;
  if (count) count.textContent = String(checklistDraft.length);
  hint?.classList.toggle('hidden', checklistDraft.length > 0);
  list.classList.toggle('hidden', checklistDraft.length === 0);
  list.innerHTML = checklistDraft.map((label, index) => `
    <li class="draft-row">
      <span class="draft-index tabular-nums">${index + 1}</span>
      <input type="text" value="${escapeHTML(label)}" maxlength="200" oninput="updateDraftItem(${index}, this.value)" onkeydown="onDraftRowKeydown(event)" aria-label="المهمة ${index + 1}">
      <button type="button" onclick="moveDraftItem(${index}, -1)" ${index === 0 ? 'disabled' : ''} aria-label="نقل لأعلى" class="draft-btn"><span class="material-symbols-outlined" aria-hidden="true">keyboard_arrow_up</span></button>
      <button type="button" onclick="moveDraftItem(${index}, 1)" ${index === checklistDraft.length - 1 ? 'disabled' : ''} aria-label="نقل لأسفل" class="draft-btn"><span class="material-symbols-outlined" aria-hidden="true">keyboard_arrow_down</span></button>
      <button type="button" onclick="removeDraftItem(${index})" aria-label="حذف المهمة" class="draft-btn draft-btn-danger"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
    </li>
  `).join('');
}

function updateDraftItem(index, value) {
  if (index >= 0 && index < checklistDraft.length) checklistDraft[index] = value;
}

function onDraftRowKeydown(event) {
  if (event.key === 'Enter') {
    event.preventDefault();
    $('note-input')?.focus();
  }
}

function moveDraftItem(index, direction) {
  const target = index + direction;
  if (target < 0 || target >= checklistDraft.length) return;
  [checklistDraft[index], checklistDraft[target]] = [checklistDraft[target], checklistDraft[index]];
  renderChecklistDraft();
}

function removeDraftItem(index) {
  checklistDraft.splice(index, 1);
  renderChecklistDraft();
}

function clearChecklistDraft(clearTitle = false) {
  checklistDraft = [];
  if (clearTitle) {
    const title = $('checklist-title-input');
    if (title) title.value = '';
  }
  renderChecklistDraft();
}

async function fetchWithTimeout(url, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

function scheduleLinkRecognition(event) {
  if (composerMode !== 'link') return;
  if (linkRecognitionTimer) window.clearTimeout(linkRecognitionTimer);
  const value = event.target.value.trim();
  linkRecognitionTimer = window.setTimeout(() => recognizeLink(value), 650);
}

async function recognizeLink(rawUrl) {
  if (!rawUrl || !linkPreviewsEnabled()) return;
  const cleanUrl = normalizeWebUrl(rawUrl);
  if (!cleanUrl || cleanUrl === '#') return;

  const icon = document.getElementById('composer-leading-icon');
  icon.textContent = 'progress_activity';
  try {
    const response = await fetchWithTimeout(`https://api.microlink.io/?url=${encodeURIComponent(cleanUrl)}&meta=true&screenshot=true&embed=screenshot.url`, 4500);
    if (!response.ok) return;
    const payload = await response.json();
    const data = payload.data;
    if (!data) return;
    const input = document.getElementById('note-input');
    input.dataset.recognizedTitle = data.title || '';
    input.dataset.recognizedDesc = data.description || '';
    input.dataset.recognizedImage = data.image?.url || data.screenshot?.url || '';
  } catch (error) {
  } finally {
    icon.textContent = 'link';
  }
}

function normalizeWebUrl(value) {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return safeWebUrl(withProtocol);
}

function handleAttachment(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const maxSizes = {
    image: 12 * 1024 * 1024,
    video: 30 * 1024 * 1024,
    pdf: 20 * 1024 * 1024
  };
  let mediaType = 'file';
  if (file.type.startsWith('image/')) mediaType = 'image';
  else if (file.type.startsWith('video/')) mediaType = 'video';
  else if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) mediaType = 'pdf';

  if (file.size > maxSizes[mediaType]) {
    showToast('حجم الملف أكبر من الحد المسموح', 'error');
    event.target.value = '';
    return;
  }

  const reader = new FileReader();
  reader.onload = async () => {
    pendingAttachment = {
      id: 'file_' + Date.now(),
      mediaType,
      name: file.name,
      size: file.size,
      mimeType: file.type,
      source: reader.result,
      preview: ''
    };

    if (mediaType === 'pdf') {
      pendingAttachment.preview = await generatePdfFirstPagePreview(reader.result);
    } else if (mediaType === 'video') {
      pendingAttachment.preview = await generateVideoPosterPreview(reader.result);
    }

    showToast(`تم إرفاق ${file.name}`);
    document.getElementById('file-upload-control')?.classList.add('ring-2', 'ring-light-primary');
    renderAttachmentPreview();
  };
  reader.readAsDataURL(file);
}

async function generateVideoPosterPreview(dataUrl) {
  return new Promise(resolve => {
    const video = document.createElement('video');
    video.src = dataUrl;
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      video.currentTime = Math.min(1, video.duration / 2);
    };
    video.onseeked = () => {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 360;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.8));
    };
    video.onerror = () => resolve('');
    window.setTimeout(() => resolve(''), 3000);
  });
}

async function generatePdfFirstPagePreview(dataUrl) {
  try {
    const pdfjs = await import('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs';
    const task = pdfjs.getDocument({ data: atob(dataUrl.split(',')[1]) });
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 0.85 });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { alpha: false });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvasContext: context, viewport }).promise;

    const maxWidth = 640;
    if (canvas.width > maxWidth) {
      const scaled = document.createElement('canvas');
      const scale = maxWidth / canvas.width;
      scaled.width = maxWidth;
      scaled.height = Math.ceil(canvas.height * scale);
      scaled.getContext('2d', { alpha: false }).drawImage(canvas, 0, 0, scaled.width, scaled.height);
      return scaled.toDataURL('image/jpeg', 0.78);
    }
    return canvas.toDataURL('image/jpeg', 0.78);
  } catch (error) {
    return '';
  }
}

function renderAttachmentPreview() {
  const preview = document.getElementById('attachment-preview');
  const media = document.getElementById('attachment-preview-media');
  const name = document.getElementById('attachment-preview-name');
  if (!preview || !media || !pendingAttachment) return;

  preview.classList.remove('hidden');
  preview.classList.add('flex');
  name.textContent = pendingAttachment.name;
  if (pendingAttachment.mediaType === 'image') {
    media.innerHTML = `<img src="${escapeHTML(pendingAttachment.source)}" alt="" class="w-full h-full object-cover">`;
  } else if (pendingAttachment.mediaType === 'video') {
    if (pendingAttachment.preview) {
      media.innerHTML = `<img src="${escapeHTML(pendingAttachment.preview)}" alt="" class="w-full h-full object-cover">`;
    } else {
      media.innerHTML = '<span class="material-symbols-outlined text-headline-md text-light-primary dark:text-dark-primary">play_circle</span>';
    }
  } else {
    if (pendingAttachment.preview) {
      media.innerHTML = `<img src="${escapeHTML(pendingAttachment.preview)}" alt="" class="w-full h-full object-cover">`;
    } else {
      media.innerHTML = '<span class="material-symbols-outlined text-headline-md text-red-500">picture_as_pdf</span>';
    }
  }
}

function clearPendingAttachment() {
  pendingAttachment = null;
  const preview = document.getElementById('attachment-preview');
  const input = document.getElementById('file-upload-input');
  if (preview) {
    preview.classList.add('hidden');
    preview.classList.remove('flex');
  }
  if (input) input.value = '';
  document.getElementById('file-upload-control')?.classList.remove('ring-2', 'ring-light-primary');
}

function isSingleUrl(value) {
  return /^https?:\/\/\S+$/i.test(value);
}

async function handleSendNote(e) {
  e.preventDefault();
  const input = $('note-input');
  const raw = input.value.trim();
  const thread = activeThread();
  if (!thread) return;
  let note = null;

  if (composerMode === 'file') {
    if (!pendingAttachment) {
      showToast('اختر صورة أو فيديو أو PDF أولاً', 'error');
      return;
    }
    note = makeNote('file', {
      mediaType: pendingAttachment.mediaType,
      name: pendingAttachment.name,
      size: pendingAttachment.size,
      mimeType: pendingAttachment.mimeType,
      source: pendingAttachment.source,
      preview: pendingAttachment.preview || '',
      text: raw
    });
    clearPendingAttachment();
  } else if (composerMode === 'checklist') {
    const items = [...checklistDraft];
    if (raw) {
      raw.split(/\r?\n/).forEach(line => {
        const label = line.replace(/^\s*(?:[-*•·▪◦]|\d+[.)\-])\s*/, '').trim();
        if (label) items.push(label);
      });
    }
    const labels = items.map(label => String(label).trim()).filter(Boolean);
    if (!labels.length) {
      showToast('أضف مهمة واحدة على الأقل', 'error');
      return;
    }
    const title = ($('checklist-title-input')?.value || '').trim() || 'قائمة مهام';
    const stamp = Date.now();
    note = makeNote('checklist', {
      title,
      items: labels.map((label, index) => ({ id: `item_${stamp}_${index}`, label, done: false, subitems: [] }))
    });
    clearChecklistDraft(true);
  } else if (composerMode === 'link' || isSingleUrl(raw)) {
    if (!raw) return;
    const cleanUrl = normalizeWebUrl(raw);
    if (!cleanUrl || cleanUrl === '#') {
      showToast('الرجاء إدخال رابط صحيح', 'error');
      return;
    }

    const domain = new URL(cleanUrl).hostname.replace(/^www\./, '');
    let linkTitle = `رابط من ${domain}`;
    let linkDesc = 'تم حفظ الرابط مع معاينة الموقع تلقائياً.';
    let linkImage = pendingLinkImage;

    if (!linkPreviewsEnabled()) {
      linkDesc = 'تم حفظ الرابط.';
    } else if (!pendingLinkImage) {
      try {
        const response = await fetchWithTimeout(`https://api.microlink.io/?url=${encodeURIComponent(cleanUrl)}&meta=true&screenshot=true&embed=screenshot.url`, 4500);
        if (response.ok) {
          const payload = await response.json();
          const data = payload.data;
          linkTitle = data?.title || linkTitle;
          linkDesc = data?.description || linkDesc;
          linkImage = data?.image?.url || data?.screenshot?.url || '';
        }
      } catch (error) {}
    } else {
      linkTitle = input.dataset.recognizedTitle || linkTitle;
      linkDesc = input.dataset.recognizedDesc || linkDesc;
    }

    note = makeNote('link', {
      url: cleanUrl,
      domain,
      linkTitle,
      linkDesc,
      image: linkImage || 'images/link_preview.svg',
      text: '',
      customImage: Boolean(pendingLinkImage)
    });
    pendingLinkImage = '';
    delete input.dataset.recognizedTitle;
    delete input.dataset.recognizedDesc;
    delete input.dataset.recognizedImage;
  } else {
    if (!raw) return;
    note = makeNote('text', { text: raw });
  }

  const reply = takeReply();
  if (reply) note.replyTo = reply;
  thread.notes.push(note);
  thread.lastTime = note.time;
  input.value = '';
  autoGrowComposer();
  saveState();
  renderAll();
  scrollChatToBottom(true);
}

function renderThreads() {
  const list = document.getElementById('threads-list');
  const query = (document.getElementById('thread-search').value || '').trim().toLowerCase();
  let totalNotes = 0;

  const filtered = state.threads.filter(t => {
    totalNotes += t.notes.length;
    if (!query) return true;
    return t.title.toLowerCase().includes(query) || t.notes.some(n => {
      const searchable = [n.text, n.title, n.linkTitle, n.linkDesc, n.name,
        ...(Array.isArray(n.items) ? n.items.map(item => item.label) : [])]
        .filter(Boolean).join(' ').toLowerCase();
      return searchable.includes(query);
    });
  });

  document.getElementById('total-notes-count').textContent = `${totalNotes} ملاحظة`;

  list.innerHTML = filtered.map(t => {
    const isActive = t.id === state.activeThreadId;
    const threadId = escapeHTML(t.id);
    const lastNote = t.notes[t.notes.length - 1];
    const preview = lastNote ? getNotePreview(lastNote) : 'لا توجد ملاحظات بعد';
    const rowBg = isActive
      ? 'bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant/50 dark:border-dark-outline-variant/50'
      : 'bg-transparent hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-low border border-transparent';

    return `
      <div 
        data-thread-id="${threadId}"
        draggable="true"
        oncontextmenu="event.preventDefault(); openThreadMenu(event, '${threadId}')"
        class="flex items-center gap-2 p-3 rounded-xl ${rowBg} transition-colors group relative cursor-pointer select-none"
        onclick="selectThread('${threadId}')"
      >
        <div class="w-10 h-10 rounded-full ${isActive ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container' : 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant'} flex items-center justify-center shrink-0">
          <span class="material-symbols-outlined text-title-lg" aria-hidden="true">${escapeHTML(t.icon)}</span>
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5 min-w-0">
              ${t.pinned ? '<span class="material-symbols-outlined text-xs text-light-primary dark:text-dark-primary">push_pin</span>' : ''}
              <h3 class="font-body text-title-md text-light-on-surface dark:text-dark-on-surface truncate">${escapeHTML(t.title)}</h3>
            </div>
            <span class="font-label text-label-sm tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">${escapeHTML(t.lastTime)}</span>
          </div>
          <div class="flex items-center justify-between gap-2">
            <p class="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">${escapeHTML(preview)}</p>
            <span class="font-label text-label-sm tabular-nums px-2 rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">${t.notes.length}</span>
          </div>
        </div>
        <button type="button" onclick="openThreadMenu(event, '${threadId}')" aria-label="خيارات المحادثة" class="p-1 rounded-full opacity-60 hover:opacity-100 hover:bg-light-surface-container-high transition-all" title="خيارات">
          <span class="material-symbols-outlined text-title-md">more_vert</span>
        </button>
      </div>
    `;
  }).join('');
  setupThreadInteractions();
}

function setupThreadInteractions() {
  const rows = document.querySelectorAll('[data-thread-id]');

  rows.forEach(row => {
    let longPressTimer = null;

    row.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse') return;
      longPressTimer = window.setTimeout(() => {
        openThreadMenu(event, row.dataset.threadId);
        if (navigator.vibrate) navigator.vibrate(20);
      }, 550);
    });

    const cancelLongPress = () => {
      if (longPressTimer) window.clearTimeout(longPressTimer);
      longPressTimer = null;
    };

    row.addEventListener('pointerup', cancelLongPress);
    row.addEventListener('pointercancel', cancelLongPress);
    row.addEventListener('pointerleave', cancelLongPress);

    row.addEventListener('dragstart', event => {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', row.dataset.threadId);
      row.classList.add('opacity-50');
    });

    row.addEventListener('dragend', () => row.classList.remove('opacity-50'));

    row.addEventListener('dragover', event => {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      row.classList.add('ring-2', 'ring-light-primary');
    });

    row.addEventListener('dragleave', () => {
      row.classList.remove('ring-2', 'ring-light-primary');
    });

    row.addEventListener('drop', event => {
      event.preventDefault();
      row.classList.remove('ring-2', 'ring-light-primary');
      const draggedId = event.dataTransfer.getData('text/plain');
      const targetId = row.dataset.threadId;
      if (!draggedId || draggedId === targetId) return;

      const draggedIndex = state.threads.findIndex(thread => thread.id === draggedId);
      const targetIndex = state.threads.findIndex(thread => thread.id === targetId);
      if (draggedIndex < 0 || targetIndex < 0) return;

      const [dragged] = state.threads.splice(draggedIndex, 1);
      state.threads.splice(targetIndex, 0, dragged);
      saveState();
      renderThreads();
    });
  });
}

/* ---------- التصدير والاستيراد ---------- */
function threadAsText(thread) {
  const lines = [thread.title, '='.repeat(Math.min(24, Math.max(6, thread.title.length))), ''];
  thread.notes.forEach(note => {
    const stamp = `[${noteDayLabel(note)} ${noteTimeLabel(note)}]`;
    lines.push(`${stamp} ${getNoteText(note).replace(/\n/g, '\n    ')}`);
    (note.comments || []).forEach(comment => lines.push(`    ↳ ${comment.text}`));
  });
  return lines.join('\n');
}

async function shareThreadText(thread = activeThread()) {
  if (!thread) return;
  const result = await Platform.shareText({ title: thread.title, text: threadAsText(thread) });
  if (result === 'copied') showToast('تم نسخ نص المحادثة');
  else if (result === 'failed') showToast('تعذرت المشاركة', 'error');
}

function exportThreadAsPdf() {
  const thread = activeThread();
  if (!thread) return;
  if (Platform.isNative) {
    shareThreadText(thread);
    return;
  }
  const previousTitle = document.title;
  document.title = `${thread.title} — مفكرتي`;
  try {
    window.print();
  } catch (error) {
    showToast('تعذر فتح نافذة الطباعة/PDF', 'error');
  } finally {
    window.setTimeout(() => { document.title = previousTitle; }, 1000);
  }
}

async function exportNotes() {
  await flushState();
  const result = await Platform.shareFile({
    name: `mufakkirati_backup_${new Date().toISOString().slice(0, 10)}.json`,
    text: JSON.stringify(state),
    mime: 'application/json',
    title: 'نسخة احتياطية — مفكرتي'
  });
  if (result === 'failed') showToast('تعذر تصدير الملاحظات', 'error');
  else if (result === 'saved') showToast('تم تنزيل النسخة الاحتياطية');
  else if (result === 'shared') showToast('تم تجهيز النسخة الاحتياطية');
}

function importNotes(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function (evt) {
    try {
      const parsed = JSON.parse(evt.target.result);
      if (isValidState(parsed)) {
        state = normalizeState(parsed);
        delete state.syncMeta;
        if (!state.threads.some(thread => thread.id === state.activeThreadId)) {
          state.activeThreadId = state.threads[0].id;
        }
        setFilter('all', false);
        saveState(true);
        renderAll();
        scrollChatToBottom(false);
        restoreReminders();
        showToast('تم استعادة الملاحظات بنجاح');
        toggleSettingsModal(false);
      } else {
        showToast('ملف الملاحظات غير صالح', 'error');
      }
    } catch (err) {
      showToast('تعذر قراءة ملف الملاحظات', 'error');
    } finally {
      e.target.value = '';
    }
  };
  reader.readAsText(file);
}

async function clearAllData() {
  const confirmed = await appConfirm('إعادة ضبط المصنع', 'سيتم حذف جميع الملاحظات والمواضيع وإعادة الضبط.', 'حذف الكل');
  if (!confirmed) return;
  try { localStorage.removeItem(STORAGE_KEY); } catch (error) {}
  Platform.cancelAllReminders();
  state = normalizeState(JSON.parse(JSON.stringify(defaultData)));
  clearReply();
  setFilter('all', false);
  saveState(true);
  renderAll();
  toggleSettingsModal(false);
}

function renderAll() {
  renderThreads();
  renderMessages();
  if (typeof renderSettingsStats === 'function') renderSettingsStats();
}

/* ---------- الإقلاع ---------- */
document.addEventListener('DOMContentLoaded', async () => {
  nativeBackActive = Platform.onBackButton(handleNativeBack);
  await loadPersistentState();
  initDarkPreference();
  initThemeAndFont();
  setupVideoPlayer();
  setupVoiceRecording();
  setupChatGestures();
  restoreReminders();
  setComposerMode('text', false);
  renderAll();
  scrollChatToBottom(false);
  if (typeof initSync === 'function') initSync();
});

/* ---------- التسجيل الصوتي (اضغط مطولاً) ---------- */
function setupVoiceRecording() {
  const button = $('voice-record-button');
  if (!button) return;
  const resetButton = () => button.classList.remove('scale-110', 'bg-red-500/10', 'text-red-500');

  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('التسجيل الصوتي غير مدعوم في هذا الجهاز', 'error');
      return;
    }
    voiceHoldActive = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!voiceHoldActive) {
        stream.getTracks().forEach(track => track.stop());
        showToast('اضغط مطولاً على الميكروفون للتسجيل');
        return;
      }
      const recorder = new MediaRecorder(stream);
      mediaRecorder = recorder;
      voiceChunks = [];
      recorder.ondataavailable = chunk => { if (chunk.data.size) voiceChunks.push(chunk.data); };
      let startedAt = Date.now();
      recorder.onstop = () => {
        const seconds = (Date.now() - startedAt) / 1000;
        stream.getTracks().forEach(track => track.stop());
        if (!voiceChunks.length) return;
        const blob = new Blob(voiceChunks, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => saveVoiceNote(reader.result, seconds);
        reader.readAsDataURL(blob);
      };
      startedAt = Date.now();
      recorder.start();
      button.classList.add('scale-110', 'bg-red-500/10', 'text-red-500');
      Platform.haptic('medium');
      showToast('جاري التسجيل... ارفع إصبعك للإرسال');
    } catch (error) {
      voiceHoldActive = false;
      resetButton();
      if (error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError') {
        showToast('تم رفض إذن الميكروفون؛ فعّل الإذن من إعدادات التطبيق', 'error');
      } else if (error?.name === 'NotFoundError') {
        showToast('لم يتم العثور على ميكروفون على هذا الجهاز', 'error');
      } else {
        showToast('تعذر الوصول إلى الميكروفون', 'error');
      }
    }
  };

  const stop = () => {
    voiceHoldActive = false;
    resetButton();
    if (mediaRecorder && mediaRecorder.state === 'recording') mediaRecorder.stop();
  };

  button.addEventListener('pointerdown', event => { event.preventDefault(); start(); });
  button.addEventListener('pointerup', stop);
  button.addEventListener('pointercancel', stop);
  button.addEventListener('pointerleave', stop);
  button.addEventListener('contextmenu', event => event.preventDefault());
}

function saveVoiceNote(dataUrl, duration = 0) {
  const thread = activeThread();
  if (!thread) return;
  const note = makeNote('voice', { source: dataUrl, duration: Math.round(duration) });
  const reply = takeReply();
  if (reply) note.replyTo = reply;
  thread.notes.push(note);
  thread.lastTime = note.time;
  saveState();
  renderAll();
  scrollChatToBottom(true);
  showToast('تم إرسال التسجيل الصوتي');
}

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeTopOverlay();
});

/* ---------- قائمة الموضوع ---------- */
let activeMenuThreadId = null;

function openThreadMenu(e, threadId) {
  if (e) e.stopPropagation();
  const thread = state.threads.find(t => t.id === threadId);
  if (!thread) return;
  activeMenuThreadId = threadId;
  $('thread-menu-title').textContent = thread.title;
  $('menu-pin-label').textContent = thread.pinned ? 'إلغاء تثبيت المحادثة' : 'تثبيت المحادثة';
  openOverlay('thread-menu-modal', history => closeThreadMenu(history));
  guardMenu('thread-menu-modal');
}

function closeThreadMenu(fromHistory) {
  closeOverlay('thread-menu-modal', fromHistory);
  activeMenuThreadId = null;
}

async function menuRenameThread() {
  const thread = state.threads.find(t => t.id === activeMenuThreadId);
  if (!thread) return;
  const newTitle = await appPrompt('تعديل اسم المحادثة', 'أدخل الاسم الجديد للمحادثة:', thread.title);
  if (newTitle && newTitle.trim()) {
    thread.title = newTitle.trim();
    saveState();
    renderAll();
  }
  closeThreadMenu();
}

function menuPinThread() {
  const thread = state.threads.find(t => t.id === activeMenuThreadId);
  if (!thread) return;
  thread.pinned = !thread.pinned;
  state.threads.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
  saveState();
  renderAll();
  closeThreadMenu();
}

async function menuShareThread() {
  const thread = state.threads.find(t => t.id === activeMenuThreadId);
  closeThreadMenu();
  if (thread) await shareThreadText(thread);
}

async function menuDeleteThread() {
  const threadId = activeMenuThreadId;
  if (!threadId) return;
  if (state.threads.length <= 1) {
    await appAlert('حذف المحادثة', 'لا يمكنك حذف آخر موضوع متبقي.');
    closeThreadMenu();
    return;
  }
  const confirmed = await appConfirm('حذف المحادثة', 'هل أنت متأكد من حذف هذه المحادثة وجميع ملاحظاتها؟', 'حذف');
  if (!confirmed) return;

  state.threads = state.threads.filter(t => t.id !== threadId);
  if (state.activeThreadId === threadId) {
    state.activeThreadId = state.threads[0].id;
    clearReply();
  }
  saveState();
  renderAll();
  closeThreadMenu();
}

/* ---------- عارض الصور والفيديو ---------- */
function openImageViewer(imgSrc, caption = '') {
  const img = $('image-viewer-img');
  if (!img) return;
  img.src = imgSrc;
  $('image-viewer-caption').textContent = caption;
  openOverlay('image-viewer-modal', history => closeImageViewer(history));
}

function closeImageViewer(fromHistory) {
  closeOverlay('image-viewer-modal', fromHistory);
}

function openVideoPlayer(videoSrc, title = 'مشغل الفيديو') {
  const video = $('video-player-el');
  if (!video) return;
  $('video-player-title').textContent = title;
  video.src = videoSrc;
  updateVideoUi();
  openOverlay('video-player-modal', history => closeVideoPlayer(history));
  video.play().catch(() => {});
}

function closeVideoPlayer(fromHistory) {
  const video = $('video-player-el');
  if (document.fullscreenElement) { try { document.exitFullscreen(); } catch (error) {} }
  if (video) {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
  closeOverlay('video-player-modal', fromHistory);
}

function formatVideoTime(seconds) {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function updateVideoUi() {
  const video = $('video-player-el');
  if (!video) return;
  const total = Number.isFinite(video.duration) ? video.duration : 0;
  const percent = total ? Math.min(100, (video.currentTime / total) * 100) : 0;
  $('vp-fill').style.width = `${percent}%`;
  $('vp-time').textContent = `${formatVideoTime(video.currentTime)} / ${formatVideoTime(total)}`;
  $('vp-play-icon').textContent = video.paused ? 'play_arrow' : 'pause';
  $('vp-center').classList.toggle('is-visible', video.paused);
}

function toggleVideoPlay() {
  const video = $('video-player-el');
  if (!video || !video.getAttribute('src')) return;
  if (video.paused) video.play().catch(() => {}); else video.pause();
}

function skipVideo(seconds) {
  const video = $('video-player-el');
  if (!video || !Number.isFinite(video.duration)) return;
  video.currentTime = Math.min(video.duration, Math.max(0, video.currentTime + seconds));
}

function seekVideo(event) {
  const video = $('video-player-el');
  if (!video || !Number.isFinite(video.duration)) return;
  const rect = event.currentTarget.getBoundingClientRect();
  if (!rect.width) return;
  video.currentTime = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) * video.duration;
}

function videoFullscreen() {
  const shell = $('video-player-shell');
  if (document.fullscreenElement) { try { document.exitFullscreen(); } catch (error) {} return; }
  if (shell?.requestFullscreen) shell.requestFullscreen().catch(() => {});
  else $('video-player-el')?.webkitEnterFullscreen?.();
}

function setupVideoPlayer() {
  const video = $('video-player-el');
  if (!video) return;
  ['timeupdate', 'play', 'pause', 'loadedmetadata', 'durationchange', 'ended'].forEach(name => video.addEventListener(name, updateVideoUi));
}

/* ---------- فتح الملفات المرفقة (PDF) ---------- */
async function openAttachmentNote(event, noteId) {
  event?.preventDefault();
  const note = findNote(noteId);
  if (!note?.source) return;
  if (!note.source.startsWith('data:')) {
    window.open(note.source, '_blank', 'noopener,noreferrer');
    return;
  }
  const mime = Platform.dataUrlParts(note.source).mime || 'application/pdf';
  if (!Platform.isNative) {
    try {
      const blob = Platform.base64ToBlob(Platform.dataUrlParts(note.source).base64, mime);
      const blobUrl = URL.createObjectURL(blob);
      if (!window.open(blobUrl, '_blank', 'noopener,noreferrer')) Platform.downloadBlob(blob, note.name || 'document.pdf');
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (error) {
      showToast('تعذر فتح الملف على هذا الجهاز', 'error');
    }
    return;
  }
  const result = await Platform.shareFile({ name: note.name || 'document.pdf', dataUrl: note.source, mime, title: note.name || 'ملف' });
  if (result === 'failed') showToast('تعذر فتح الملف على هذا الجهاز', 'error');
}
