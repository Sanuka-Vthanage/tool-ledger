import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const staticDir = join(root, 'app', 'static');
const fontsDir = join(staticDir, 'fonts');
const vendorDir = join(staticDir, 'vendor', 'tom-select');

mkdirSync(fontsDir, { recursive: true });
mkdirSync(vendorDir, { recursive: true });

const fonts = [
  ['@fontsource/archivo/files/archivo-latin-400-normal.woff2', 'archivo-latin-400-normal.woff2'],
  ['@fontsource/archivo/files/archivo-latin-500-normal.woff2', 'archivo-latin-500-normal.woff2'],
  ['@fontsource/archivo/files/archivo-latin-600-normal.woff2', 'archivo-latin-600-normal.woff2'],
  ['@fontsource/archivo/files/archivo-latin-700-normal.woff2', 'archivo-latin-700-normal.woff2'],
  ['@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2', 'ibm-plex-sans-latin-400-normal.woff2'],
  ['@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff2', 'ibm-plex-sans-latin-500-normal.woff2'],
  ['@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2', 'ibm-plex-sans-latin-600-normal.woff2'],
  ['@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-700-normal.woff2', 'ibm-plex-sans-latin-700-normal.woff2'],
];

for (const [source, target] of fonts) {
  copyFileSync(join(root, 'node_modules', source), join(fontsDir, target));
}

copyFileSync(
  join(root, 'node_modules', 'tom-select', 'dist', 'css', 'tom-select.bootstrap5.min.css'),
  join(vendorDir, 'tom-select.bootstrap5.min.css'),
);
copyFileSync(
  join(root, 'node_modules', 'tom-select', 'dist', 'js', 'tom-select.complete.min.js'),
  join(vendorDir, 'tom-select.complete.min.js'),
);
