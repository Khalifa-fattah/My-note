/* مفكرتي — الأدوات: حاسبة، حفظ تاريخ كملاحظة، تذكيرات */

/* ---------- قائمة الأدوات ---------- */
function openToolsSheet() {
  openOverlay('tools-modal', history => closeToolsSheet(history));
}

function closeToolsSheet(fromHistory) {
  closeOverlay('tools-modal', fromHistory);
}

async function toolShareThread() {
  closeToolsSheet();
  await shareThreadText();
}

/* ---------- الحاسبة (محلل آمن بدون eval) ---------- */
let calcExpression = '';
let calcLastResult = null;

function toLatinDigits(text) {
  return String(text).replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 1776));
}

function evaluateExpression(source) {
  const text = toLatinDigits(source).replace(/[×xX*]/g, '*').replace(/[÷/]/g, '/').replace(/[−–—]/g, '-').replace(/٫/g, '.').replace(/\s+/g, '');
  if (!text) throw new Error('empty');
  let pos = 0;
  const peek = () => text[pos];
  function number() {
    const match = /^\d*\.?\d+|^\d+\.?/.exec(text.slice(pos));
    if (!match) throw new Error('number');
    pos += match[0].length;
    return parseFloat(match[0]);
  }
  function primary() {
    let value;
    if (peek() === '(') {
      pos += 1;
      value = expr();
      if (peek() !== ')') throw new Error('paren');
      pos += 1;
    } else if (peek() === '-') {
      pos += 1;
      value = -primary();
    } else if (peek() === '+') {
      pos += 1;
      value = primary();
    } else {
      value = number();
    }
    while (peek() === '%') { pos += 1; value /= 100; }
    return value;
  }
  function term() {
    let value = primary();
    while (peek() === '*' || peek() === '/') {
      const op = text[pos++];
      const right = primary();
      value = op === '*' ? value * right : value / right;
    }
    return value;
  }
  function expr() {
    let value = term();
    while (peek() === '+' || peek() === '-') {
      const op = text[pos++];
      const right = term();
      value = op === '+' ? value + right : value - right;
    }
    return value;
  }
  const result = expr();
  if (pos !== text.length || !Number.isFinite(result)) throw new Error('invalid');
  return result;
}

function formatCalcNumber(value) {
  const rounded = Number(value.toPrecision(12));
  return rounded.toLocaleString('en-US', { maximumFractionDigits: 10 });
}

