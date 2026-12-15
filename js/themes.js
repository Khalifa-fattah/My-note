/* مفكرتي — الثيمات والخطوط وتصميم الفقاعات.
   التباين: لون التعبئة (--app-accent) يُغمَّق تلقائياً حتى يحقق نسبة تباين 5:1 على الأقل مع الكتابة البيضاء (معيار WCAG AA)،
   ولون النص على الوضع الداكن (--app-accent-dark) يُفتَّح حتى يحقق 6:1 على الخلفية الداكنة. */
const themesConfig = {
  burgundy: { name: 'عنابي فاخر (افتراضي)', primary: '#7A1F38', darkPrimary: '#D98A9E' },
  rose: { name: 'وردي دافئ', primary: '#E6687E', darkPrimary: '#FFB2BB' },
  emerald: { name: 'زمردي أنيق', primary: '#10B981', darkPrimary: '#6EE7B7' },
  ocean: { name: 'أزرق محيطي', primary: '#3B82F6', darkPrimary: '#93C5FD' },
  amber: { name: 'عنبري دافئ', primary: '#F59E0B', darkPrimary: '#FCD34D' },
  indigo: { name: 'بنفسجي ليلي', primary: '#6366F1', darkPrimary: '#A5B4FC' },
  cyber: { name: 'نيون عصري', primary: '#EC4899', darkPrimary: '#F472B6' },
  gray: { name: 'رمادي أنيق', primary: '#6B7280', darkPrimary: '#D1D5DB' }
};

const fontsConfig = {
  cairo: { name: 'كايرو (افتراضي)', fontFamily: '"Cairo", "Tajawal", sans-serif' },
  tajawal: { name: 'تجوال (خفيف وواضح)', fontFamily: '"Tajawal", "Cairo", sans-serif' },
  amiri: { name: 'أميري (كلاسيكي أنيق)', fontFamily: '"Amiri", serif' },
  ibm: { name: 'IBM Plex Sans Arabic (عصري رسمي)', fontFamily: '"IBM Plex Sans Arabic", sans-serif' }
};

const fontSizesConfig = {
  sm: { name: 'صغير', size: '14px' },
  md: { name: 'متوسط', size: '16px' },
  lg: { name: 'كبير', size: '18px' },
  xl: { name: 'كبير جداً', size: '20px' }
};

const bubbleStylesConfig = {
  gradient: { name: 'متدرج حديث' },
  glass: { name: 'زجاجي ناعم' },
  soft: { name: 'هادئ بشريط' },
  flat: { name: 'مسطح بسيط' }
};

const bubbleRadiusConfig = {
  sharp: { name: 'حادة' },
  soft: { name: 'ناعمة' },
  round: { name: 'دائرية' }
};

/* ---------- حسابات التباين ---------- */
function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [0, 2, 4].map(i => parseInt(clean.slice(i, i + 2), 16));
}

function rgbToHex(rgb) {
  return '#' + rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map(v => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA, hexB) {
  const a = relativeLuminance(hexA);
  const b = relativeLuminance(hexB);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function mixHex(hex, target, amount) {
  const from = hexToRgb(hex);
  const to = hexToRgb(target);
  return rgbToHex(from.map((v, i) => v + (to[i] - v) * amount));
}

function ensureContrast(hex, against, minRatio, towards) {
  let color = hex;
  for (let step = 0; step < 40 && contrastRatio(color, against) < minRatio; step += 1) {
    color = mixHex(color, towards, 0.06);
  }
  return color;
}

function applyTheme(themeKey) {
  const key = themesConfig[themeKey] ? themeKey : 'burgundy';
  const theme = themesConfig[key];
  const fill = ensureContrast(theme.primary, '#FFFFFF', 5, '#000000');
  const darkText = ensureContrast(theme.darkPrimary, '#1B1112', 6, '#FFFFFF');
  document.body.setAttribute('data-theme', key);
  const root = document.documentElement.style;
  root.setProperty('--app-accent', fill);
  root.setProperty('--app-accent-dark', darkText);
  try { localStorage.setItem('mufakkirati_theme', key); } catch (error) {}
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', fill);
  if (typeof renderThemeOptions === 'function' && document.getElementById('theme-options-container')) renderThemeOptions();
}

function applyFont(fontKey) {
  const key = fontsConfig[fontKey] ? fontKey : 'cairo';
  document.documentElement.style.setProperty('--app-font', fontsConfig[key].fontFamily);
  try { localStorage.setItem('mufakkirati_font', key); } catch (error) {}
  if (typeof renderFontOptions === 'function' && document.getElementById('font-options-container')) renderFontOptions();
}

function applyFontSize(sizeKey) {
  const key = fontSizesConfig[sizeKey] ? sizeKey : 'md';
  document.documentElement.style.fontSize = fontSizesConfig[key].size;
  try { localStorage.setItem('mufakkirati_fontsize', key); } catch (error) {}
  if (typeof renderFontSizeOptions === 'function' && document.getElementById('fontsize-options-container')) renderFontSizeOptions();
}

function applyBubbleStyle(styleKey) {
  const key = bubbleStylesConfig[styleKey] ? styleKey : 'gradient';
  document.body.setAttribute('data-bubble-style', key);
  try { localStorage.setItem('mufakkirati_bubble_style', key); } catch (error) {}
  if (typeof renderBubbleOptions === 'function' && document.getElementById('bubble-style-container')) renderBubbleOptions();
}

function applyBubbleRadius(radiusKey) {
  const key = bubbleRadiusConfig[radiusKey] ? radiusKey : 'soft';
  document.body.setAttribute('data-bubble-radius', key);
  try { localStorage.setItem('mufakkirati_bubble_radius', key); } catch (error) {}
  if (typeof renderBubbleOptions === 'function' && document.getElementById('bubble-style-container')) renderBubbleOptions();
}

function initThemeAndFont() {
  const get = (key, fallback) => { try { return localStorage.getItem(key) || fallback; } catch (error) { return fallback; } };
  applyTheme(get('mufakkirati_theme', 'burgundy'));
  applyFont(get('mufakkirati_font', 'cairo'));
  applyFontSize(get('mufakkirati_fontsize', 'md'));
  applyBubbleStyle(get('mufakkirati_bubble_style', 'gradient'));
  applyBubbleRadius(get('mufakkirati_bubble_radius', 'soft'));
}
