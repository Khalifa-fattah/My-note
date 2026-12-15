/* مفكرتي — صفحة الإعدادات (تبويبات: المظهر، المزامنة، البيانات، حول) */
let settingsTab = 'appearance';

function toggleSettingsModal(show, fromHistory) {
  if (show) {
    renderSettings();
    setSettingsTab(settingsTab);
    openOverlay('settings-modal', history => toggleSettingsModal(false, history));
  } else {
    closeOverlay('settings-modal', fromHistory);
  }
}

function setSettingsTab(tab) {
  settingsTab = tab;
  document.querySelectorAll('[data-settings-tab]').forEach(btn => {
    const active = btn.dataset.settingsTab === tab;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.querySelectorAll('[data-settings-panel]').forEach(panel => {
    const active = panel.dataset.settingsPanel === tab;
    panel.classList.toggle('hidden', !active);
    panel.classList.toggle('flex', active);
  });
  if (tab === 'data') renderSettingsStats();
}

function renderSettings() {
  renderThemeOptions();
  renderFontOptions();
  renderFontSizeOptions();
  renderBubbleOptions();
  renderSettingsStats();
  renderLinkPreviewSwitch();
  renderReminderSettings();
  syncDarkUi();
}

function renderThemeOptions() {
  const container = $('theme-options-container');
  if (!container) return;
  const current = localStorage.getItem('mufakkirati_theme') || 'burgundy';
  container.innerHTML = Object.entries(themesConfig).map(([key, t]) => `
    <button type="button" onclick="applyTheme('${key}')" data-theme-key="${key}" class="theme-swatch ${key === current ? 'is-active' : ''}" style="--swatch:${t.primary}" aria-label="${escapeHTML(t.name)}" title="${escapeHTML(t.name)}">
      <span class="material-symbols-outlined" aria-hidden="true">check</span>
    </button>`).join('');
  const label = $('theme-name-label');
  if (label) label.textContent = themesConfig[current]?.name || '';
}

function renderFontOptions() {
  const container = $('font-options-container');
  if (!container) return;
  const current = localStorage.getItem('mufakkirati_font') || 'cairo';
  container.innerHTML = Object.entries(fontsConfig).map(([key, f]) => `
    <button type="button" onclick="applyFont('${key}')" data-font-key="${key}" class="option-row ${key === current ? 'is-active' : ''}">
      <span style="font-family:${f.fontFamily}">${f.name}</span>
      <span class="material-symbols-outlined option-check" aria-hidden="true">check_circle</span>
    </button>`).join('');
}

function renderFontSizeOptions() {
  const container = $('fontsize-options-container');
  if (!container) return;
  const current = localStorage.getItem('mufakkirati_fontsize') || 'md';
  container.innerHTML = Object.entries(fontSizesConfig).map(([key, fs]) => `
    <button type="button" onclick="applyFontSize('${key}')" data-size-key="${key}" class="${key === current ? 'is-active' : ''}">${fs.name}</button>`).join('');
}

function renderBubbleOptions() {
  const styles = $('bubble-style-container');
  const radius = $('bubble-radius-container');
  if (!styles || !radius) return;
  const currentStyle = localStorage.getItem('mufakkirati_bubble_style') || 'gradient';
  const currentRadius = localStorage.getItem('mufakkirati_bubble_radius') || 'soft';
  styles.innerHTML = Object.entries(bubbleStylesConfig).map(([key, b]) => `
    <button type="button" onclick="applyBubbleStyle('${key}')" data-bubble-style-key="${key}" class="bubble-style-card ${key === currentStyle ? 'is-active' : ''}">
      <span class="bubble-style-preview" data-preview-style="${key}"><span class="bubble preview-mini"><span class="bubble-text">مرحباً</span></span></span>
      <span class="bubble-style-name">${b.name}</span>
    </button>`).join('');
  radius.innerHTML = Object.entries(bubbleRadiusConfig).map(([key, r]) => `
    <button type="button" onclick="applyBubbleRadius('${key}')" data-bubble-radius-key="${key}" class="${key === currentRadius ? 'is-active' : ''}">${r.name}</button>`).join('');
}

function renderSettingsStats() {
  const box = $('settings-stats');
  if (!box) return;
  const notes = state.threads.reduce((sum, t) => sum + t.notes.length, 0);
  const files = state.threads.reduce((sum, t) => sum + t.notes.filter(n => n.type === 'file' || n.type === 'voice').length, 0);
  const cell = (value, label) => `<div class="stat-cell"><p class="stat-value tabular-nums">${value}</p><p class="stat-label">${label}</p></div>`;
  box.innerHTML = cell(state.threads.length, 'موضوع') + cell(notes, 'ملاحظة') + cell(files, 'مرفق');
}

/* ---------- معاينة الروابط (اختيارية) ---------- */
function linkPreviewsEnabled() {
  try { return localStorage.getItem('mufakkirati_link_previews') !== '0'; } catch (error) { return true; }
}

function renderLinkPreviewSwitch() {
  $('link-preview-switch')?.setAttribute('aria-checked', linkPreviewsEnabled() ? 'true' : 'false');
}

function toggleLinkPreviews() {
  const next = !linkPreviewsEnabled();
  try { localStorage.setItem('mufakkirati_link_previews', next ? '1' : '0'); } catch (error) {}
  renderLinkPreviewSwitch();
  renderMessages();
  showToast(next ? 'تم تشغيل معاينة الروابط' : 'تم إيقاف معاينة الروابط');
}

/* ---------- المنبهات الدقيقة (Exact Alarms) ---------- */
async function renderReminderSettings() {
  const status = $('exact-alarm-status');
  const button = $('exact-alarm-btn');
  if (!status) return;
  const result = Platform.isNative ? await Platform.exactAlarmStatus() : 'unsupported';
  const texts = {
    granted: 'مفعّلة — تصل التذكيرات في وقتها',
    denied: 'غير مفعّلة — قد تتأخر التذكيرات',
    unsupported: Platform.isNative ? 'غير مدعومة على هذا الجهاز' : 'متاحة في تطبيق أندرويد فقط',
    unknown: 'تعذر التحقق من حالة الصلاحية'
  };
  status.textContent = texts[result] || texts.unknown;
  const showButton = Platform.isNative && (result === 'denied' || result === 'unknown');
  button?.classList.toggle('hidden', !showButton);
}

async function openExactAlarmSettings() {
  const result = await Platform.openExactAlarmSettings();
  if (result === 'unsupported') showToast('هذا الجهاز لا يدعم فتح إعدادات المنبهات الدقيقة', 'error');
  renderReminderSettings();
}

/* عند العودة من إعدادات النظام أعد فحص الصلاحية فعلياً */
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') renderReminderSettings();
});
