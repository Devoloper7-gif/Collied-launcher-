(function () {
'use strict';

/* ================= helpers ================= */
const D = document, root = D.documentElement;
const $ = (s) => D.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const pad = (n) => (n < 10 ? '0' + n : '' + n);
function el(tag, cls, txt) { const e = D.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }

const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }
};

const P = {
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.6" r=".7"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3"/>',
  eyeoff: '<path d="M3 3l18 18M10.6 6.2A9.8 9.8 0 0112 6c5 0 8.5 4 9.5 6a14 14 0 01-2.7 3.4M6.4 7.6A14 14 0 002.5 12c1 2 4.5 6 9.5 6 1.6 0 3-.4 4.2-1M9.9 9.9a3 3 0 004.2 4.2"/>',
  dockadd: '<rect x="3" y="14" width="18" height="6" rx="3"/><path d="M12 4v6M9 7h6"/>',
  dockrm: '<rect x="3" y="14" width="18" height="6" rx="3"/><path d="M9 7h6"/>'
};
function svg(n) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + P[n] + '</svg>'; }

/* ================= spring physics ================= */
// Builds a CSS linear() easing from a damped spring. Falls back to a bezier overshoot.
const HAS_LINEAR = !!(window.CSS && CSS.supports && CSS.supports('animation-timing-function', 'linear(0,1)'));
function makeSpring(k, c, m) {
  const dt = 1 / 120; let x = 0, v = 0, t = 0; const pts = [];
  for (let i = 0; i < 480; i++) {
    v += ((-k * (x - 1) - c * v) / m) * dt; x += v * dt; t += dt; pts.push(x);
    if (Math.abs(x - 1) < 0.0015 && Math.abs(v) < 0.01) break;
  }
  const n = Math.min(44, pts.length), out = [0];
  for (let i = 1; i <= n; i++) out.push(pts[Math.min(pts.length - 1, Math.max(0, Math.round(i * pts.length / n) - 1))]);
  out[out.length - 1] = 1;
  return { e: HAS_LINEAR ? 'linear(' + out.map((q) => +q.toFixed(4)).join(',') + ')' : 'cubic-bezier(.34,1.4,.64,1)', ms: HAS_LINEAR ? Math.round(t * 1000) : 480 };
}
const SPR = {
  pop: makeSpring(330, 24, 1),   // sheets, pages (slight overshoot)
  wake: makeSpring(250, 21, 1),  // wake / unlock depth
  out: { e: 'cubic-bezier(.4,0,1,1)', ms: 170 }
};

function slide(elm, from, to, sp, done) {
  if (elm._a) elm._a.cancel();
  const a = elm.animate([{ transform: from }, { transform: to }], { duration: sp.ms, easing: sp.e, fill: 'both' });
  elm._a = a;
  a.onfinish = () => { elm.style.transform = to; a.cancel(); elm._a = null; if (done) done(); };
}

/* ================= state ================= */
const home = $('#home'), drawer = $('#drawer'), list = $('#list'), idx = $('#idx'), bubble = $('#bubble');
const dock = $('#dock'), qEl = $('#q'), qc = $('#qc'), menu = $('#menu'), scrim = $('#scrim'), toastEl = $('#toast');
const timeEl = $('#time'), dateEl = $('#date');

let apps = ls.get('cl.apps', []);
let byPkg = new Map();
let hidden = new Set(ls.get('cl.hidden', []));
let dockList = ls.get('cl.dock', null);
const icons = new Map(Object.entries(ls.get('cl.di', {})));
const iconFail = new Set();
let loaded = false;
const S = Object.assign({ bg: 'black', c24: window.__c24 !== false, wake: true }, ls.get('cl.set', {}));

const hasNative = !!(window.Capacitor && typeof window.Capacitor.nativePromise === 'function');
const native = {
  call(m, o) {
    if (!hasNative) return Promise.reject(new Error('Native bridge not found'));
    return window.Capacitor.nativePromise('Launcher', m, o || {});
  },
  on(ev, cb) { if (hasNative && window.Capacitor.addListener) window.Capacitor.addListener('Launcher', ev, cb); }
};

