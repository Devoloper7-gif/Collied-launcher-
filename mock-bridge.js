/* Fake Capacitor native bridge for Playwright. Injected BEFORE app.js runs. */
(function () {
  const NAMES = ['Acode', 'Calculator', 'Calendar', 'Camera', 'Chrome', 'Clock', 'Collied', 'Contacts', 'Drive', 'Files', 'Gallery', 'Gmail', 'GitHub',
    'Keep', 'Maps', 'Messages', 'Phone', 'Photos', 'Play Store', 'Settings', 'Spotify', 'Telegram', 'Termux', 'Tether', 'WhatsApp', 'YouTube',
    '1Password', 'Ärzte Radio', 'Zoom', 'Zedge'];
  const COLORS = ['#3b82f6', '#22c55e', '#ef4444', '#f59e0b', '#a855f7', '#14b8a6', '#ec4899', '#64748b'];
  const pkgOf = (n) => 'com.test.' + n.toLowerCase().replace(/[^a-z0-9]/g, '');
  window.__calls = [];
  window.__apps = NAMES.map((n) => ({ p: pkgOf(n), l: n, s: ['Settings', 'Phone', 'Camera', 'Messages', 'Clock', 'Calculator'].includes(n) }));
  window.__defaults = { dialer: pkgOf('Phone'), sms: pkgOf('Messages'), browser: pkgOf('Chrome'), camera: pkgOf('Camera'), settings: pkgOf('Settings') };
  window.__listeners = {};
  window.__failLaunch = false;
  const icon = (p) => {
    const c = COLORS[[...p].reduce((a, ch) => a + ch.charCodeAt(0), 0) % COLORS.length];
    return 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="' + c + '"/><circle cx="48" cy="48" r="18" fill="none" stroke="#fff" stroke-width="6"/></svg>');
  };
  window.Capacitor = {
    isNativePlatform: () => true,
    nativePromise(plugin, method, opts) {
      window.__calls.push({ plugin, method, opts: opts || {} });
      switch (method) {
        case 'getApps': return Promise.resolve({ apps: JSON.parse(JSON.stringify(window.__apps)) });
        case 'getDefaults': return Promise.resolve(window.__defaults);
        case 'getIcons': { const o = {}; (opts.pkgs || []).forEach((p) => { o[p] = icon(p); }); return Promise.resolve({ icons: o }); }
        case 'launchApp': return window.__failLaunch ? Promise.reject(new Error('x')) : Promise.resolve();
        default: return Promise.resolve();
      }
    },
    addListener(plugin, ev, cb) { (window.__listeners[ev] = window.__listeners[ev] || []).push(cb); return { remove() {} }; }
  };
  window.__emit = (ev, data) => (window.__listeners[ev] || []).forEach((cb) => cb(data));
})();
