/* طبقة التوافق بين المتصفح وتطبيق أندرويد (Capacitor) — مشاركة، حافظة، ملفات، تذكيرات، اهتزاز */
(function () {
  const cap = window.Capacitor;
  const native = !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
  const cache = {};

  function plugin(name) {
    if (!native || typeof cap.registerPlugin !== 'function') return null;
    if (!(name in cache)) {
      try { cache[name] = cap.registerPlugin(name); } catch (error) { cache[name] = null; }
    }
    return cache[name];
  }

  function hashId(value) {
    let hash = 0;
    const text = String(value);
    for (let i = 0; i < text.length; i += 1) hash = (Math.imul(31, hash) + text.charCodeAt(i)) | 0;
    return (Math.abs(hash) % 2000000000) + 1;
  }

  function dataUrlParts(dataUrl) {
    const [header, base64] = String(dataUrl || '').split(',');
    const mime = (/data:([^;]+)/.exec(header || '') || [])[1] || 'application/octet-stream';
    return { mime, base64: base64 || '' };
  }

  function base64ToBlob(base64, mime) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  function safeFileName(name, fallback = 'file') {
    const cleaned = String(name || fallback).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
    return cleaned || fallback;
  }

  async function copyText(text) {
    const value = String(text ?? '');
    const clipboard = plugin('Clipboard');
    if (clipboard) {
      try { await clipboard.write({ string: value }); return true; } catch (error) {}
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch (error) {}
    try {
      const area = document.createElement('textarea');
      area.value = value;
      area.setAttribute('readonly', '');
      area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
      document.body.appendChild(area);
      area.select();
      area.setSelectionRange(0, value.length);
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch (error) {
      return false;
    }
  }

  /** يعيد: 'shared' | 'copied' | 'cancelled' | 'failed' */
  async function shareText({ title = '', text = '' } = {}) {
    const share = plugin('Share');
    if (share) {
      try {
        await share.share({ title, text, dialogTitle: title || 'مشاركة' });
        return 'shared';
      } catch (error) {
        if (/cancel/i.test(String(error?.message || error))) return 'cancelled';
      }
    } else if (navigator.share) {
      try {
        await navigator.share({ title, text });
        return 'shared';
      } catch (error) {
        if (error?.name === 'AbortError') return 'cancelled';
      }
    }
    return (await copyText(text)) ? 'copied' : 'failed';
  }

  function downloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  /**
   * حفظ/مشاركة ملف. المدخلات: name + (text | dataUrl) + mime.
   * على أندرويد: يُكتب في الذاكرة المؤقتة ثم تُفتح شاشة المشاركة (يمكن اختيار «حفظ» أو أي تطبيق).
   * يعيد: 'shared' | 'saved' | 'cancelled' | 'failed'
   */
  async function shareFile({ name, text, dataUrl, mime = 'application/octet-stream', title = '' }) {
    const fileName = safeFileName(name);
    const filesystem = plugin('Filesystem');
    const share = plugin('Share');
    if (filesystem && share) {
      try {
        const data = dataUrl ? dataUrlParts(dataUrl).base64 : text;
        const options = { path: fileName, data, directory: 'CACHE', recursive: true };
        if (!dataUrl) options.encoding = 'utf8';
        const written = await filesystem.writeFile(options);
        await share.share({ title: title || fileName, url: written.uri, dialogTitle: title || fileName });
        return 'shared';
      } catch (error) {
        if (/cancel/i.test(String(error?.message || error))) return 'cancelled';
        return 'failed';
      }
    }
    try {
      let blob;
      if (dataUrl) {
        const parts = dataUrlParts(dataUrl);
        blob = base64ToBlob(parts.base64, parts.mime || mime);
      } else {
        blob = new Blob([text], { type: mime });
      }
      const file = new File([blob], fileName, { type: blob.type });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
        await navigator.share({ files: [file], title: title || fileName });
        return 'shared';
      }
      downloadBlob(blob, fileName);
      return 'saved';
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled';
      return 'failed';
    }
  }

  function haptic(kind = 'light') {
    const haptics = plugin('Haptics');
    if (haptics) {
      haptics.impact({ style: kind === 'heavy' ? 'HEAVY' : kind === 'medium' ? 'MEDIUM' : 'LIGHT' }).catch(() => {});
      return;
    }
    try { if (navigator.vibrate) navigator.vibrate(kind === 'heavy' ? 40 : kind === 'medium' ? 25 : 12); } catch (error) {}
  }

  /* ---------- التذكيرات ---------- */
  const webTimers = new Map();
  let channelReady = false;

  async function ensureNotificationPermission(askUser = true) {
    const notifications = plugin('LocalNotifications');
    if (notifications) {
      try {
        let status = await notifications.checkPermissions();
        if (status.display !== 'granted' && askUser) status = await notifications.requestPermissions();
        return status.display === 'granted';
      } catch (error) {
        return false;
      }
    }
    if ('Notification' in window) {
      if (Notification.permission === 'granted') return true;
      if (Notification.permission === 'default' && askUser) {
        try { return (await Notification.requestPermission()) === 'granted'; } catch (error) { return false; }
      }
    }
    return false;
  }

  /** يعيد true إذا جُدول التذكير في النظام (يعمل والتطبيق مغلق)، وfalse إذا اقتصر على مؤقّت داخل الصفحة */
  async function scheduleReminder({ id, title, body, at, onFire }) {
    const when = new Date(at);
    const delay = when.getTime() - Date.now();
    if (Number.isNaN(delay) || delay <= 0) return false;
    const notifications = plugin('LocalNotifications');
    if (notifications) {
      try {
        if (!(await ensureNotificationPermission(true))) return false;
        if (!channelReady) {
          try {
            await notifications.createChannel({ id: 'reminders', name: 'التذكيرات', description: 'تذكيرات الملاحظات', importance: 4, visibility: 1, vibration: true });
          } catch (error) {}
          channelReady = true;
        }
        await notifications.schedule({
          notifications: [{
            id: hashId(id),
            title,
            body,
            channelId: 'reminders',
            smallIcon: 'ic_stat_notify',
            schedule: { at: when, allowWhileIdle: true }
          }]
        });
        return true;
      } catch (error) {
        return false;
      }
    }
    if (webTimers.has(id)) window.clearTimeout(webTimers.get(id));
    if (delay <= 2147483647) {
      webTimers.set(id, window.setTimeout(() => {
        webTimers.delete(id);
        if ('Notification' in window && Notification.permission === 'granted') {
          try { new Notification(title, { body }); } catch (error) {}
        }
        if (typeof onFire === 'function') onFire();
      }, delay));
    }
    return false;
  }

  async function cancelReminder(id) {
    if (webTimers.has(id)) {
      window.clearTimeout(webTimers.get(id));
      webTimers.delete(id);
    }
    const notifications = plugin('LocalNotifications');
    if (notifications) {
      try { await notifications.cancel({ notifications: [{ id: hashId(id) }] }); } catch (error) {}
    }
  }

  async function cancelAllReminders() {
    webTimers.forEach(timer => window.clearTimeout(timer));
    webTimers.clear();
    const notifications = plugin('LocalNotifications');
    if (notifications) {
      try {
        const pending = await notifications.getPending();
        if (pending.notifications?.length) await notifications.cancel({ notifications: pending.notifications });
      } catch (error) {}
    }
  }

  /* ---------- المنبهات الدقيقة (Exact Alarms) ---------- */
  /** 'granted' | 'denied' | 'unsupported' (ويب أو نظام لا يدعمها) | 'unknown' */
  async function exactAlarmStatus() {
    const notifications = plugin('LocalNotifications');
    if (!notifications || typeof notifications.checkExactNotificationSetting !== 'function') return 'unsupported';
    try {
      const result = await notifications.checkExactNotificationSetting();
      return result.exact_alarm === 'granted' ? 'granted' : 'denied';
    } catch (error) {
      return 'unknown';
    }
  }

  async function openExactAlarmSettings() {
    const notifications = plugin('LocalNotifications');
    if (!notifications || typeof notifications.changeExactNotificationSetting !== 'function') return 'unsupported';
    try {
      const result = await notifications.changeExactNotificationSetting();
      return result.exact_alarm === 'granted' ? 'granted' : 'denied';
    } catch (error) {
      return 'unknown';
    }
  }

  /* ---------- زر الرجوع في أندرويد ---------- */
  function onBackButton(handler) {
    const app = plugin('App');
    if (!app || typeof app.addListener !== 'function') return false;
    try { app.addListener('backButton', handler); return true; } catch (error) { return false; }
  }

  function exitApp() {
    const app = plugin('App');
    if (app && typeof app.exitApp === 'function') { try { app.exitApp(); } catch (error) {} }
  }

  window.Platform = {
    isNative: native,
    plugin,
    copyText,
    shareText,
    shareFile,
    haptic,
    dataUrlParts,
    base64ToBlob,
    downloadBlob,
    ensureNotificationPermission,
    scheduleReminder,
    cancelReminder,
    cancelAllReminders,
    exactAlarmStatus,
    openExactAlarmSettings,
    onBackButton,
    exitApp
  };
})();