function indexApps() { byPkg = new Map(apps.map((a) => [a.p, a])); }
indexApps();

/* ================= clock ================= */
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
let lastTime = '', lastDate = '', tickT = 0;
function tick() {
  const d = new Date(); let h = d.getHours(); const m = d.getMinutes(); let ap = '';
  if (!S.c24) { ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12; }
  const t = (S.c24 ? pad(h) : '' + h) + ':' + pad(m) + ap;
  if (t !== lastTime) {
    lastTime = t; timeEl.textContent = (S.c24 ? pad(h) : '' + h) + ':' + pad(m);
    if (ap) timeEl.appendChild(el('small', null, ap));
  }
  const ds = DAYS[d.getDay()] + ', ' + d.getDate() + ' ' + MONTHS[d.getMonth()];
  if (ds !== lastDate) { lastDate = ds; dateEl.textContent = ds; }
  clearTimeout(tickT);
  tickT = setTimeout(tick, 60000 - (Date.now() % 60000) + 40);
}

/* ================= icons ================= */
function putIcon(box, url) {
  let im = box.firstChild;
  if (!im) { im = new Image(); im.decoding = 'async'; im.draggable = false; im.alt = ''; box.appendChild(im); }
  im.src = url;
}
function iconBox(pkg) {
  const b = el('span', 'ic'); b.dataset.p = pkg;
  const u = icons.get(pkg); if (u) putIcon(b, u);
  return b;
}
function applyIcon(pkg) {
  const u = icons.get(pkg); if (!u) return;
  const sel = '.ic[data-p="' + (window.CSS && CSS.escape ? CSS.escape(pkg) : pkg) + '"]';
  D.querySelectorAll(sel).forEach((b) => putIcon(b, u));
}
let iconBusy = false;
async function loadIcons() {
  if (iconBusy || !hasNative) return;
  iconBusy = true;
  try {
    for (;;) {
      const want = [...new Set([...(dockList || []), ...apps.map((a) => a.p)])].filter((p) => !icons.has(p) && !iconFail.has(p));
      if (!want.length) break;
      const chunk = want.slice(0, 16);
      let r = null;
      try { r = await native.call('getIcons', { pkgs: chunk }); } catch (e) { chunk.forEach((p) => iconFail.add(p)); continue; }
      const got = (r && r.icons) || {};
      chunk.forEach((p) => { if (got[p]) { icons.set(p, got[p]); applyIcon(p); } else iconFail.add(p); });
      saveDockIcons();
    }
  } finally { iconBusy = false; }
}
function saveDockIcons() {
  const o = {};
  (dockList || []).forEach((p) => { if (icons.has(p)) o[p] = icons.get(p); });
  ls.set('cl.di', o);
}

/* ================= sorting / rendering ================= */
const A_Z = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ#';
function norm(s) { return s.normalize('NFD').replace(/[̀-ͯ]/g, ''); }
function letterOf(label) { const c = norm(label.trim()).charAt(0).toUpperCase(); return c >= 'A' && c <= 'Z' ? c : '#'; }
function sortApps(arr) {
  return arr.sort((a, b) => {
    const la = letterOf(a.l), lb = letterOf(b.l);
    if ((la === '#') !== (lb === '#')) return la === '#' ? 1 : -1;
    return norm(a.l).localeCompare(norm(b.l), 'en', { sensitivity: 'base', numeric: true }) || a.p.localeCompare(b.p);
  });
}
function visibleApps() { return apps.filter((a) => !hidden.has(a.p)); }

function search(q) {
  const out = [];
  for (const a of visibleApps()) {
    const l = norm(a.l).toLowerCase(); let r = -1;
    if (l.startsWith(q)) r = 0;
    else if (l.split(/[\s._\-]+/).some((w) => w.startsWith(q))) r = 1;
    else if (l.includes(q)) r = 2;
    if (r >= 0) out.push([r, a]);
  }
  out.sort((x, y) => x[0] - y[0] || (norm(x[1].l).localeCompare(norm(y[1].l))));
  return out.map((x) => x[1]);
}

