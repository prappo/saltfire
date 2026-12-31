/**
 * The game as an app: keeping a copy on the device so it starts without the
 * internet, and telling people how to put it on their Home Screen.
 */
const UA = navigator.userAgent, apple = /iPhone|iPad|iPod/i.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1), android = /Android/i.test(UA), mac = /Macintosh/.test(UA) && !apple, safari = /Safari\//.test(UA) && !/Chrom(e|ium)|CriOS|FxiOS|EdgiOS|Edg\//.test(UA), mode = (m) => matchMedia(`(display-mode: ${m})`).matches;
let framed = true; try { framed = self !== top; } catch { /* a frame from somewhere else */ }

export const App = {
  apple, android, mac, safari, framed, tablet: apple || android, ready: false, failed: '',
  /** Running from its own icon rather than in a browser tab. */
  get installed() { return navigator.standalone === true || mode('standalone') || mode('fullscreen') || mode('minimal-ui'); },
  /** A copy can only be kept by a page that has an address of its own. */
  can: 'serviceWorker' in navigator && isSecureContext && !framed && location.protocol.startsWith('http'),
  /** Chrome and Edge hand over an install button; the others have it in their own menus. */
  offer: null, onChange: null,

  /** Once the letters are loaded and the game is on screen: store it. */
  start() {
    if (apple && !this.installed) splash(); if (!this.can || import.meta.env.DEV) return;
    const sw = navigator.serviceWorker; if (sw.controller) { this.ready = true; this.onChange?.(); } // this very page came from the stored copy, so asking for a newer one may fail
    sw.register('./sw.js').then(() => sw.ready).then(() => { this.ready = true; this.onChange?.(); navigator.storage?.persist?.().catch(() => {}); }).catch((e) => { if (!this.ready) this.failed = String(e?.message || e); this.onChange?.(); });
  },
  async install() { const o = this.offer; if (!o) return false; this.offer = null; o.prompt(); const r = await o.userChoice.catch(() => null); this.onChange?.(); return r?.outcome === 'accepted'; },
  /** One line about whether the game would start without the internet right now. */
  get state() { return framed || location.protocol === 'file:' ? '' : this.failed ? 'This browser refused to store the game. A private window never stores anything.' : this.ready ? 'Stored on this device. It starts without the internet.' : this.can ? 'Storing the game on this device. Keep the internet on for a moment.' : ''; },
  /** What to do on this device, step by step. */
  steps() {
    if (framed) return ['This page always needs the internet, because it lives inside another site.', 'Open the game at its own address instead. This screen then shows how to save it.'];
    if (location.protocol === 'file:') return ['This copy is a file on your computer, so it already works without the internet.', 'To play on a tablet, open the game at its web address there.'];
    if (this.installed) return ['You are playing the saved app.', 'Start it from its icon whenever you like, with or without the internet.'];
    if (apple) return ['Open this page in Safari.', /iPhone|iPod/.test(UA) ? 'Tap the Share button, the square with an arrow pointing up. On newer iPhones it is behind the three dots.' : 'Tap the Share button at the top right, the square with an arrow pointing up.', 'Tap View More or scroll down, then choose Add to Home Screen.', 'Leave Open as Web App switched on and tap Add.', 'Start Saltfire once from its new icon while you still have the internet, and wait for the title. After that it works anywhere.'];
    if (android) return ['Open the browser menu, the three dots.', 'Choose Install app or Add to Home screen.', 'Start it once from its new icon. After that it works anywhere.'];
    if (mac && safari) return ['Choose File in the menu bar, then Add to Dock.', 'Start Saltfire once from the Dock while you still have the internet. After that it works anywhere.'];
    return ['Click the install icon at the right end of the address bar, or open the browser menu and choose Install.', 'Saltfire then has its own window and its own icon, and it works without the internet.'];
  },
};

/** An iPad shows a white screen while a Home Screen app starts, unless it is given a picture of exactly the right size. It keeps one picture and stretches it when the tablet is turned, so this one is plain: the colour of the loading screen, where the logo then fades in. */
function splash() {
  const d = Math.min(3, devicePixelRatio || 1), a = Math.min(screen.width, screen.height), b = Math.max(screen.width, screen.height);
  for (const [w, h, o] of [[a, b, 'portrait'], [b, a, 'landscape']]) try {
    const c = document.createElement('canvas'), x = c.getContext('2d'), l = document.createElement('link'); c.width = w * d; c.height = h * d; x.fillStyle = '#071013'; x.fillRect(0, 0, c.width, c.height);
    l.rel = 'apple-touch-startup-image'; l.media = `(orientation: ${o})`; l.href = c.toDataURL('image/png'); document.head.append(l); c.width = c.height = 0;
  } catch { /* a plain start, then */ }
}

addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); App.offer = e; App.onChange?.(); }); addEventListener('appinstalled', () => { App.offer = null; App.onChange?.(); });
