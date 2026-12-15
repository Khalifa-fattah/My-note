/* مفكرتي — المحادثة: رسم الفقاعات، السحب للرد، الضغط الطويل، المهام، قائمة الملاحظة، صفحة التعليقات، التحديد المتعدد */

let activeMenuNoteId = null;
let activeDetailNoteId = null;
let multiSelectMode = false;
let selectedNoteIds = new Set();
let pendingReply = null;
let suppressClickUntil = 0;
let noteMenuOpenedAt = 0;

const NOTE_TYPE_LABELS = {
  text: 'ملاحظة نصية',
  link: 'رابط',
  file: 'ملف',
  checklist: 'قائمة مهام',
  voice: 'تسجيل صوتي',
  calc: 'عملية حسابية',
  date: 'موعد'
};

/* ---------- نصوص الملاحظات ---------- */
function truncateText(value, max = 90) {
  const clean = String(value ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function formatDateTimeFull(date) {
  return `${arabicDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} • ${formatClock(date)}`;
}

function relativeWhen(date) {
  const days = Math.round((startOfDay(date) - startOfDay(new Date())) / 86400000);
  if (days === 0) return 'اليوم';
  if (days === 1) return 'غداً';
  if (days === -1) return 'أمس';
  if (days > 1) return days <= 10 ? `بعد ${days} أيام` : `بعد ${days} يوماً`;
  return Math.abs(days) <= 10 ? `منذ ${Math.abs(days)} أيام` : `منذ ${Math.abs(days)} يوماً`;
}

function getNoteText(note) {
  if (!note) return '';
  switch (note.type) {
    case 'checklist': {
      const lines = [note.title];
      (note.items || []).forEach(item => {
        lines.push(`${item.done ? '☑' : '☐'} ${item.label}`);
        (item.subitems || []).forEach(sub => lines.push(`    ${sub.done ? '☑' : '☐'} ${sub.label}`));
      });
      return lines.filter(Boolean).join('\n');
    }
    case 'link': return [note.linkTitle, note.linkDesc, note.url].filter(Boolean).join('\n');
    case 'file': return note.text || note.name || '';
    case 'voice': return 'تسجيل صوتي';
    case 'calc': return `${note.expression} = ${note.result}`;
    case 'date': {
      const date = new Date(note.at);
      return `${note.label || 'موعد'} — ${Number.isNaN(date.getTime()) ? '' : formatDateTimeFull(date)}`;
    }
    default: return note.text || '';
  }
}

function getNotePreview(note) {
  if (!note) return '';
  switch (note.type) {
    case 'checklist': return `${note.title || 'قائمة مهام'} (${(note.items || []).filter(i => i.done).length}/${(note.items || []).length})`;
    case 'link': return note.linkTitle || note.url || 'رابط';
    case 'file': return note.text || `${note.mediaType === 'image' ? 'صورة' : note.mediaType === 'video' ? 'فيديو' : 'ملف'}: ${note.name || ''}`;
    case 'voice': return 'تسجيل صوتي';
    case 'calc': return `${note.expression} = ${note.result}`;
    case 'date': return note.label || 'موعد';
    default: return note.text || 'ملاحظة جديدة';
  }
}

/* ---------- الرد على رسالة ---------- */
function setReply(noteId) {
  const note = findNote(noteId);
  if (!note) return;
  pendingReply = { id: note.id, type: note.type, text: truncateText(getNotePreview(note), 140) };
  $('reply-bar-text').textContent = truncateText(getNotePreview(note), 80);
  showEl($('reply-bar'));
  Platform.haptic('light');
  $('note-input')?.focus();
}

function clearReply() {
  pendingReply = null;
  hideEl($('reply-bar'));
}

function takeReply() {
  const reply = pendingReply;
  clearReply();
  return reply;
}

function jumpToNote(noteId) {
  let target = document.querySelector(`[data-note-id="${CSS.escape(noteId)}"]`);
  if (!target && findNote(noteId)) {
    setFilter('all', false);
    const search = $('message-search');
    if (search) search.value = '';
    renderMessages();
    target = document.querySelector(`[data-note-id="${CSS.escape(noteId)}"]`);
  }
  if (!target) {
    showToast('الملاحظة الأصلية محذوفة', 'error');
    return;
  }
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target.classList.remove('flash-highlight');
  void target.offsetWidth;
  target.classList.add('flash-highlight');
  window.setTimeout(() => target.classList.remove('flash-highlight'), 1600);
}

function replyQuoteHtml(note) {
  if (!note.replyTo) return '';
  const original = findNote(note.replyTo.id);
  const text = original ? getNotePreview(original) : note.replyTo.text;
  return `
    <button type="button" class="reply-quote" data-reply-target="${escapeHTML(note.replyTo.id)}" aria-label="الانتقال إلى الملاحظة الأصلية">
      <span class="reply-quote-bar"></span>
      <span class="reply-quote-body">
        <span class="reply-quote-title"><span class="material-symbols-outlined" aria-hidden="true">reply</span>${original ? 'رد على ملاحظة' : 'ملاحظة محذوفة'}</span>
        <span class="reply-quote-text">${escapeHTML(truncateText(text, 90))}</span>
      </span>
    </button>`;
}

/* ---------- الرسم ---------- */
function footerHtml(note, { checks = true, plusButton = false } = {}) {
  const commentCount = (note.comments || []).length;
  let reminderChip = '';
  if (note.reminderAt) {
    const when = new Date(note.reminderAt);
    if (!Number.isNaN(when.getTime())) {
      reminderChip = `<span class="bubble-chip" title="تذكير"><span class="material-symbols-outlined" aria-hidden="true">alarm</span>${escapeHTML(formatClock(when))}</span>`;
    }
  }
  return `
    <footer class="bubble-footer">
      ${plusButton ? `<button type="button" onclick="openFilePlusMenu(event, '${escapeHTML(note.id)}')" class="file-plus-btn" aria-label="إضافة"><span class="material-symbols-outlined" aria-hidden="true">add</span></button>` : ''}
      ${note.pinned ? '<span class="material-symbols-outlined bubble-meta" aria-label="مثبتة">push_pin</span>' : ''}
      ${reminderChip}
      ${commentCount ? `<span class="bubble-chip" title="التعليقات"><span class="material-symbols-outlined" aria-hidden="true">chat_bubble</span>${commentCount}</span>` : ''}
      <span class="bubble-meta tabular-nums">${escapeHTML(noteTimeLabel(note))}</span>
      ${checks ? '<span class="material-symbols-outlined bubble-meta" aria-hidden="true">done_all</span>' : ''}
    </footer>`;
}

function rowHtml(note, inner, extraClass = '') {
  const selected = selectedNoteIds.has(note.id);
  return `
    <div class="msg-row animate-bubble ${selected ? 'is-selected' : ''}" data-row-id="${escapeHTML(note.id)}">
      <span class="swipe-reply-icon" aria-hidden="true"><span class="material-symbols-outlined">reply</span></span>
      ${inner.replace('<article', `<article data-note-id="${escapeHTML(note.id)}"`)
        .replace('<fieldset', `<fieldset data-note-id="${escapeHTML(note.id)}"`)}
      ${selected ? '<span class="select-badge material-symbols-outlined" aria-hidden="true">check_circle</span>' : ''}
    </div>`;
}

function dateDividerHtml(label) {
  return `<div class="flex justify-center my-2"><span class="date-divider">${escapeHTML(label)}</span></div>`;
}

function linkBubble(note) {
  const safeUrl = safeWebUrl(note.url);
  const domain = escapeHTML(note.domain || '');
  const previews = linkPreviewsEnabled();
  const faviconUrl = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(note.domain || '')}&sz=128`;
  const previewImg = note.image || 'images/link_preview.svg';
  return rowHtml(note, `
    <article class="bubble-card link-card">
      ${replyQuoteHtml(note)}
      ${previews ? `<div class="link-preview relative overflow-hidden">
        <img src="${escapeHTML(previewImg)}" alt="${escapeHTML(note.linkTitle)}" loading="lazy" class="w-full h-44 sm:h-52 object-cover" onerror="this.onerror=null; this.src='images/link_preview.svg';">
      </div>` : ''}
      <div class="p-4 flex flex-col gap-2">
        <div class="flex items-center gap-2">
          ${previews ? `<img src="${escapeHTML(faviconUrl)}" alt="" class="w-5 h-5 rounded-md object-contain bg-white p-0.5 shadow-sm" onerror="this.style.display='none'">` : '<span class="material-symbols-outlined text-title-md" aria-hidden="true">link</span>'}
          <span class="font-label text-label-sm text-light-primary dark:text-dark-primary font-bold uppercase truncate">${domain}</span>
        </div>
        <h3 class="font-headline text-title-lg leading-snug break-words">${escapeHTML(note.linkTitle)}</h3>
        ${previews ? `<p class="font-body text-body-md opacity-75 line-clamp-3 leading-relaxed break-words">${escapeHTML(note.linkDesc)}</p>` : ''}
      </div>
      ${note.text ? `<p class="px-4 pb-3 font-body text-body-md break-words">${escapeHTML(note.text)}</p>` : ''}
      <div class="px-4 pb-1 pt-2 border-t border-black/5 dark:border-white/10">
        <a href="${escapeHTML(safeUrl)}" target="_blank" rel="noopener noreferrer" class="link-open-btn" dir="ltr"><span class="material-symbols-outlined" aria-hidden="true">open_in_new</span><span class="truncate">${escapeHTML(safeUrl)}</span></a>
      </div>
      <div class="px-4 pb-3">${footerHtml(note, { checks: false })}</div>
    </article>`);
}

function missingMediaHtml(note, icon = 'cloud_off') {
  return `
    <div class="pdf-card flex items-center gap-3 w-full p-3">
      <span class="w-12 h-14 rounded-lg bg-black/5 dark:bg-white/10 flex items-center justify-center shrink-0"><span class="material-symbols-outlined text-headline-md" aria-hidden="true">${icon}</span></span>
      <span class="min-w-0 flex-1"><span class="block font-headline text-title-md truncate">${escapeHTML(note.name || 'مرفق')}</span><span class="block mt-1 font-label text-label-sm opacity-70">مرفق على جهاز آخر</span></span>
    </div>`;
}

function fileBubble(note) {
  const sizeLabel = note.size ? `${Math.max(1, Math.round(note.size / 1024))} كيلوبايت` : '';
  let media = '';
  if (!note.source) {
    media = missingMediaHtml(note);
  } else if (note.mediaType === 'image') {
    media = `<div class="image-frame relative overflow-hidden"><img src="${escapeHTML(note.source)}" alt="" loading="lazy" class="w-full max-h-[380px] object-cover"></div>`;
  } else if (note.mediaType === 'video') {
    media = `
      <div class="video-preview-card relative overflow-hidden bg-black/90">
        ${note.preview
          ? `<img src="${escapeHTML(note.preview)}" alt="معاينة الفيديو" class="w-full h-auto max-h-[360px] object-cover opacity-90">`
          : '<div class="w-full h-48 bg-gradient-to-br from-gray-900 to-black flex items-center justify-center"><span class="material-symbols-outlined text-headline-md text-white/50">movie</span></div>'}
        <div class="absolute inset-0 bg-black/30 flex items-center justify-center">
          <div class="w-14 h-14 rounded-full bg-white/90 text-black flex items-center justify-center shadow-lg"><span class="material-symbols-outlined text-headline-md" aria-hidden="true">play_arrow</span></div>
        </div>
        <div class="absolute bottom-0 inset-x-0 p-3 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex items-center justify-between text-white">
          <span class="font-body text-body-md truncate">${escapeHTML(note.name)}</span>
          <span class="font-label text-label-sm px-2 py-0.5 rounded bg-black/50">فيديو • ${sizeLabel}</span>
        </div>
      </div>`;
  } else if (note.preview) {
    media = `
      <div class="pdf-cover-card">
        <span class="block pdf-cover-preview"><img src="${escapeHTML(note.preview)}" alt="غلاف ملف PDF" loading="lazy" class="w-full h-auto max-h-[430px] object-cover"></span>
        <span class="flex items-center gap-3 px-3.5 py-3">
          <span class="min-w-0 flex-1"><span class="block font-headline text-title-md truncate">${escapeHTML(note.name)}</span><span class="block mt-0.5 font-label text-label-sm opacity-70">PDF • ${sizeLabel}</span></span>
          <span class="material-symbols-outlined text-light-primary dark:text-dark-primary shrink-0" aria-hidden="true">description</span>
        </span>
      </div>`;
  } else {
    media = `
      <div class="pdf-card flex items-center gap-3 w-full p-3">
        <span class="pdf-icon w-12 h-14 rounded-lg bg-red-500/10 text-red-500 flex items-center justify-center shrink-0"><span class="material-symbols-outlined text-headline-md" aria-hidden="true">picture_as_pdf</span></span>
        <span class="min-w-0 flex-1"><span class="block font-headline text-title-md truncate">${escapeHTML(note.name)}</span><span class="block mt-1 font-label text-label-sm opacity-70">PDF • ${sizeLabel}</span></span>
      </div>`;
  }
  return rowHtml(note, `
    <article class="bubble-card attachment-card ${note.mediaType === 'image' ? 'image-card' : ''}">
      ${replyQuoteHtml(note)}
      ${media}
      <div class="px-3.5 pb-2.5 pt-2">
        ${note.text ? `<p class="image-comment font-body text-body-md whitespace-pre-wrap break-words">${escapeHTML(note.text)}</p>` : ''}
        ${footerHtml(note, { checks: false, plusButton: true })}
      </div>
    </article>`);
}

function checklistBubble(note) {
  const items = note.items || [];
  const doneCount = items.filter(i => i.done).length;
  const percent = items.length ? Math.round((doneCount / items.length) * 100) : 0;
  const noteId = escapeHTML(note.id);
  const rows = items.map(item => {
    const itemId = escapeHTML(item.id);
    const subs = (item.subitems || []).map(sub => `
      <li class="task-sub-row" data-sub-id="${escapeHTML(sub.id)}">
        <button type="button" class="task-check task-check-sm ${sub.done ? 'is-done' : ''}" role="checkbox" aria-checked="${sub.done ? 'true' : 'false'}" onclick="toggleSubTask('${noteId}', '${itemId}', '${escapeHTML(sub.id)}')" aria-label="تبديل المهمة الفرعية"><span class="material-symbols-outlined" aria-hidden="true">check</span></button>
        <button type="button" class="task-label task-label-sub ${sub.done ? 'is-done' : ''}" onclick="editSubTask('${noteId}', '${itemId}', '${escapeHTML(sub.id)}')">${escapeHTML(sub.label)}</button>
        <button type="button" class="task-btn task-btn-danger" onclick="deleteSubTask('${noteId}', '${itemId}', '${escapeHTML(sub.id)}')" aria-label="حذف المهمة الفرعية"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
      </li>`).join('');
    return `
      <li class="task-row" data-task-item-id="${itemId}" data-task-note-id="${noteId}">
        <div class="task-main">
          <span class="task-grip" aria-label="اسحب لإعادة الترتيب" role="img"><span class="material-symbols-outlined" aria-hidden="true">drag_indicator</span></span>
          <button type="button" class="task-check ${item.done ? 'is-done' : ''}" role="checkbox" aria-checked="${item.done ? 'true' : 'false'}" onclick="toggleChecklistItem('${noteId}', '${itemId}')" aria-label="تبديل المهمة"><span class="material-symbols-outlined" aria-hidden="true">check</span></button>
          <button type="button" class="task-label ${item.done ? 'is-done' : ''}" onclick="editTaskItem('${noteId}', '${itemId}')">${escapeHTML(item.label)}</button>
          <button type="button" class="task-btn" onclick="addSubTask('${noteId}', '${itemId}')" aria-label="إضافة مهمة فرعية"><span class="material-symbols-outlined" aria-hidden="true">subdirectory_arrow_left</span></button>
          <button type="button" class="task-btn task-btn-danger" onclick="deleteTaskItem('${noteId}', '${itemId}')" aria-label="حذف المهمة"><span class="material-symbols-outlined" aria-hidden="true">delete</span></button>
        </div>
        ${subs ? `<ul class="task-sub-list">${subs}</ul>` : ''}
      </li>`;
  }).join('');

  return rowHtml(note, `
    <fieldset class="bubble bubble-checklist ${percent === 100 && items.length ? 'is-complete' : ''}">
      ${replyQuoteHtml(note)}
      <div class="checklist-head">
        <span class="material-symbols-outlined checklist-head-icon" aria-hidden="true">${percent === 100 && items.length ? 'task_alt' : 'checklist'}</span>
        <button type="button" class="checklist-title" onclick="editChecklistTitle('${noteId}')">${escapeHTML(note.title || 'قائمة مهام')}</button>
        <span class="bubble-chip tabular-nums">${doneCount} / ${items.length}</span>
        <button type="button" class="menu-btn" onclick="openNoteMenu(event, '${noteId}')" aria-label="خيارات القائمة"><span class="material-symbols-outlined" aria-hidden="true">more_vert</span></button>
      </div>
      <div class="checklist-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span style="width:${percent}%"></span></div>
      <ul class="task-list">${rows}</ul>
      <button type="button" class="task-add" onclick="addTaskItem('${noteId}')"><span class="material-symbols-outlined" aria-hidden="true">add</span>إضافة مهام</button>
      ${footerHtml(note)}
    </fieldset>`);
}

function textBubble(note) {
  return rowHtml(note, `
    <article class="bubble">
      ${replyQuoteHtml(note)}
      <p class="bubble-text whitespace-pre-wrap break-words">${escapeHTML(note.text)}</p>
      ${footerHtml(note)}
    </article>`);
}

function formatVoiceTime(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function voiceBubble(note) {
  const id = escapeHTML(note.id);
  const body = note.source ? `
      <div class="voice-player" data-voice-id="${id}">
        <span class="voice-mic material-symbols-outlined" aria-hidden="true">mic</span>
        <button type="button" class="voice-play" onclick="toggleVoice('${id}')" aria-label="تشغيل أو إيقاف التسجيل"><span class="material-symbols-outlined" aria-hidden="true">play_arrow</span></button>
        <div class="voice-track" dir="ltr" role="slider" aria-label="موضع التشغيل" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" onclick="seekVoice(event, '${id}')"><span class="voice-fill"></span></div>
        <span class="voice-time tabular-nums" dir="ltr">${formatVoiceTime(0)}${note.duration ? ' / ' + formatVoiceTime(note.duration) : ''}</span>
      </div>` : missingMediaHtml(note, 'mic_off');
  return rowHtml(note, `
    <article class="bubble bubble-voice">
      ${replyQuoteHtml(note)}
      ${body}
      ${footerHtml(note, { checks: false })}
    </article>`);
}

/* مشغّل صوتي واحد مشترك: يتحدّث مؤشر التقدم والوقت أثناء التشغيل */
let voiceAudio = null;
let voiceActiveId = null;

function voiceUi(id) {
  const root = document.querySelector(`.voice-player[data-voice-id="${CSS.escape(id)}"]`);
  return root ? {
    root,
    icon: root.querySelector('.voice-play .material-symbols-outlined'),
    fill: root.querySelector('.voice-fill'),
    track: root.querySelector('.voice-track'),
    time: root.querySelector('.voice-time')
  } : null;
}

function updateVoiceUi(id) {
  const ui = voiceUi(id);
  const note = findNote(id);
  if (!ui || !note) return;
  const active = voiceAudio && voiceActiveId === id;
  const total = active && Number.isFinite(voiceAudio.duration) && voiceAudio.duration > 0 ? voiceAudio.duration : (note.duration || 0);
  const current = active ? voiceAudio.currentTime : 0;
  const percent = total ? Math.min(100, (current / total) * 100) : 0;
  ui.fill.style.width = `${percent}%`;
  ui.track.setAttribute('aria-valuenow', String(Math.round(percent)));
  ui.icon.textContent = active && !voiceAudio.paused ? 'pause' : 'play_arrow';
  ui.root.classList.toggle('is-playing', Boolean(active && !voiceAudio.paused));
  ui.time.textContent = formatVoiceTime(current) + (total ? ' / ' + formatVoiceTime(total) : '');
}

function stopVoice() {
  if (!voiceAudio) return;
  const previous = voiceActiveId;
  voiceAudio.pause();
  voiceAudio = null;
  voiceActiveId = null;
  if (previous) updateVoiceUi(previous);
}

function toggleVoice(id) {
  const note = findNote(id);
  if (!note?.source) return;
  if (voiceAudio && voiceActiveId === id) {
    if (voiceAudio.paused) voiceAudio.play().catch(() => showToast('تعذر تشغيل التسجيل', 'error'));
    else voiceAudio.pause();
    updateVoiceUi(id);
    return;
  }
  stopVoice();
  const audio = new Audio(note.source);
  voiceAudio = audio;
  voiceActiveId = id;
  audio.addEventListener('timeupdate', () => { if (voiceAudio === audio) updateVoiceUi(id); });
  audio.addEventListener('pause', () => { if (voiceAudio === audio) updateVoiceUi(id); });
  audio.addEventListener('play', () => { if (voiceAudio === audio) updateVoiceUi(id); });
  audio.addEventListener('loadedmetadata', () => { if (voiceAudio === audio) updateVoiceUi(id); });
  audio.addEventListener('ended', () => {
    if (voiceAudio !== audio) return;
    voiceAudio = null;
    voiceActiveId = null;
    updateVoiceUi(id);
  });
  audio.addEventListener('error', () => {
    if (voiceAudio === audio) { voiceAudio = null; voiceActiveId = null; updateVoiceUi(id); }
    showToast('تعذر تشغيل التسجيل', 'error');
  });
  audio.play().catch(() => showToast('تعذر تشغيل التسجيل', 'error'));
  updateVoiceUi(id);
}

function seekVoice(event, id) {
  event.stopPropagation();
  if (!voiceAudio || voiceActiveId !== id) return;
  const rect = event.currentTarget.getBoundingClientRect();
  const total = Number.isFinite(voiceAudio.duration) && voiceAudio.duration > 0 ? voiceAudio.duration : (findNote(id)?.duration || 0);
  if (!total || !rect.width) return;
  const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  try { voiceAudio.currentTime = fraction * total; } catch (error) {}
  updateVoiceUi(id);
}

function calcBubble(note) {
  return rowHtml(note, `
    <article class="bubble bubble-calc">
      ${replyQuoteHtml(note)}
      <div class="flex items-center gap-3">
        <span class="calc-note-icon material-symbols-outlined" aria-hidden="true">calculate</span>
        <div class="min-w-0 flex-1" dir="ltr">
          <p class="calc-note-expr break-words">${escapeHTML(note.expression)}</p>
          <p class="calc-note-result break-words">= ${escapeHTML(note.result)}</p>
        </div>
      </div>
      ${footerHtml(note)}
    </article>`);
}

function dateBubble(note) {
  const date = new Date(note.at);
  const valid = !Number.isNaN(date.getTime());
  return rowHtml(note, `
    <article class="bubble bubble-date">
      ${replyQuoteHtml(note)}
      <div class="flex items-center gap-3">
        <div class="date-badge" aria-hidden="true">
          <span class="date-badge-day">${valid ? date.getDate() : '—'}</span>
          <span class="date-badge-month">${valid ? escapeHTML(arabicDate(date, { month: 'short' })) : ''}</span>
        </div>
        <div class="min-w-0 flex-1">
          <p class="date-note-label break-words">${escapeHTML(note.label || 'موعد')}</p>
          <p class="date-note-when">${valid ? `${escapeHTML(arabicDate(date, { weekday: 'long' }))} • ${escapeHTML(formatClock(date))}` : ''}</p>
          <p class="date-note-rel">${valid ? escapeHTML(relativeWhen(date)) : ''}</p>
        </div>
      </div>
      ${footerHtml(note)}
    </article>`);
}

function renderMessages() {
  const container = $('messages-container');
  const thread = activeThread();
  if (!thread || !container) return;

  $('active-thread-title').textContent = thread.title;
  $('active-thread-icon').textContent = thread.icon;
  $('active-thread-subtitle').textContent = `${thread.notes.length} ملاحظات • محادثة خاصة`;
  container.classList.toggle('is-selecting', multiSelectMode);
  document.body.classList.toggle('is-selecting', multiSelectMode);

  const messageQuery = ($('message-search')?.value || '').trim().toLowerCase();
  const notes = thread.notes.filter(n => {
    if (!(currentFilter === 'all' || n.type === currentFilter)) return false;
    if (!messageQuery) return true;
    const searchable = [getNoteText(n), n.linkTitle, n.url, ...(n.comments || []).map(c => c.text)]
      .filter(Boolean).join(' ').toLowerCase();
    return searchable.includes(messageQuery);
  });

  renderPinnedBar(thread);

  if (notes.length === 0) {
    updateSearchNav([]);
    const empty = thread.notes.length === 0;
    container.innerHTML = `
      <div class="my-auto py-16 flex flex-col items-center justify-center text-center gap-2">
        <div class="w-14 h-14 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <span class="material-symbols-outlined text-headline-md" aria-hidden="true">${empty ? 'edit_note' : 'filter_none'}</span>
        </div>
        <p class="font-body text-body-lg text-light-on-surface-variant dark:text-dark-on-surface-variant">${empty
          ? `لا توجد ملاحظات في "${escapeHTML(thread.title)}" بعد. اكتب أول ملاحظة بالأسفل.`
          : `لا توجد ملاحظات مطابقة في "${escapeHTML(thread.title)}".`}</p>
      </div>`;
    return;
  }

  let lastDay = '';
  container.innerHTML = notes.map(note => {
    let divider = '';
    const day = noteDayLabel(note);
    if (day && day !== lastDay) {
      lastDay = day;
      divider = dateDividerHtml(day);
    }
    switch (note.type) {
      case 'link': return divider + linkBubble(note);
      case 'file': return divider + fileBubble(note);
      case 'checklist': return divider + checklistBubble(note);
      case 'voice': return divider + voiceBubble(note);
      case 'calc': return divider + calcBubble(note);
      case 'date': return divider + dateBubble(note);
      default: return divider + textBubble(note);
    }
  }).join('');
  if (voiceActiveId) updateVoiceUi(voiceActiveId);
  if (messageQuery) {
    searchHits = highlightSearch(container, messageQuery);
    searchIndex = Math.min(searchIndex, Math.max(0, searchHits.length - 1));
    updateSearchNav(searchHits);
  } else {
    searchHits = [];
    updateSearchNav([]);
  }
}

/* ---------- شريط الملاحظات المثبتة ---------- */
function renderPinnedBar(thread = activeThread()) {
  const bar = $('pinned-bar');
  if (!bar) return;
  const pinned = (thread?.notes || []).filter(note => note.pinned);
  bar.classList.toggle('hidden', pinned.length === 0);
  bar.classList.toggle('flex', pinned.length > 0);
  bar.innerHTML = pinned.map(note => `
    <button type="button" class="pinned-chip" onclick="jumpToNote('${escapeHTML(note.id)}')" title="${escapeHTML(truncateText(getNotePreview(note), 140))}">
      <span class="material-symbols-outlined" aria-hidden="true">push_pin</span>
      <span class="pinned-chip-text">${escapeHTML(truncateText(getNotePreview(note), 28))}</span>
    </button>`).join('');
}

/* ---------- البحث داخل الملاحظات: تظليل + عدّاد + تنقل ---------- */
let searchHits = [];
let searchIndex = 0;
let lastSearchQuery = '';

function highlightSearch(container, query) {
  const needle = query.toLowerCase();
  const skip = '.bubble-footer, .reply-quote, .date-divider, .swipe-reply-icon, .material-symbols-outlined, .select-badge';
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      if (node.parentElement?.closest(skip)) return NodeFilter.FILTER_REJECT;
      return node.nodeValue.toLowerCase().includes(needle) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  const hits = [];
  const perNote = new Map();
  nodes.forEach(node => {
    const text = node.nodeValue;
    const lower = text.toLowerCase();
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    let index = lower.indexOf(needle);
    while (index !== -1) {
      if (index > cursor) fragment.appendChild(document.createTextNode(text.slice(cursor, index)));
      const mark = document.createElement('mark');
      mark.className = 'search-hit';
      mark.textContent = text.slice(index, index + needle.length);
      fragment.appendChild(mark);
      hits.push(mark);
      perNote.set(node, (perNote.get(node) || 0) + 1);
      cursor = index + needle.length;
      index = lower.indexOf(needle, cursor);
    }
    if (cursor < text.length) fragment.appendChild(document.createTextNode(text.slice(cursor)));
    node.parentNode.replaceChild(fragment, node);
  });
  /* عدد مرات الظهور داخل كل ملاحظة */
  const counts = new Map();
  hits.forEach(mark => {
    const article = mark.closest('[data-note-id]');
    if (article) counts.set(article, (counts.get(article) || 0) + 1);
  });
  counts.forEach((count, article) => {
    const badge = document.createElement('span');
    badge.className = 'search-count';
    badge.textContent = count === 1 ? 'تطابق واحد' : `${count} تطابقات`;
    article.insertBefore(badge, article.firstChild);
  });
  return hits;
}

function updateSearchNav(hits) {
  const nav = $('search-nav');
  if (!nav) return;
  const query = ($('message-search')?.value || '').trim();
  const show = Boolean(query);
  nav.classList.toggle('hidden', !show);
  nav.classList.toggle('flex', show);
  const label = $('search-nav-count');
  if (label) {
    label.textContent = hits.length
      ? `${searchIndex + 1} / ${hits.length} نتيجة`
      : 'لا توجد نتائج في نص الملاحظات';
  }
  hits.forEach((mark, index) => mark.classList.toggle('is-current', index === searchIndex));
}

function goToSearchHit(index, smooth = true) {
  if (!searchHits.length) return;
  searchIndex = (index + searchHits.length) % searchHits.length;
  updateSearchNav(searchHits);
  searchHits[searchIndex]?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
}

function stepSearchHit(direction) {
  goToSearchHit(searchIndex + direction);
}

function onMessageSearchInput() {
  const query = ($('message-search')?.value || '').trim();
  if (query !== lastSearchQuery) { searchIndex = 0; lastSearchQuery = query; }
  renderMessages();
  if (query) goToSearchHit(0);
}

function scrollChatToBottom(smooth = true) {
  window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }));
}

/* ---------- الإيماءات: ضغط طويل + سحب للرد + ترتيب المهام ---------- */
const NO_GESTURE_SELECTOR = 'input, textarea, select, audio, video, a, .voice-play, .voice-track, .task-check, .task-btn, .task-add, .menu-btn, .checklist-title, .file-plus-btn, .reply-quote, .task-grip';
const SWIPE_THRESHOLD = 64;

function setupChatGestures() {
  const container = $('messages-container');
  if (!container || container.dataset.gesturesReady) return;
  container.dataset.gesturesReady = '1';
  let gesture = null;
  let drag = null;

  container.addEventListener('pointerdown', event => {
    const grip = event.target.closest('.task-grip');
    if (grip) {
      startTaskDrag(event, grip);
      return;
    }
    if (event.pointerType === 'mouse') return;
    const article = event.target.closest('[data-note-id]');
    if (!article || event.target.closest(NO_GESTURE_SELECTOR) || multiSelectMode) return;
    const id = article.dataset.noteId;
    gesture = {
      article,
      id,
      pointerId: event.pointerId,
      x0: event.clientX,
      y0: event.clientY,
      mode: null,
      armed: false,
      row: article.closest('.msg-row'),
      timer: window.setTimeout(() => {
        if (gesture && !gesture.mode) {
          gesture.mode = 'long';
          suppressClickUntil = Date.now() + 700;
          Platform.haptic('medium');
          openNoteMenu(null, id);
        }
      }, 480)
    };
  });

  container.addEventListener('pointermove', event => {
    if (drag && event.pointerId === drag.pointerId) {
      moveTaskDrag(event);
      return;
    }
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    const dx = event.clientX - gesture.x0;
    const dy = event.clientY - gesture.y0;
    if (!gesture.mode && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
      window.clearTimeout(gesture.timer);
      if (Math.abs(dx) > Math.abs(dy) * 1.4) {
        gesture.mode = 'swipe';
        gesture.article.classList.add('is-swiping');
        try { gesture.article.setPointerCapture(event.pointerId); } catch (error) {}
      } else {
        gesture.mode = 'scroll';
      }
    }
    if (gesture.mode === 'swipe') {
      const pulled = Math.sign(dx) * Math.min(96, Math.abs(dx) * 0.7);
      gesture.article.style.transform = `translateX(${pulled}px)`;
      const progress = Math.min(1, Math.abs(pulled) / (SWIPE_THRESHOLD * 0.7));
      const icon = gesture.row?.querySelector('.swipe-reply-icon');
      if (icon) {
        icon.style.opacity = String(progress);
        icon.style.transform = `scale(${0.6 + 0.4 * progress})`;
        icon.classList.toggle('from-left', dx > 0);
        icon.classList.toggle('from-right', dx < 0);
      }
      const armed = Math.abs(dx) * 0.7 >= SWIPE_THRESHOLD * 0.7;
      if (armed && !gesture.armed) Platform.haptic('light');
      gesture.armed = armed;
      icon?.classList.toggle('is-armed', armed);
    }
  });

  const finish = event => {
    if (drag && event.pointerId === drag.pointerId) {
      endTaskDrag();
      return;
    }
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    window.clearTimeout(gesture.timer);
    const current = gesture;
    gesture = null;
    if (current.mode === 'swipe') {
      suppressClickUntil = Date.now() + 350;
      current.article.classList.remove('is-swiping');
      current.article.style.transform = '';
      const icon = current.row?.querySelector('.swipe-reply-icon');
      if (icon) {
        icon.style.opacity = '';
        icon.style.transform = '';
        icon.classList.remove('is-armed', 'from-left', 'from-right');
      }
      if (current.armed && event.type === 'pointerup') setReply(current.id);
    }
  };
  container.addEventListener('pointerup', finish);
  container.addEventListener('pointercancel', finish);

  container.addEventListener('contextmenu', event => {
    const article = event.target.closest('[data-note-id]');
    if (!article) return;
    event.preventDefault();
    if (multiSelectMode) return;
    if (Date.now() < suppressClickUntil && activeMenuNoteId) return;
    openNoteMenu(null, article.dataset.noteId);
  });

  container.addEventListener('click', event => {
    if (Date.now() < suppressClickUntil) {
      event.preventDefault();
      return;
    }
    const quote = event.target.closest('.reply-quote');
    if (quote) {
      event.stopPropagation();
      jumpToNote(quote.dataset.replyTarget);
      return;
    }
    const article = event.target.closest('[data-note-id]');
    if (!article) return;
    if (multiSelectMode) {
      if (!event.target.closest('audio, video')) {
        event.preventDefault();
        toggleNoteSelection(article.dataset.noteId);
      }
      return;
    }
    if (event.target.closest('input, textarea, select, audio, video, a, button, label, .voice-track')) return;
    const tapped = findNote(article.dataset.noteId);
    if (tapped?.type === 'file') { openFileNote(tapped); return; }
    openNoteDetail(article.dataset.noteId);
  });

  /* ترتيب المهام بالسحب من المقبض */
  function startTaskDrag(event, grip) {
    const row = grip.closest('.task-row');
    if (!row) return;
    event.preventDefault();
    drag = { row, list: row.parentElement, pointerId: event.pointerId, grip };
    row.classList.add('task-dragging');
    try { grip.setPointerCapture(event.pointerId); } catch (error) {}
    Platform.haptic('light');
  }

  function moveTaskDrag(event) {
    event.preventDefault();
    const under = document.elementFromPoint(event.clientX, event.clientY)?.closest('.task-row');
    if (under && under !== drag.row && under.parentElement === drag.list) {
      const rect = under.getBoundingClientRect();
      const before = event.clientY < rect.top + rect.height / 2;
      drag.list.insertBefore(drag.row, before ? under : under.nextSibling);
    }
  }

  function endTaskDrag() {
    const { row, list } = drag;
    drag = null;
    row.classList.remove('task-dragging');
    const note = findNote(row.dataset.taskNoteId);
    if (note?.items) {
      const order = Array.from(list.querySelectorAll(':scope > .task-row')).map(el => el.dataset.taskItemId);
      const reordered = order.map(id => note.items.find(item => item.id === id)).filter(Boolean);
      if (reordered.length === note.items.length) note.items = reordered;
      saveState();
    }
    renderMessages();
  }

  container.addEventListener('touchmove', event => {
    if (drag) event.preventDefault();
  }, { passive: false });
}

/* ---------- المهام ---------- */
function mutateChecklist(noteId, mutate) {
  const note = findNote(noteId);
  if (!note || note.type !== 'checklist') return;
  mutate(note);
  saveState();
  renderMessages();
  if (activeDetailNoteId === noteId) renderNoteDetail();
}

function toggleChecklistItem(noteId, itemId) {
  mutateChecklist(noteId, note => {
    const item = note.items.find(i => i.id === itemId);
    if (!item) return;
    item.done = !item.done;
    (item.subitems || []).forEach(sub => { sub.done = item.done; });
  });
}

async function editTaskItem(noteId, itemId) {
  const item = findNote(noteId)?.items?.find(i => i.id === itemId);
  if (!item) return;
  const value = await appPrompt('تعديل المهمة', 'أدخل النص الجديد للمهمة:', item.label);
  if (value) mutateChecklist(noteId, () => { item.label = value.trim(); });
}

async function editChecklistTitle(noteId) {
  const note = findNote(noteId);
  if (!note) return;
  const value = await appPrompt('عنوان القائمة', 'أدخل عنواناً للقائمة:', note.title || '');
  if (value) mutateChecklist(noteId, () => { note.title = value.trim(); });
}

async function addTaskItem(noteId) {
  const note = findNote(noteId);
  if (!note) return;
  const value = await appPrompt('إضافة مهام', 'اكتب مهمة جديدة، أو عدة مهام (كل سطر مهمة):', '');
  if (!value) return;
  const labels = value.split(/\r?\n/).map(line => line.replace(/^\s*(?:[-*•·▪◦]|\d+[.)\-])\s*/, '').trim()).filter(Boolean);
  if (!labels.length) return;
  const stamp = Date.now();
  mutateChecklist(noteId, () => {
    labels.forEach((label, index) => note.items.push({ id: `item_${stamp}_${index}`, label, done: false, subitems: [] }));
  });
}

async function addSubTask(noteId, itemId) {
  const item = findNote(noteId)?.items?.find(i => i.id === itemId);
  if (!item) return;
  const value = await appPrompt('إضافة مهمة فرعية', 'اكتب المهمة الفرعية:', '');
  if (!value) return;
  mutateChecklist(noteId, () => {
    item.subitems = item.subitems || [];
    item.subitems.push({ id: 'sub_' + Date.now(), label: value.trim(), done: false });
    item.done = false;
  });
}

async function editSubTask(noteId, itemId, subId) {
  const sub = findNote(noteId)?.items?.find(i => i.id === itemId)?.subitems?.find(s => s.id === subId);
  if (!sub) return;
  const value = await appPrompt('تعديل المهمة الفرعية', 'أدخل النص الجديد:', sub.label);
  if (value) mutateChecklist(noteId, () => { sub.label = value.trim(); });
}

async function deleteTaskItem(noteId, itemId) {
  const item = findNote(noteId)?.items?.find(i => i.id === itemId);
  if (!item) return;
  if ((item.subitems || []).length) {
    const confirmed = await appConfirm('حذف المهمة', 'هذه المهمة تحتوي مهام فرعية، هل تريد حذفها جميعاً؟', 'حذف');
    if (!confirmed) return;
  }
  mutateChecklist(noteId, note => { note.items = note.items.filter(i => i.id !== itemId); });
}

function toggleSubTask(noteId, itemId, subId) {
  mutateChecklist(noteId, note => {
    const item = note.items.find(i => i.id === itemId);
    const sub = item?.subitems?.find(s => s.id === subId);
    if (!sub) return;
    sub.done = !sub.done;
    item.done = item.subitems.length > 0 && item.subitems.every(candidate => candidate.done);
  });
}

function deleteSubTask(noteId, itemId, subId) {
  mutateChecklist(noteId, note => {
    const item = note.items.find(i => i.id === itemId);
    if (!item?.subitems) return;
    item.subitems = item.subitems.filter(s => s.id !== subId);
    item.done = item.subitems.length > 0 && item.subitems.every(sub => sub.done);
  });
}

/* ---------- حذف / قائمة الملاحظة ---------- */
async function deleteNote(noteId) {
  const thread = activeThread();
  if (!thread) return false;
  const confirmed = await appConfirm('حذف الملاحظة', 'هل تريد حذف هذه الملاحظة نهائياً؟', 'حذف');
  if (!confirmed) return false;
  Platform.cancelReminder(noteId);
  thread.notes = thread.notes.filter(n => n.id !== noteId);
  if (pendingReply?.id === noteId) clearReply();
  saveState();
  renderAll();
  return true;
}

function openNoteMenu(event, noteId) {
  if (event) event.stopPropagation();
  const note = findNote(noteId);
  if (!note) return;
  if (activeMenuNoteId === noteId && overlayStack.some(item => item.id === 'note-menu-modal')) return;
  activeMenuNoteId = noteId;
  noteMenuOpenedAt = Date.now();
  $('note-menu-pin-label').textContent = note.pinned ? 'إلغاء تثبيت الملاحظة' : 'تثبيت الملاحظة';
  $('note-menu-reminder-label').textContent = note.reminderAt ? 'إلغاء التذكير' : 'تشغيل تذكير';
  $('note-menu-comments')?.classList.toggle('hidden', note.type === 'file');
  $('note-menu-edit-label').textContent = note.type === 'checklist' ? 'تعديل عنوان القائمة'
    : note.type === 'date' ? 'تعديل عنوان الموعد' : 'تعديل الملاحظة';
  openOverlay('note-menu-modal', history => closeNoteMenu(history));
  guardMenu('note-menu-modal');
}

function closeNoteMenu(fromHistory) {
  closeOverlay('note-menu-modal', fromHistory);
  activeMenuNoteId = activeDetailNoteId;
}

function menuNoteOrClose() {
  const note = findNote(activeMenuNoteId);
  if (!note) closeNoteMenu();
  return note;
}

function menuReplyNote() {
  const note = menuNoteOrClose();
  if (!note) return;
  closeNoteMenu();
  if (activeDetailNoteId) closeNoteDetail();
  setReply(note.id);
}

function menuCommentsNote() {
  const note = menuNoteOrClose();
  if (!note || note.type === 'file') return;
  closeNoteMenu();
  if (activeDetailNoteId !== note.id) openNoteDetail(note.id);
  window.setTimeout(() => $('note-comment-input')?.focus(), 250);
}

async function menuEditNote() {
  const note = menuNoteOrClose();
  if (!note) return;
  closeNoteMenu();

  if (note.type === 'voice' || note.type === 'calc') {
    showToast('لا يمكن تعديل هذا النوع من الملاحظات', 'error');
    return;
  }
  if (note.type === 'file' && note.mediaType === 'pdf') {
    const value = await appPrompt('تعديل اسم ملف PDF', 'أدخل الاسم الجديد للملف:', note.name.replace(/\.pdf$/i, ''));
    if (value) {
      note.name = value.toLowerCase().endsWith('.pdf') ? value : `${value}.pdf`;
      saveState();
      renderAll();
    }
    return;
  }

  const oldText = note.type === 'checklist' ? note.title
    : note.type === 'date' ? (note.label || '')
    : note.type === 'link' ? (note.linkTitle || '')
    : (note.text || '');
  const title = note.type === 'checklist' ? 'عنوان القائمة' : note.type === 'date' ? 'عنوان الموعد' : 'تعديل الملاحظة';
  const value = await appPrompt(title, 'أدخل النص الجديد:', oldText);
  if (value === false || value === undefined) return;
  if (!value && note.type !== 'date' && note.type !== 'checklist') return;
  if (note.type === 'text' || note.type === 'file') note.text = value;
  else if (note.type === 'checklist') note.title = value || 'قائمة مهام';
  else if (note.type === 'date') note.label = value;
  else note.linkTitle = value;
  saveState();
  renderAll();
  if (activeDetailNoteId === note.id) renderNoteDetail();
}

function menuPinNote() {
  const note = menuNoteOrClose();
  if (!note) return;
  note.pinned = !note.pinned;
  saveState();
  renderAll();
  if (activeDetailNoteId === note.id) renderNoteDetail();
  closeNoteMenu();
}

async function menuDeleteNote() {
  const noteId = activeMenuNoteId;
  if (!noteId) return;
  closeNoteMenu();
  const deleted = await deleteNote(noteId);
  if (deleted && activeDetailNoteId === noteId) closeNoteDetail();
}

async function menuCopyNote() {
  const note = menuNoteOrClose();
  if (!note) return;
  const ok = await Platform.copyText(getNoteText(note));
  showToast(ok ? 'تم نسخ الملاحظة' : 'تعذر نسخ الملاحظة', ok ? 'normal' : 'error');
  closeNoteMenu();
}

async function menuShareNote() {
  const note = menuNoteOrClose();
  if (!note) return;
  closeNoteMenu();
  if (note.type === 'file' && note.source?.startsWith('data:') && Platform.isNative) {
    const result = await Platform.shareFile({ name: note.name || 'file', dataUrl: note.source, mime: note.mimeType, title: note.name });
    if (result === 'failed') showToast('تعذرت مشاركة الملف', 'error');
    return;
  }
  const result = await Platform.shareText({ title: 'ملاحظة من مفكرتي', text: getNoteText(note) });
  if (result === 'copied') showToast('تم نسخ الملاحظة (المشاركة غير متاحة)');
  else if (result === 'failed') showToast('تعذرت المشاركة', 'error');
}

function menuReminderNote() {
  const note = menuNoteOrClose();
  if (!note) return;
  closeNoteMenu();
  if (note.reminderAt) {
    cancelNoteReminder(note.id);
    return;
  }
  openReminderPicker(note.id);
}

function menuMultiSelect() {
  const noteId = activeMenuNoteId;
  closeNoteMenu();
  if (activeDetailNoteId) closeNoteDetail();
  startMultiSelect(noteId);
}

function openActiveNoteMenu() {
  if (activeDetailNoteId) openNoteMenu(null, activeDetailNoteId);
}

/* ---------- صفحة الملاحظة والتعليقات ---------- */
/* الصور والفيديوهات وPDF: تُفتح مباشرة بلا صفحة تعليقات */
function openFileNote(note) {
  if (!note.source) { showToast('هذا المرفق موجود على جهاز آخر ولم يُزامَن', 'error'); return; }
  if (note.mediaType === 'image') openImageViewer(note.source, note.text || '');
  else if (note.mediaType === 'video') openVideoPlayer(note.source, note.name || 'الفيديو');
  else openAttachmentNote(null, note.id);
}

function openNoteDetail(noteId) {
  const note = findNote(noteId);
  if (!note || note.type === 'file') return;
  activeDetailNoteId = noteId;
  activeMenuNoteId = noteId;
  renderNoteDetail();
  if (!overlayStack.some(item => item.id === 'note-detail-modal')) {
    openOverlay('note-detail-modal', history => closeNoteDetail(history));
  }
  $('note-detail-scroll').scrollTop = 0;
}

function closeNoteDetail(fromHistory) {
  closeOverlay('note-detail-modal', fromHistory);
  activeDetailNoteId = null;
  activeMenuNoteId = null;
  const video = document.querySelector('#note-detail-content video');
  if (video) video.pause();
  const audio = document.querySelector('#note-detail-content audio');
  if (audio) audio.pause();
}

function renderNoteDetail() {
  const note = findNote(activeDetailNoteId);
  const content = $('note-detail-content');
  if (!note || !content) return;
  const created = parseNoteDate(note);
  const meta = `
    <div class="flex items-center justify-between gap-2 mb-3 text-light-on-surface-variant dark:text-dark-on-surface-variant">
      <span class="inline-flex items-center gap-1.5 font-label text-label-md"><span class="material-symbols-outlined text-title-md" aria-hidden="true">${note.pinned ? 'push_pin' : 'sell'}</span>${NOTE_TYPE_LABELS[note.type] || 'ملاحظة'}</span>
      <span class="font-label text-label-sm">${created ? escapeHTML(formatDateTimeFull(created)) : escapeHTML(note.time || '')}</span>
    </div>`;
  let body = '';
  const textClass = 'selectable whitespace-pre-wrap break-words font-body text-body-lg text-light-on-surface dark:text-dark-on-surface';
  if (note.type === 'voice') {
    body = note.source ? `<audio controls src="${escapeHTML(note.source)}" class="w-full"></audio>` : missingMediaHtml(note, 'mic_off');
  } else if (note.type === 'file') {
    body = `
      ${note.mediaType === 'image' ? `<img src="${escapeHTML(note.source)}" alt="" onclick="openImageViewer(this.src, '${escapeHTML((note.text || '').replace(/'/g, ' '))}')" class="w-full max-h-[480px] object-contain rounded-xl cursor-zoom-in">` : ''}
      ${note.mediaType === 'video' ? `<video controls playsinline src="${escapeHTML(note.source)}" class="w-full max-h-[480px] rounded-xl bg-black"></video>` : ''}
      <p class="mt-3 font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface break-words">${escapeHTML(note.name)}</p>
      ${note.text ? `<p class="mt-2 ${textClass}">${escapeHTML(note.text)}</p>` : ''}
      ${note.mediaType === 'pdf' ? `<button type="button" onclick="openAttachmentNote(event, '${escapeHTML(note.id)}')" class="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container"><span class="material-symbols-outlined" aria-hidden="true">open_in_new</span>فتح الملف</button>` : ''}`;
  } else if (note.type === 'checklist') {
    const done = (note.items || []).filter(i => i.done).length;
    body = `
      <h3 class="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface break-words">${escapeHTML(note.title)}</h3>
      <p class="mt-1 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">${done} من ${(note.items || []).length} مكتملة</p>
      <ul class="mt-3 flex flex-col gap-2">${(note.items || []).map(item => `
        <li>
          <div class="flex items-center gap-2"><button type="button" class="task-check ${item.done ? 'is-done' : ''}" role="checkbox" aria-checked="${item.done ? 'true' : 'false'}" onclick="toggleChecklistItem('${escapeHTML(note.id)}', '${escapeHTML(item.id)}')"><span class="material-symbols-outlined" aria-hidden="true">check</span></button><span class="selectable break-words ${item.done ? 'line-through opacity-60' : ''}">${escapeHTML(item.label)}</span></div>
          ${(item.subitems || []).map(sub => `<div class="flex items-center gap-2 pr-9 mt-1"><span class="material-symbols-outlined text-title-md opacity-70" aria-hidden="true">${sub.done ? 'check_box' : 'check_box_outline_blank'}</span><span class="selectable break-words ${sub.done ? 'line-through opacity-60' : ''}">${escapeHTML(sub.label)}</span></div>`).join('')}
        </li>`).join('')}</ul>`;
  } else if (note.type === 'link') {
    body = `
      <a href="${escapeHTML(safeWebUrl(note.url))}" target="_blank" rel="noopener noreferrer" class="block">
        <h3 class="font-headline text-title-lg text-light-primary dark:text-dark-primary break-words">${escapeHTML(note.linkTitle)}</h3>
        <p class="mt-2 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant break-words">${escapeHTML(note.linkDesc)}</p>
        <p class="mt-2 text-label-md text-light-primary dark:text-dark-primary break-all" dir="ltr">${escapeHTML(safeWebUrl(note.url))}</p>
      </a>
      ${note.text ? `<p class="mt-3 ${textClass}">${escapeHTML(note.text)}</p>` : ''}`;
  } else if (note.type === 'calc') {
    body = `<div dir="ltr"><p class="calc-note-expr selectable break-all">${escapeHTML(note.expression)}</p><p class="calc-note-result selectable break-all">= ${escapeHTML(note.result)}</p></div>`;
  } else if (note.type === 'date') {
    const date = new Date(note.at);
    const valid = !Number.isNaN(date.getTime());
    body = `<h3 class="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface break-words">${escapeHTML(note.label || 'موعد')}</h3>
      ${valid ? `<p class="mt-2 selectable font-body text-body-lg text-light-on-surface dark:text-dark-on-surface">${escapeHTML(formatDateTimeFull(date))}</p><p class="mt-1 text-label-md text-light-primary dark:text-dark-primary">${escapeHTML(relativeWhen(date))}</p>` : ''}`;
  } else {
    body = `<p class="${textClass}">${escapeHTML(note.text || '')}</p>`;
  }
  const reminder = note.reminderAt && !Number.isNaN(new Date(note.reminderAt).getTime())
    ? `<p class="mt-4 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant"><span class="material-symbols-outlined text-title-md" aria-hidden="true">alarm</span>تذكير: ${escapeHTML(formatDateTimeFull(new Date(note.reminderAt)))}</p>`
    : '';
  const quote = note.replyTo ? `<div class="mb-3 detail-quote">${replyQuoteHtml(note)}</div>` : '';
  content.innerHTML = meta + quote + body + reminder;
  content.querySelectorAll('.reply-quote').forEach(button => {
    button.addEventListener('click', () => { closeNoteDetail(); window.setTimeout(() => jumpToNote(button.dataset.replyTarget), 120); });
  });
  renderNoteComments();
}

function renderNoteComments() {
  const note = findNote(activeDetailNoteId);
  const list = $('note-comments-list');
  if (!note || !list) return;
  const comments = note.comments || [];
  $('note-comments-count').textContent = String(comments.length);
  list.innerHTML = comments.length ? comments.map(comment => {
    const when = comment.createdAt ? new Date(comment.createdAt) : null;
    const stamp = when && !Number.isNaN(when.getTime()) ? `${dayLabel(when)} • ${formatClock(when)}` : '';
    return `
      <div class="comment-item">
        <div class="min-w-0 flex-1">
          <p class="selectable whitespace-pre-wrap break-words text-body-md text-light-on-surface dark:text-dark-on-surface">${escapeHTML(comment.text)}</p>
          ${stamp ? `<p class="mt-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">${escapeHTML(stamp)}</p>` : ''}
        </div>
        <button type="button" onclick="deleteNoteComment('${escapeHTML(comment.id)}')" class="w-8 h-8 rounded-full inline-flex items-center justify-center text-red-500 hover:bg-red-500/10 shrink-0" aria-label="حذف التعليق">
          <span class="material-symbols-outlined text-title-md" aria-hidden="true">delete</span>
        </button>
      </div>`;
  }).join('') : '<p class="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">لا توجد تعليقات بعد. اكتب أول تعليق بالأسفل.</p>';
}

function addNoteComment(event) {
  event.preventDefault();
  const input = $('note-comment-input');
  const text = input.value.trim();
  if (!text) return;
  const note = findNote(activeDetailNoteId);
  if (!note) return;
  note.comments = note.comments || [];
  note.comments.push({ id: 'comment_' + Date.now(), text, createdAt: new Date().toISOString() });
  input.value = '';
  input.style.height = 'auto';
  saveState();
  renderNoteComments();
  renderMessages();
  const scroller = $('note-detail-scroll');
  window.requestAnimationFrame(() => { scroller.scrollTop = scroller.scrollHeight; });
}

function deleteNoteComment(commentId) {
  const note = findNote(activeDetailNoteId);
  if (!note?.comments) return;
  note.comments = note.comments.filter(comment => comment.id !== commentId);
  saveState();
  renderNoteComments();
  renderMessages();
}

/* ---------- التحديد المتعدد ---------- */
function startMultiSelect(firstNoteId) {
  multiSelectMode = true;
  selectedNoteIds = new Set(firstNoteId ? [firstNoteId] : []);
  openOverlay('multi-select-toolbar', history => cancelMultiSelect(history));
  updateMultiSelectCount();
  renderMessages();
}

function cancelMultiSelect(fromHistory) {
  if (!multiSelectMode) return;
  multiSelectMode = false;
  selectedNoteIds.clear();
  closeOverlay('multi-select-toolbar', fromHistory);
  renderMessages();
}

function toggleNoteSelection(noteId) {
  if (selectedNoteIds.has(noteId)) selectedNoteIds.delete(noteId);
  else selectedNoteIds.add(noteId);
  updateMultiSelectCount();
  const row = document.querySelector(`[data-row-id="${CSS.escape(noteId)}"]`);
  if (row) {
    const selected = selectedNoteIds.has(noteId);
    row.classList.toggle('is-selected', selected);
    row.querySelector('.select-badge')?.remove();
    if (selected) row.insertAdjacentHTML('beforeend', '<span class="select-badge material-symbols-outlined" aria-hidden="true">check_circle</span>');
  }
}

function updateMultiSelectCount() {
  const count = $('multi-select-count');
  if (count) count.textContent = `${selectedNoteIds.size} محدد`;
}

function selectedNotesText() {
  const thread = activeThread();
  return thread?.notes.filter(note => selectedNoteIds.has(note.id)).map(getNoteText).join('\n\n') || '';
}

async function deleteSelectedNotes() {
  if (!selectedNoteIds.size) return;
  const confirmed = await appConfirm('حذف الملاحظات', `هل تريد حذف ${selectedNoteIds.size} ملاحظة محددة؟`, 'حذف');
  if (!confirmed) return;
  const thread = activeThread();
  if (thread) {
    thread.notes.filter(note => selectedNoteIds.has(note.id)).forEach(note => Platform.cancelReminder(note.id));
    thread.notes = thread.notes.filter(note => !selectedNoteIds.has(note.id));
  }
  saveState();
  cancelMultiSelect();
  renderAll();
}

async function copySelectedNotes() {
  if (!selectedNoteIds.size) return;
  const ok = await Platform.copyText(selectedNotesText());
  showToast(ok ? 'تم نسخ الملاحظات المحددة' : 'تعذر النسخ', ok ? 'normal' : 'error');
}

async function shareSelectedNotes() {
  if (!selectedNoteIds.size) return;
  const result = await Platform.shareText({ title: 'ملاحظات من مفكرتي', text: selectedNotesText() });
  if (result === 'copied') showToast('تم نسخ الملاحظات (المشاركة غير متاحة)');
  else if (result === 'failed') showToast('تعذرت المشاركة', 'error');
}

function pinSelectedNotes() {
  const thread = activeThread();
  if (!thread || !selectedNoteIds.size) return;
  thread.notes.forEach(note => { if (selectedNoteIds.has(note.id)) note.pinned = true; });
  saveState();
  cancelMultiSelect();
  renderAll();
}

/* ---------- قائمة + على بطاقات الملفات ---------- */
let filePlusNoteId = null;

function openFilePlusMenu(event, noteId) {
  event?.stopPropagation();
  filePlusNoteId = noteId;
  openOverlay('file-plus-modal', history => closeFilePlusMenu(history));
}

function closeFilePlusMenu(fromHistory) {
  closeOverlay('file-plus-modal', fromHistory);
}