let sections = {};
function item(a, hit) {
  const b = el('button', 'it pr' + (hit ? ' hit' : '')); b.dataset.p = a.p; b.type = 'button';
  b.appendChild(iconBox(a.p));
  b.appendChild(el('span', 'nm', a.l));
  if (hit) b.appendChild(el('span', 'en', 'Enter'));
  return b;
}
function renderList() {
  const q = norm(qEl.value.trim()).toLowerCase();
  const frag = D.createDocumentFragment();
  sections = {};
  if (!q) {
    let last = '';
    for (const a of visibleApps()) {
      const l = letterOf(a.l);
      if (l !== last) { const s = el('div', 'sec', l); s.dataset.l = l; sections[l] = s; frag.appendChild(s); last = l; }
      frag.appendChild(item(a, false));
    }
    if (!frag.firstChild) frag.appendChild(el('div', 'empty', loaded ? 'No apps' : 'Loading apps'));
    idx.classList.remove('off');
  } else {
    const res = search(q);
    if (!res.length) frag.appendChild(el('div', 'empty', 'No apps found'));
    else {
      frag.appendChild(el('div', 'sec', res.length + (res.length === 1 ? ' RESULT' : ' RESULTS')));
      res.forEach((a, i) => frag.appendChild(item(a, i === 0)));
    }
    idx.classList.add('off');
  }
  list.replaceChildren(frag);
  if (!q) idx.querySelectorAll('span').forEach((s) => s.classList.toggle('on', !!sections[s.textContent]));
}
(function buildIdx() { A_Z.split('').forEach((c) => idx.appendChild(el('span', null, c))); })();

function renderDock() {
  dock.replaceChildren();
  (dockList || []).forEach((p) => {
    const a = byPkg.get(p); if (!a && loaded) return;
    const b = el('button', 'app pr'); b.dataset.p = p; b.type = 'button'; b.setAttribute('aria-label', a ? a.l : p);
    b.appendChild(iconBox(p));
    dock.appendChild(b);
  });
}

/* ================= apps / dock data ================= */
let lastRefresh = 0;
async function refreshApps(force) {
  if (!hasNative) { loaded = true; renderList(); return; }
  const now = Date.now();
  if (!force && now - lastRefresh < 1500) return;
  lastRefresh = now;
  let r;
  try { r = await native.call('getApps'); } catch (e) { toast('Could not read apps'); return; }
  const raw = (r && r.apps) || [];
  if (!raw.length && apps.length) return;
  const next = sortApps(raw.map((x) => ({ p: x.p, l: x.l || x.p, s: !!x.s })));
  const changed = JSON.stringify(next) !== JSON.stringify(apps);
  const first = !loaded;
  apps = next; indexApps(); loaded = true;
  let dockChanged = false;
  if (dockList === null) await initDock();
  else {
    const kept = dockList.filter((p) => byPkg.has(p));
    if (kept.length !== dockList.length) { dockList = kept; dockChanged = true; }
  }
  const hk = [...hidden].filter((p) => byPkg.has(p));
  if (hk.length !== hidden.size) { hidden = new Set(hk); ls.set('cl.hidden', hk); }
  if (dockChanged) ls.set('cl.dock', dockList);
  if (changed || first || dockChanged) {
    ls.set('cl.apps', apps);
    renderDock();
    const st = list.scrollTop; renderList(); list.scrollTop = st;
    if (pageOpen('pg-hid')) renderHidden();
    updateCounts();
  }
  loadIcons();
}
async function initDock() {
  let d = {};
  try { d = await native.call('getDefaults'); } catch (e) { d = {}; }
  const colliedApp = apps.find((a) => a.l.toLowerCase() === 'collied');
  const cand = [d.dialer, d.sms, d.browser, d.camera, colliedApp ? colliedApp.p : d.settings];
  const out = [];
  cand.forEach((p) => { if (p && byPkg.has(p) && !out.includes(p)) out.push(p); });
  dockList = out;
  ls.set('cl.dock', dockList);
}
function saveDock() { ls.set('cl.dock', dockList); renderDock(); loadIcons(); saveDockIcons(); }