function updateCalcDisplay() {
  const input = $('calculator-expression');
  const out = $('calculator-result');
  input.value = calcExpression;
  if (!calcExpression) {
    out.textContent = '0';
    out.classList.remove('is-invalid');
    calcLastResult = null;
    return;
  }
  try {
    calcLastResult = formatCalcNumber(evaluateExpression(calcExpression));
    out.textContent = calcLastResult;
    out.classList.remove('is-invalid');
  } catch (error) {
    calcLastResult = null;
    out.textContent = /[+\-×÷−(.]$/.test(calcExpression) ? '…' : 'غير صالح';
    out.classList.toggle('is-invalid', out.textContent === 'غير صالح');
  }
}

function calcPress(key) {
  if (key === 'C') calcExpression = '';
  else if (key === '⌫') calcExpression = calcExpression.slice(0, -1);
  else if (key === '=') {
    if (calcLastResult !== null) calcExpression = calcLastResult.replace(/,/g, '');
  } else {
    calcExpression += key;
  }
  updateCalcDisplay();
}

function openCalculator() {
  closeToolsSheet();
  calcExpression = '';
  updateCalcDisplay();
  const input = $('calculator-expression');
  input.onkeydown = event => {
    if (event.key === 'Enter') { event.preventDefault(); calcPress('='); }
  };
  input.oninput = () => { calcExpression = toLatinDigits(input.value); updateCalcDisplay(); };
  openOverlay('calculator-modal', history => closeCalculator(history));
}

function openCalculatorFromFile() {
  closeFilePlusMenu();
  openCalculator();
}

function closeCalculator(fromHistory) {
  closeOverlay('calculator-modal', fromHistory);
}

function saveCalculatorResult() {
  if (!calcExpression || calcLastResult === null) {
    showToast('أدخل عملية حسابية صحيحة', 'error');
    return;
  }
  const thread = activeThread();
  if (!thread) return;
  const note = makeNote('calc', { expression: calcExpression, result: calcLastResult });
  const reply = takeReply();
  if (reply) note.replyTo = reply;
  thread.notes.push(note);
  thread.lastTime = note.time;
  saveState();
  renderAll();
  closeCalculator();
  scrollChatToBottom(true);
  showToast('تم حفظ النتيجة كملاحظة');
}

/* ---------- نافذة التاريخ: ملاحظة موعد / تذكير / موعد ملف ---------- */
let dateMode = 'note';
let dateTargetNoteId = null;

function toLocalInputValue(date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function showDatePicker({ title, mode, noteId = null, defaultDate = new Date(), withLabel = false, withRemind = false }) {
  dateMode = mode;
  dateTargetNoteId = noteId;
  $('date-picker-title').textContent = title;
  $('date-picker-value').value = toLocalInputValue(defaultDate);
  $('date-picker-label').value = '';
  $('date-picker-remind').checked = false;
  $('date-picker-label-wrap').classList.toggle('hidden', !withLabel);
  $('date-picker-remind-wrap').classList.toggle('hidden', !withRemind);
  $('date-picker-remind-wrap').classList.toggle('flex', withRemind);
  openOverlay('date-picker-modal', history => closeDatePicker(history));
}

function openDateNote() {
  closeToolsSheet();
  showDatePicker({ title: 'حفظ تاريخ ووقت كملاحظة', mode: 'note', withLabel: true, withRemind: true });
}

function openDateForFile() {
  const noteId = filePlusNoteId;
  closeFilePlusMenu();
  showDatePicker({ title: 'حفظ موعد لهذا الملف', mode: 'file-date', noteId, withLabel: true, withRemind: true });
}

function openReminderPicker(noteId) {
  showDatePicker({ title: 'تشغيل تذكير للملاحظة', mode: 'reminder', noteId, defaultDate: new Date(Date.now() + 3600000) });
}

function dateQuick(kind) {
  const now = new Date();
  let target = now;
  if (kind === 1) target = new Date(now.getTime() + 3600000);
  if (kind === 2) { target = new Date(now); target.setDate(target.getDate() + 1); target.setHours(8, 0, 0, 0); }
  $('date-picker-value').value = toLocalInputValue(target);
}

function closeDatePicker(fromHistory) {
  closeOverlay('date-picker-modal', fromHistory);
}

async function confirmDatePicker() {
  const value = $('date-picker-value').value;
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) {
    showToast('اختر تاريخاً صحيحاً', 'error');
    return;
  }
  const thread = activeThread();
  if (!thread) return;

  if (dateMode === 'reminder') {
    if (date.getTime() <= Date.now()) {
      showToast('اختر وقتاً في المستقبل', 'error');
      return;
    }
    const noteId = dateTargetNoteId;
    closeDatePicker();
    await setNoteReminder(noteId, date);
    return;
  }

  const label = $('date-picker-label').value.trim();
  const remind = $('date-picker-remind').checked && date.getTime() > Date.now();
  const target = dateMode === 'file-date' ? findNote(dateTargetNoteId) : null;
  const note = makeNote('date', { at: date.toISOString(), label: label || (target?.name ? `موعد: ${target.name}` : '') });
  const reply = takeReply();
  if (reply) note.replyTo = reply;
  thread.notes.push(note);
  thread.lastTime = note.time;
  closeDatePicker();
  if (remind) await setNoteReminder(note.id, date, false);
  saveState();
  renderAll();
  scrollChatToBottom(true);
  showToast('تم حفظ الموعد كملاحظة');
}

/* ---------- التذكيرات ---------- */
async function setNoteReminder(noteId, date, announce = true) {
  const note = findNote(noteId);
  if (!note) return;
  note.reminderAt = date.toISOString();
  saveState();
  const system = await Platform.scheduleReminder({
    id: note.id,
    title: 'تذكير مفكرتي',
    body: truncateText(getNoteText(note), 120),
    at: date,
    onFire: () => showToast(`تذكير: ${truncateText(getNoteText(note), 80)}`)
  });
  renderMessages();
  if (activeDetailNoteId === noteId) renderNoteDetail();
  if (announce) {
    showToast(system || !Platform.isNative
      ? `تم ضبط التذكير: ${formatDateTimeFull(date)}`
      : 'تم الحفظ، لكن فعّل إذن الإشعارات من إعدادات الهاتف ليصلك التذكير', system || !Platform.isNative ? 'normal' : 'error');
  }
}

async function cancelNoteReminder(noteId) {
  const note = findNote(noteId);
  if (!note) return;
  delete note.reminderAt;
  await Platform.cancelReminder(noteId);
  saveState();
  renderMessages();
  if (activeDetailNoteId === noteId) renderNoteDetail();
  showToast('تم إلغاء التذكير');
}

async function restoreReminders() {
  const now = Date.now();
  for (const thread of state.threads) {
    for (const note of thread.notes) {
      if (!note.reminderAt) continue;
      const when = new Date(note.reminderAt);
      if (Number.isNaN(when.getTime()) || when.getTime() <= now) continue;
      // على أندرويد التذكير مجدول في النظام مسبقاً؛ نعيد جدولته فقط في المتصفح
      if (!Platform.isNative) {
        await Platform.scheduleReminder({
          id: note.id, title: 'تذكير مفكرتي', body: truncateText(getNoteText(note), 120), at: when,
          onFire: () => showToast(`تذكير: ${truncateText(getNoteText(note), 80)}`)
        });
      }
    }
  }
}
