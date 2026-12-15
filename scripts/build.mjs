import { cp, mkdir, rm, copyFile, access } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const sourceFiles = [
  'index.html',
  'manifest.json',
  'sw.js',
  'SYNC_SETUP.md'
];

// ملفات تُنسخ من node_modules إلى dist (الخطوط محلية بالكامل لتعمل بدون إنترنت)
const vendorFiles = [
  ['node_modules/material-symbols/material-symbols-outlined.woff2', 'dist/fonts/material-symbols-outlined.woff2'],
  ['node_modules/@fontsource-variable/cairo/files/cairo-arabic-wght-normal.woff2', 'dist/fonts/cairo-arabic-wght.woff2'],
  ['node_modules/@fontsource-variable/cairo/files/cairo-latin-wght-normal.woff2', 'dist/fonts/cairo-latin-wght.woff2'],
  ...[400, 500, 700].flatMap(weight => ['arabic', 'latin'].map(subset => [
    `node_modules/@fontsource/tajawal/files/tajawal-${subset}-${weight}-normal.woff2`,
    `dist/fonts/tajawal-${subset}-${weight}.woff2`
  ])),
  ...[400, 700].flatMap(weight => ['arabic', 'latin'].map(subset => [
    `node_modules/@fontsource/amiri/files/amiri-${subset}-${weight}-normal.woff2`,
    `dist/fonts/amiri-${subset}-${weight}.woff2`
  ])),
  ...[400, 500, 700].flatMap(weight => ['arabic', 'latin'].map(subset => [
    `node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-${subset}-${weight}-normal.woff2`,
    `dist/fonts/ibm-plex-${subset}-${weight}.woff2`
  ]))
];

await rm('dist', { recursive: true, force: true });
await mkdir('dist/css', { recursive: true });
await mkdir('dist/fonts', { recursive: true });
await mkdir('dist/js/vendor', { recursive: true });

for (const file of sourceFiles) {
  await copyFile(file, `dist/${file}`);
}

const tailwindBin = process.platform === 'win32'
  ? 'node_modules/.bin/tailwindcss.cmd'
  : 'node_modules/.bin/tailwindcss';
await execFileAsync(tailwindBin, [
  '-i',
  'css/tailwind-input.css',
  '-o',
  'dist/css/style.css',
  '--minify'
]);
await cp('js', 'dist/js', { recursive: true });
await cp('images', 'dist/images', { recursive: true });

for (const [from, to] of vendorFiles) {
  try {
    await access(from);
  } catch {
    throw new Error(`ملف مطلوب غير موجود: ${from} — شغّل npm ci أولاً`);
  }
  await copyFile(from, to);
}

console.log('Built static assets in dist/');