/* ================= toast ================= */
let toastT = 0;
function toast(msg, undoLabel, undo) {
  toastEl.replaceChildren(el('span', null, msg));
  if (undo) { const b = el('button', null, undoLabel || 'Undo'); b.onclick = () => { undo(); hideToast(); }; toastEl.appendChild(b); }
  toastEl.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(hideToast, undo ? 4500 : 2200);
}
function hideToast() { toastEl.classList.remove('on'); }

/* ================= native actions ================= */
let closeSoon = 0;
async function launch(pkg) {
  try {
    await native.call('launchApp', { pkg });
    clearTimeout(closeSoon);
    closeSoon = setTimeout(() => { if (drawerOpen) { setP(0); finishP(0); } }, 380);
  } catch (e) { toast('Could not open app'); refreshApps(true); }
}
function haptic(kind) { if (hasNative) native.call('haptic', { kind }).catch(() => {}); }

/* ================= drawer (spring-driven progress) ================= */
let P0 = 0, raf = 0, drawerOpen = false;
function setP(p) {
  P0 = p;
  const q = clamp(p, 0, 1);
  drawer.style.transform = 'translate3d(0,' + ((1 - p) * 100) + '%,0)';
  drawer.style.visibility = p > 0.002 ? 'visible' : 'hidden';
  home.style.opacity = String(1 - q * 0.94);
  home.style.transform = 'scale(' + (1 - q * 0.06) + ')';
}
function finishP(t) {
  drawerOpen = t === 1;
  drawer.setAttribute('aria-hidden', drawerOpen ? 'false' : 'true');
  if (!drawerOpen) {
    qEl.blur();
    if (qEl.value) { qEl.value = ''; qc.hidden = true; renderList(); }
    list.scrollTop = 0;
  }
}
function springTo(target, v0) {
  cancelAnimationFrame(raf);
  drawerOpen = target === 1;
  let x = P0, v = v0 || 0, last = performance.now();
  const k = 240, c = 27;
  const step = (now) => {
    const dt = Math.min(0.032, (now - last) / 1000); last = now;
    const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
    for (let i = 0; i < n; i++) { v += (-k * (x - target) - c * v) * h; x += v * h; }
    setP(x);
    if (Math.abs(x - target) < 0.0009 && Math.abs(v) < 0.02) { setP(target); finishP(target); return; }
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
}
function openDrawer() { springTo(1, 0); }
function closeDrawer() { springTo(0, 0); }

/* ================= sheets / pages ================= */
let menuPkg = null, menuOpen = false;
const pageStack = [];
function overlayOpen() { return menuOpen || pageStack.length > 0; }
function pageOpen(id) { return pageStack.includes(id); }

function showMenu() {
  menuOpen = true; scrim.classList.add('on'); menu.style.visibility = 'visible';
  slide(menu, 'translateY(115%)', 'translateY(0)', SPR.pop);
}
function hideMenu() {
  if (!menuOpen) return;
  menuOpen = false; scrim.classList.remove('on');
  slide(menu, 'translateY(0)', 'translateY(115%)', SPR.out, () => { menu.style.visibility = 'hidden'; });
}
function row(icon, label, cls, fn, sub) {
  const b = el('button', 'row ' + (cls || '')); b.type = 'button';
  b.innerHTML = svg(icon); b.appendChild(el('span', null, label));
  if (sub) b.appendChild(el('small', null, sub));
  if (fn) b.onclick = fn; else b.disabled = true;
  return b;
}
function openMenu(pkg, fromDock) {
  const a = byPkg.get(pkg); if (!a) return;
  menuPkg = pkg; menu.replaceChildren();
  const hd = el('div', 'hd'); hd.appendChild(iconBox(pkg));
  const t = el('div'); t.appendChild(el('b', null, a.l)); t.appendChild(el('i', null, a.s ? 'System app' : 'Installed app')); hd.appendChild(t);
  menu.appendChild(hd);
  menu.appendChild(row('info', 'App info', '', () => { hideMenu(); native.call('openAppInfo', { pkg }).catch(() => toast('Could not open app info')); }));
  if (a.s) menu.appendChild(row('trash', 'Uninstall', 'bad', null, 'System app'));
  else menu.appendChild(row('trash', 'Uninstall', 'bad', () => { hideMenu(); native.call('uninstall', { pkg }).catch(() => toast('Could not start uninstall')); }));
  if (!fromDock) menu.appendChild(row('eyeoff', 'Hide', '', () => { hideMenu(); hideApp(pkg); }));
  if (dockList && dockList.includes(pkg)) menu.appendChild(row('dockrm', 'Remove from dock', '', () => { hideMenu(); dockList = dockList.filter((p) => p !== pkg); saveDock(); }));
  else menu.appendChild(row('dockadd', 'Add to dock', '', () => addToDock(pkg)));
  showMenu();
}
function addToDock(pkg) {
  dockList = dockList || [];
  if (dockList.length < 5) { hideMenu(); dockList.push(pkg); saveDock(); return; }
  menu.replaceChildren();
  const hd = el('div', 'hd'); const t = el('div'); t.appendChild(el('b', null, 'Replace which app?')); t.appendChild(el('i', null, 'Dock is full (5 apps)')); hd.appendChild(t);
  menu.appendChild(hd);
  const pk = el('div', 'pick');
  dockList.forEach((p, i) => {
    const b = el('button'); b.type = 'button'; b.appendChild(iconBox(p));
    const a = byPkg.get(p); b.appendChild(el('span', 't', a ? a.l : p));
    b.onclick = () => { dockList[i] = pkg; hideMenu(); saveDock(); };
    pk.appendChild(b);
  });
  menu.appendChild(pk);
}
scrim.addEventListener('click', hideMenu);

function hideApp(pkg) {
  hidden.add(pkg); ls.set('cl.hidden', [...hidden]); renderList(); updateCounts();
  const a = byPkg.get(pkg);
  toast((a ? a.l : 'App') + ' hidden', 'Undo', () => { hidden.delete(pkg); ls.set('cl.hidden', [...hidden]); renderList(); updateCounts(); });
}

function openPage(id) {
  if (pageOpen(id)) return;
  const pg = $('#' + id); pageStack.push(id);
  pg.style.visibility = 'visible'; pg.setAttribute('aria-hidden', 'false');
  slide(pg, 'translateX(105%)', 'translateX(0)', SPR.pop);
}
function closePage() {
  const id = pageStack.pop(); if (!id) return false;
  const pg = $('#' + id); pg.setAttribute('aria-hidden', 'true');
  slide(pg, 'translateX(0)', 'translateX(105%)', SPR.out, () => { pg.style.visibility = 'hidden'; });
  return true;
}
D.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', closePage));

/* ================= settings ================= */
function saveSettings() { ls.set('cl.set', S); }
function applySettings(push) {
  root.classList.toggle('sys', S.bg === 'system');
  if (push && hasNative) native.call('setWallpaper', { mode: S.bg }).catch(() => {});
  D.querySelectorAll('#pg-set .seg').forEach((sg) => {
    const k = sg.dataset.k, cur = k === 'c24' ? (S.c24 ? '24' : '12') : S[k];
    sg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === cur));
  });
  $('#sw-wake').classList.toggle('on', !!S.wake);
  $('#sw-wake').setAttribute('aria-checked', S.wake ? 'true' : 'false');
}
D.querySelectorAll('#pg-set .seg').forEach((sg) => sg.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const k = sg.dataset.k;
  if (k === 'c24') { S.c24 = b.dataset.v === '24'; lastTime = ''; tick(); } else S[k] = b.dataset.v;
  saveSettings(); applySettings(true);
}));
$('#sw-wake').addEventListener('click', () => { S.wake = !S.wake; saveSettings(); applySettings(false); if (S.wake) { lastWake = 0; wake(true); } });
$('#go-hidden').addEventListener('click', () => { renderHidden(); openPage('pg-hid'); });
$('#gear').addEventListener('click', () => openPage('pg-set'));
function updateCounts() { $('#hid-cnt').textContent = String(hidden.size); }
function renderHidden() {
  const box = $('#hid-list'); box.replaceChildren();
  const hs = apps.filter((a) => hidden.has(a.p));
  if (!hs.length) { box.appendChild(el('div', 'empty', 'No hidden apps')); return; }
  hs.forEach((a) => {
    const r = el('div', 'hrw'); r.appendChild(iconBox(a.p)); r.appendChild(el('span', 'nm', a.l));
    const b = el('button', null, 'Unhide'); b.type = 'button';
    b.onclick = () => { hidden.delete(a.p); ls.set('cl.hidden', [...hidden]); renderHidden(); renderList(); updateCounts(); };
    r.appendChild(b); box.appendChild(r);
  });
}

