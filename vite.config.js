import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** The licences of three.js and of the two typefaces ask to travel with every copy, and so do the links of the recordings: they go to the end of the page, as a comment. */
const notices = () => {
  const lic = (p) => readFileSync(`node_modules/${p}/LICENSE`, 'utf8').trim(), fonts = ['big-shoulders', 'barlow-semi-condensed'].map((f) => lic('@fontsource/' + f));
  const text = ['three.js', lic('three'), 'Typefaces', ...fonts.map((f) => f.split('\n')[0]), fonts[0].split('\n').slice(1).join('\n').trim(), readFileSync('CREDITS.md', 'utf8').trim()].join('\n\n').replace(/-{2,}/g, '-');
  writeFileSync('dist/index.html', readFileSync('dist/index.html', 'utf8').replace(/<\/body>\s*<\/html>\s*$/, () => `<!--\n${text}\n-->\n</body>\n</html>\n`));
};

/** The page is 5 MB, nearly all of it script. With the script after the loading screen, that screen shows at once and not only when everything has arrived. */
const scriptLast = () => ({
  name: 'script-last', apply: 'build', enforce: 'post',
  generateBundle(_, bundle) {
    const page = bundle['index.html'], [tag] = page.source.match(/<script type="module"[^>]*>[\s\S]*?<\/script>/); if (page.source.indexOf(tag) > page.source.indexOf('</head>')) return;
    page.source = page.source.replace(tag, () => '').replace(/<\/body>/, () => tag + '\n</body>');
  },
});

/** Writes dist/sw.js, which keeps the game on a device. Its name comes from the page, so devices notice whenever that has changed. */
const offline = () => ({
  name: 'offline', apply: 'build',
  closeBundle() {
    notices();
    const files = ['./', 'manifest.webmanifest', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/mask-512.png'], h = createHash('sha256').update(readFileSync('dist/index.html'));
    writeFileSync('dist/sw.js', readFileSync('src/app/sw.js', 'utf8').replace('__BUILD__', h.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(files)));
  },
});

// The build puts code, fonts and sounds into one page, so dist/index.html also runs when double-clicked.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile(), scriptLast(), offline()],
  build: { target: ['es2022', 'safari15.4'], /* older iPads */ assetsInlineLimit: 100000000, chunkSizeWarningLimit: 20000 },
  server: { port: 5173, open: false },
});