/* ================= wake / unlock depth animation ================= */
let lastWake = 0;
function wake(force) {
  if (!S.wake) return;
  const now = performance.now();
  if (!force && now - lastWake < 800) return;
  if (drawerOpen || overlayOpen()) return;
  lastWake = now;
  const sp = SPR.wake, o = (delay) => ({ duration: sp.ms, easing: sp.e, fill: 'backwards', delay });
  // depth: clock comes from "close" (bigger), dock from "far" (smaller); only transform + opacity
  $('#clock').animate([{ transform: 'translateY(-20px) scale(1.1)', opacity: 0 }, { transform: 'none', opacity: 1 }], o(0));
  $('#dockwrap').animate([{ transform: 'translateY(46px) scale(.88)', opacity: 0 }, { transform: 'none', opacity: 1 }], o(45));
  $('#hint').animate([{ opacity: 0 }, { opacity: .28 }], o(120));
}

/* ================= touch: drawer drag, long-press, scrub ================= */
let T = null, lp = null, lpFired = false, suppressUntil = 0;
function startLP(target) {
  cancelLP(); lpFired = false;
  const it = target.closest && target.closest('.it,.app');
  const inHome = target.closest && target.closest('#home') && !it && !drawerOpen;
  if (!it && !inHome) return;
  lp = setTimeout(() => {
    lp = null; lpFired = true; haptic('long');
    if (it) openMenu(it.dataset.p, it.classList.contains('app')); else openPage('pg-set');
  }, it ? 430 : 560);
}
function cancelLP() { if (lp) { clearTimeout(lp); lp = null; } }

D.addEventListener('touchstart', (e) => {
  if (e.touches.length !== 1 || overlayOpen()) { T = null; return; }
  const t = e.touches[0];
  T = { x: t.clientX, y: t.clientY, mode: null, target: e.target, s: [[t.clientY, performance.now()]], p0: 0, y0: 0 };
  startLP(e.target);
}, { passive: true });

D.addEventListener('touchmove', (e) => {
  if (!T || lpFired) return;
  const t = e.touches[0], dx = t.clientX - T.x, dy = t.clientY - T.y;
  if (!T.mode) {
    if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
    cancelLP();
    if (Math.abs(dy) <= Math.abs(dx) * 1.1) { T.mode = 'x'; return; }
    if (!drawerOpen) T.mode = dy < 0 ? 'drag' : 'x';
    else {
      const inList = T.target.closest && T.target.closest('#list');
      if (T.target.closest && T.target.closest('#idx')) T.mode = 'x';
      else if (inList && list.scrollTop > 0) T.mode = 'scroll';
      else T.mode = dy > 0 ? 'drag' : (inList ? 'scroll' : 'x');
    }
    if (T.mode === 'drag') { cancelAnimationFrame(raf); T.p0 = P0; T.y0 = t.clientY; }
  }
  if (T.mode === 'drag') {
    e.preventDefault();
    setP(clamp(T.p0 - (t.clientY - T.y0) / (innerHeight * 0.75), 0, 1.03));
    const now = performance.now(); T.s.push([t.clientY, now]);
    while (T.s.length > 2 && now - T.s[0][1] > 90) T.s.shift();
  }
}, { passive: false });

function endTouch() {
  cancelLP();
  if (lpFired) { suppressUntil = performance.now() + 400; lpFired = false; T = null; return; }
  if (T && T.mode === 'drag') {
    const a = T.s[0], b = T.s[T.s.length - 1];
    const vy = b[1] > a[1] ? (b[0] - a[0]) / ((b[1] - a[1]) / 1000) : 0;   // px/s, negative = up
    const vp = -vy / (innerHeight * 0.75);                                  // progress/s
    suppressUntil = performance.now() + 300;
    // a real flick decides by direction; a slow drag decides by position
    springTo(vp > 0.6 ? 1 : vp < -0.6 ? 0 : (P0 > 0.5 ? 1 : 0), vp);
  }
  T = null;
}
D.addEventListener('touchend', endTouch, { passive: true });
D.addEventListener('touchcancel', endTouch, { passive: true });
D.addEventListener('contextmenu', (e) => e.preventDefault());
D.addEventListener('click', (e) => { if (performance.now() < suppressUntil) { e.preventDefault(); e.stopPropagation(); } }, true);

dock.addEventListener('click', (e) => { const a = e.target.closest('.app'); if (a) launch(a.dataset.p); });
list.addEventListener('click', (e) => { const a = e.target.closest('.it'); if (a) launch(a.dataset.p); });

/* A-Z scrubber */
let lastScrub = '', bubT = 0;
function scrub(y) {
  const r = idx.getBoundingClientRect();
  let i = clamp(Math.floor(((y - r.top) / r.height) * A_Z.length), 0, A_Z.length - 1);
  let L = A_Z[i], j = i;
  while (j < A_Z.length && !sections[A_Z[j]]) j++;
  if (j >= A_Z.length) { j = i; while (j >= 0 && !sections[A_Z[j]]) j--; }
  if (j < 0 || !sections[A_Z[j]]) return;
  L = A_Z[j];
  list.scrollTop = sections[L].offsetTop;
  if (L !== lastScrub) { lastScrub = L; haptic('tick'); }
  bubble.textContent = L; bubble.classList.add('on');
  clearTimeout(bubT);
}
idx.addEventListener('touchstart', (e) => { e.preventDefault(); scrub(e.touches[0].clientY); }, { passive: false });
idx.addEventListener('touchmove', (e) => { e.preventDefault(); scrub(e.touches[0].clientY); }, { passive: false });
const endScrub = () => { clearTimeout(bubT); bubT = setTimeout(() => { bubble.classList.remove('on'); lastScrub = ''; }, 260); };
idx.addEventListener('touchend', endScrub); idx.addEventListener('touchcancel', endScrub);

/* search */
qEl.addEventListener('input', () => { qc.hidden = !qEl.value; renderList(); list.scrollTop = 0; });
qEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); const f = list.querySelector('.it'); if (f) { qEl.blur(); launch(f.dataset.p); } }
});
$('#sf').addEventListener('submit', (e) => { e.preventDefault(); });
qc.addEventListener('click', () => { qEl.value = ''; qc.hidden = true; renderList(); qEl.focus(); });

/* ================= lifecycle hooks (called from native) ================= */
function closeAll() {
  hideMenu(); while (pageStack.length) closePage();
  if (drawerOpen || P0 > 0) closeDrawer();
  list.scrollTop = 0;
}
window.__back = function () {
  if (menuOpen) { hideMenu(); return true; }
  if (pageStack.length) { closePage(); return true; }
  if (drawerOpen) {
    if (qEl.value) { qEl.value = ''; qc.hidden = true; renderList(); qEl.blur(); return true; }
    closeDrawer(); return true;
  }
  return false;
};
window.__home = function () { closeAll(); tick(); refreshApps(false); };
window.__resume = function () { tick(); refreshApps(false); wake(false); };
window.__wake = function () { tick(); wake(false); };
D.addEventListener('visibilitychange', () => { if (D.visibilityState === 'visible') window.__resume(); });

/* package install / remove */
let pkgT = 0;
native.on('packagesChanged', (ev) => {
  if (ev && ev.pkg && ev.action && /REPLACED|CHANGED/.test(ev.action)) { icons.delete(ev.pkg); iconFail.delete(ev.pkg); }
  clearTimeout(pkgT); pkgT = setTimeout(() => refreshApps(true), 450);
});

/* ================= boot ================= */
applySettings(true);
tick(); updateCounts();
renderDock();
renderList();
refreshApps(true);
requestAnimationFrame(() => wake(true));
})();
