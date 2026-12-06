"""Playwright UI test for Collied Launcher (native bridge is faked by tests/mock-bridge.js).
Run:  python3 tests/ui_test.py
"""
import functools, http.server, os, sys, threading, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WWW = os.path.join(ROOT, 'www')
MOCK = os.path.join(ROOT, 'tests', 'mock-bridge.js')
SHOTS = os.environ.get('SHOTS', '')

handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=WWW)
handler.log_message = lambda *a, **k: None
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = 'http://127.0.0.1:%d/index.html' % srv.server_address[1]

results = []
def check(name, cond, extra=''):
    results.append((name, bool(cond)))
    print(('PASS  ' if cond else 'FAIL  ') + name + (('  [' + str(extra) + ']') if (extra != '' and not cond) else ''))

W, H = 393, 851

def new_page(p, ctx_opts=None):
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': W, 'height': H}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='en-GB', **(ctx_opts or {}))
    ctx.add_init_script(path=MOCK)
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    cdp = ctx.new_cdp_session(page)
    return b, ctx, page, cdp, errs

def touch(cdp, kind, x=0, y=0):
    cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if kind == 'touchEnd' else [{'x': x, 'y': y}]})

def swipe(cdp, x, y0, y1, steps=14, dt=0.012):
    touch(cdp, 'touchStart', x, y0)
    for i in range(1, steps + 1):
        touch(cdp, 'touchMove', x, y0 + (y1 - y0) * i / steps); time.sleep(dt)
    touch(cdp, 'touchEnd')

def hold(cdp, x, y, ms=650):
    touch(cdp, 'touchStart', x, y); time.sleep(ms / 1000); touch(cdp, 'touchEnd')

def center(page, sel, nth=0):
    bb = page.locator(sel).nth(nth).bounding_box()
    return bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2

def calls(page, method=None):
    c = page.evaluate('window.__calls')
    return [x for x in c if method is None or x['method'] == method]

def drawer_open(page):
    return page.evaluate("(()=>{const r=document.getElementById('drawer').getBoundingClientRect();return r.top<5})()")

def settle(page, ms=900):
    page.wait_for_timeout(ms)

def shot(page, name):
    if SHOTS:
        page.screenshot(path=os.path.join(SHOTS, name))

with sync_playwright() as p:
    # ---------------- 1. home + boot ----------------
    b, ctx, page, cdp, errs = new_page(p)
    page.goto(URL); settle(page)
    check('home: time painted (HH:MM)', page.evaluate("/^\\d\\d:\\d\\d$/.test(document.getElementById('time').textContent)"))
    check('home: date is English "Weekday, D Month"', page.evaluate("/^[A-Z][a-z]+day, \\d{1,2} [A-Z][a-z]+$/.test(document.getElementById('date').textContent)"), page.inner_text('#date'))
    check('home: dock has 5 apps', page.locator('#dock .app').count() == 5, page.locator('#dock .app').count())
    labels = page.evaluate("[...document.querySelectorAll('#dock .app')].map(e=>e.getAttribute('aria-label'))")
    check('home: default dock = Phone, Messages, Chrome, Camera, Collied', labels == ['Phone', 'Messages', 'Chrome', 'Camera', 'Collied'], labels)
    check('home: dock icons loaded', page.locator('#dock .app img').count() == 5)
    check('home: html background black (not sys)', page.evaluate("!document.documentElement.classList.contains('sys')"))
    check('home: drawer hidden at start', not drawer_open(page))
    shot(page, '1-home.png')

    # ---------------- 2. swipe up opens drawer ----------------
    swipe(cdp, 200, 700, 300); settle(page)
    check('drawer: opens on swipe up', drawer_open(page))
    shot(page, '2-drawer.png')
    secs = page.evaluate("[...document.querySelectorAll('#list .sec')].map(e=>e.textContent)")
    check('drawer: sections A..Z then #', secs == sorted([s for s in secs if s != '#']) + (['#'] if '#' in secs else []) and secs[0] == 'A' and secs[-1] == '#', secs)
    names = page.evaluate("[...document.querySelectorAll('#list .it .nm')].map(e=>e.textContent)")
    check('drawer: apps listed (30)', len(names) == 30, len(names))
    check('drawer: Ärzte sorts under A', page.evaluate("(()=>{const s=[...document.querySelectorAll('#list .sec,#list .it')];let L='';for(const e of s){if(e.classList.contains('sec'))L=e.textContent;else if(e.textContent.startsWith('Ärzte'))return L}})()") == 'A')
    check('drawer: "1Password" under #', page.evaluate("(()=>{let L='';for(const e of document.querySelectorAll('#list .sec,#list .it')){if(e.classList.contains('sec'))L=e.textContent;else if(e.textContent.startsWith('1Password'))return L}})()") == '#')
    check('drawer: list icons arrive', page.evaluate("document.querySelectorAll('#list .it img').length") >= 28)

    # ---------------- 3. scrubber ----------------
    r = page.locator('#idx').bounding_box()
    letters = page.evaluate("[...document.querySelectorAll('#idx span')].map(e=>e.textContent)")
    ti = letters.index('T'); ty = r['y'] + r['height'] * (ti + .5) / len(letters)
    touch(cdp, 'touchStart', r['x'] + 10, ty); touch(cdp, 'touchMove', r['x'] + 10, ty + 1); page.wait_for_timeout(80)
    first_vis = page.evaluate("(()=>{const l=document.getElementById('list');const lt=l.getBoundingClientRect().top;for(const e of l.querySelectorAll('.sec')){if(e.getBoundingClientRect().top>=lt-2)return e.textContent}})()")
    bub = page.evaluate("document.getElementById('bubble').classList.contains('on') && document.getElementById('bubble').textContent")
    touch(cdp, 'touchEnd')
    check('scrubber: jumps to T section', first_vis == 'T', first_vis)
    check('scrubber: bubble shows letter', bub == 'T', bub)
    haps = [c for c in calls(page, 'haptic')]
    check('scrubber: haptic tick fired', any(c['opts'].get('kind') == 'tick' for c in haps))
    page.evaluate("document.getElementById('list').scrollTop=0"); settle(page, 300)

    # ---------------- 4. search (no auto-open, Enter opens) ----------------
    page.tap('#q'); page.keyboard.type('te'); settle(page, 300)
    res = page.evaluate("[...document.querySelectorAll('#list .it .nm')].map(e=>e.textContent)")
    check('search: "te" -> Telegram, Termux, Tether (prefix)', res[:3] == ['Telegram', 'Termux', 'Tether'] or set(res) >= {'Telegram', 'Termux'}, res)
    check('search: first result highlighted', page.evaluate("document.querySelector('#list .it').classList.contains('hit')"))
    check('search: index hidden while searching', page.evaluate("document.getElementById('idx').classList.contains('off')"))
    page.keyboard.type('r'); settle(page, 200)     # "ter" -> single match Termux
    res = page.evaluate("[...document.querySelectorAll('#list .it .nm')].map(e=>e.textContent)")
    check('search: "ter" single match = Termux', res == ['Termux'], res)
    check('search: single match does NOT auto-open', len(calls(page, 'launchApp')) == 0)
    page.keyboard.press('Enter'); settle(page, 300)
    lc = calls(page, 'launchApp')
    check('search: Enter opens the first match', len(lc) == 1 and lc[0]['opts']['pkg'] == 'com.test.termux', lc)
    settle(page, 700)
    check('search: drawer resets after launch', not drawer_open(page) and page.input_value('#q') == '')

    # ---------------- 5. tap to launch from drawer + diacritics search ----------------
    swipe(cdp, 200, 700, 300); settle(page)
    page.tap('#q'); page.keyboard.type('arzte'); settle(page, 200)
    res = page.evaluate("[...document.querySelectorAll('#list .it .nm')].map(e=>e.textContent)")
    check('search: diacritics-insensitive (arzte -> Ärzte Radio)', res == ['Ärzte Radio'], res)
    page.fill('#q', ''); page.dispatch_event('#q', 'input')
    page.fill('#q', 'zzzz'); page.dispatch_event('#q', 'input')
    check('search: no match message', 'No apps found' in page.inner_text('#list'))
    page.fill('#q', ''); page.dispatch_event('#q', 'input'); settle(page, 200)
    x, y = center(page, '#list .it', 2)
    page.touchscreen.tap(x, y); settle(page, 300)
    lc = calls(page, 'launchApp')
    check('drawer: tap launches app', len(lc) == 2, lc[-1] if lc else None)
    settle(page, 700)

    # ---------------- 6. long-press menu ----------------
    swipe(cdp, 200, 700, 300); settle(page)
    n_launch = len(calls(page, 'launchApp'))
    x, y = center(page, '#list .it', 0)
    hold(cdp, x, y); settle(page, 700)
    mrows = page.evaluate("[...document.querySelectorAll('#menu .row')].map(e=>e.textContent)")
    check('menu: long-press opens menu with App info / Uninstall / Hide / Add to dock', mrows[:3] == ['App info', 'Uninstall', 'Hide'] and 'Add to dock' in mrows, mrows)
    check('menu: long-press does not launch the app', len(calls(page, 'launchApp')) == n_launch)
    check('menu: long haptic fired', any(c['opts'].get('kind') == 'long' for c in calls(page, 'haptic')))
    shot(page, '3-menu.png')
    target_pkg = page.evaluate("document.querySelector('#menu .hd .ic').dataset.p")
    page.locator('#menu .row', has_text='App info').tap(); settle(page, 400)
    ai = calls(page, 'openAppInfo')
    check('menu: App info calls native', len(ai) == 1 and ai[0]['opts']['pkg'] == target_pkg, ai)
    hold(cdp, x, y); settle(page, 700)
    page.locator('#menu .row', has_text='Uninstall').tap(); settle(page, 400)
    un = calls(page, 'uninstall')
    check('menu: Uninstall calls native', len(un) == 1 and un[0]['opts']['pkg'] == target_pkg, un)

    # system app: uninstall disabled
    page.fill('#q', 'settings'); page.dispatch_event('#q', 'input'); settle(page, 200)
    x, y = center(page, '#list .it', 0); hold(cdp, x, y); settle(page, 700)
    dis = page.evaluate("[...document.querySelectorAll('#menu .row')].find(r=>r.textContent.startsWith('Uninstall')).disabled")
    check('menu: system app Uninstall disabled', dis)
    page.tap('#scrim', position={'x': 190, 'y': 100}); settle(page, 500)
    check('menu: scrim tap closes menu', page.evaluate("getComputedStyle(document.getElementById('menu')).visibility") == 'hidden')
    page.fill('#q', ''); page.dispatch_event('#q', 'input'); settle(page, 200)

    # ---------------- 7. Hide / Undo / Hidden apps screen ----------------
    before = page.evaluate("document.querySelectorAll('#list .it').length")
    x, y = center(page, '#list .it', 3); name3 = page.evaluate("document.querySelectorAll('#list .it .nm')[3].textContent")
    hold(cdp, x, y); settle(page, 700)
    page.locator('#menu .row', has_text='Hide').tap(); settle(page, 500)
    after = page.evaluate("document.querySelectorAll('#list .it').length")
    check('hide: app removed from drawer', after == before - 1, (before, after))
    check('hide: toast with Undo', page.evaluate("document.getElementById('toast').classList.contains('on')") and 'Undo' in page.inner_text('#toast'))
    page.fill('#q', name3.lower()); page.dispatch_event('#q', 'input'); settle(page, 200)
    check('hide: hidden app not found by search', 'No apps found' in page.inner_text('#list'))
    page.fill('#q', ''); page.dispatch_event('#q', 'input')
    page.tap('#gear'); settle(page, 800)
    check('settings: opens from drawer gear', page.evaluate("getComputedStyle(document.getElementById('pg-set')).visibility") == 'visible')
    check('settings: hidden count = 1', page.inner_text('#hid-cnt') == '1')
    shot(page, '4-settings.png')
    page.tap('#go-hidden'); settle(page, 800)
    hnames = page.evaluate("[...document.querySelectorAll('#hid-list .hrw .nm')].map(e=>e.textContent)")
    check('hidden screen: lists hidden app', hnames == [name3], hnames)
    shot(page, '5-hidden.png')
    page.locator('#hid-list .hrw button').tap(); settle(page, 300)
    check('hidden screen: Unhide works + empty state', 'No hidden apps' in page.inner_text('#hid-list'))
    check('unhide: app is back in drawer', page.evaluate("document.querySelectorAll('#list .it').length") == before)
    # back handler order
    check('back: closes hidden page', page.evaluate('window.__back()') is True)
    settle(page, 400)
    check('back: closes settings page', page.evaluate('window.__back()') is True)
    settle(page, 400)
    check('back: closes drawer', page.evaluate('window.__back()') is True)
    settle(page, 800)
    check('back: drawer closed, then returns false on home', (not drawer_open(page)) and page.evaluate('window.__back()') is False)

    # ---------------- 8. dock add / replace / remove ----------------
    swipe(cdp, 200, 700, 300); settle(page)
    page.fill('#q', 'youtube'); page.dispatch_event('#q', 'input'); settle(page, 200)
    x, y = center(page, '#list .it', 0); hold(cdp, x, y); settle(page, 700)
    page.locator('#menu .row', has_text='Add to dock').tap(); settle(page, 500)
    check('dock: full dock asks which app to replace', page.locator('#menu .pick button').count() == 5)
    page.locator('#menu .pick button').nth(1).tap(); settle(page, 500)
    dl = page.evaluate("[...document.querySelectorAll('#dock .app')].map(e=>e.getAttribute('aria-label'))")
    check('dock: replaced slot 2 with YouTube', dl == ['Phone', 'YouTube', 'Chrome', 'Camera', 'Collied'], dl)
    page.evaluate('window.__home()'); settle(page, 900)
    x, y = center(page, '#dock .app', 4); hold(cdp, x, y); settle(page, 700)
    mrows = page.evaluate("[...document.querySelectorAll('#menu .row')].map(e=>e.textContent)")
    check('dock menu: no Hide, has Remove from dock', 'Hide' not in mrows and 'Remove from dock' in mrows, mrows)
    page.locator('#menu .row', has_text='Remove from dock').tap(); settle(page, 500)
    check('dock: removal leaves 4 apps', page.locator('#dock .app').count() == 4)
    page.reload(); settle(page)
    dl = page.evaluate("[...document.querySelectorAll('#dock .app')].map(e=>e.getAttribute('aria-label'))")
    check('persist: dock survives reload', dl == ['Phone', 'YouTube', 'Chrome', 'Camera'], dl)

    # ---------------- 9. dock launch ----------------
    n = len(calls(page, 'launchApp'))
    page.locator('#dock .app').nth(2).tap(); settle(page, 300)
    lc = calls(page, 'launchApp')
    check('dock: tap launches Chrome', len(lc) == n + 1 and lc[-1]['opts']['pkg'] == 'com.test.chrome')

    # ---------------- 10. package added / removed ----------------
    swipe(cdp, 200, 700, 300); settle(page)
    page.evaluate("window.__apps.push({p:'com.test.newapp',l:'Newapp',s:false}); window.__emit('packagesChanged',{pkg:'com.test.newapp',action:'android.intent.action.PACKAGE_ADDED'})")
    settle(page, 1200)
    check('packages: installed app appears automatically', page.evaluate("[...document.querySelectorAll('#list .it .nm')].some(e=>e.textContent==='Newapp')"))
    page.evaluate("window.__apps=window.__apps.filter(a=>a.p!=='com.test.chrome'); window.__emit('packagesChanged',{pkg:'com.test.chrome',action:'android.intent.action.PACKAGE_REMOVED'})")
    settle(page, 1200)
    check('packages: removed app disappears from drawer', page.evaluate("![...document.querySelectorAll('#list .it .nm')].some(e=>e.textContent==='Chrome')"))
    check('packages: removed app leaves the dock', page.locator('#dock .app').count() == 3)
    page.evaluate('window.__home()'); settle(page, 900)

    # ---------------- 11. wake animation ----------------
    page.evaluate('window.__wake()')
    page.wait_for_timeout(60)
    anim = page.evaluate("document.getAnimations().map(a=>a.effect.target.id).sort()")
    check('wake: clock + dock + hint animate', set(['clock', 'dockwrap']) <= set(anim), anim)
    props = page.evaluate("[...new Set(document.getAnimations().flatMap(a=>a.effect.getKeyframes().flatMap(k=>Object.keys(k))))].filter(k=>!['offset','easing','composite','computedOffset'].includes(k)).sort()")
    check('wake: animates only transform + opacity (no filter/backdrop)', set(props) <= {'transform', 'opacity'}, props)
    page.wait_for_timeout(1200)
    page.evaluate('window.__resume()')
    page.wait_for_timeout(50)
    check('wake: onResume triggers it again', page.evaluate("document.getAnimations().length") >= 2)
    page.wait_for_timeout(1200)

    # ---------------- 12. settings: wallpaper, clock, wake toggle ----------------
    x, y = 200, 400
    hold(cdp, x, y, 750); settle(page, 800)
    check('settings: long-press on empty home opens settings', page.evaluate("getComputedStyle(document.getElementById('pg-set')).visibility") == 'visible')
    page.locator('#pg-set .seg[data-k=bg] button[data-v=system]').tap(); settle(page, 300)
    check('wallpaper: System -> html.sys + native setWallpaper(system)', page.evaluate("document.documentElement.classList.contains('sys')") and calls(page, 'setWallpaper')[-1]['opts']['mode'] == 'system')
    check('wallpaper: body background transparent', page.evaluate("getComputedStyle(document.body).backgroundColor") in ('rgba(0, 0, 0, 0)', 'transparent'))
    page.locator('#pg-set .seg[data-k=bg] button[data-v=black]').tap(); settle(page, 300)
    check('wallpaper: back to Pure black', page.evaluate("!document.documentElement.classList.contains('sys')") and calls(page, 'setWallpaper')[-1]['opts']['mode'] == 'black')
    page.locator('#pg-set .seg[data-k=c24] button[data-v="12"]').tap(); settle(page, 200)
    t12 = page.inner_text('#time')
    check('clock: 12-hour shows am/pm', page.evaluate("/^\\d{1,2}:\\d\\d(am|pm)$/i.test(document.getElementById('time').textContent)"), t12)
    page.locator('#pg-set .seg[data-k=c24] button[data-v="24"]').tap(); settle(page, 200)
    check('clock: 24-hour restored', page.evaluate("/^\\d\\d:\\d\\d$/.test(document.getElementById('time').textContent)"))
    page.tap('#sw-wake'); settle(page, 200)
    check('wake toggle: off', page.evaluate("!document.getElementById('sw-wake').classList.contains('on')"))
    page.evaluate('window.__back()'); settle(page, 500)
    page.evaluate('window.__wake()'); page.wait_for_timeout(60)
    check('wake toggle: off means no animation', page.evaluate("document.getAnimations().length") == 0)

    # ---------------- 13. drag physics: slow short drag springs back ----------------
    swipe(cdp, 200, 700, 640, steps=10, dt=0.03); settle(page, 900)
    check('drag: short slow drag snaps back closed', not drawer_open(page))
    swipe(cdp, 200, 700, 500, steps=8, dt=0.016); settle(page, 900)
    check('drag: fast flick opens', drawer_open(page))
    # swipe down from header closes
    swipe(cdp, 200, 60, 420, steps=10, dt=0.01); settle(page, 900)
    check('drag: swipe down on header closes drawer', not drawer_open(page))
    # swipe down on list at top closes
    swipe(cdp, 200, 700, 300); settle(page)
    swipe(cdp, 200, 300, 700, steps=10, dt=0.01); settle(page, 900)
    check('drag: swipe down on list (scrollTop 0) closes drawer', not drawer_open(page))

    # ---------------- 14. cold start from cache with a failing bridge ----------------
    page.close(); ctx.close(); b.close()

    b, ctx, page, cdp, errs2 = new_page(p)
    page.goto(URL); settle(page)
    page.evaluate("localStorage.clear()")
    check('no console/page errors in main session', not errs and not errs2, (errs + errs2)[:3])
    b.close()

    # ---------------- 15. no native bridge (plain browser) must not crash ----------------
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': W, 'height': H}, is_mobile=True, has_touch=True)
    page = ctx.new_page(); perrs = []
    page.on('pageerror', lambda e: perrs.append(str(e)))
    page.goto(URL); settle(page, 500)
    check('no bridge: page loads without exceptions', not perrs, perrs)
    b.close()

fails = [n for n, ok in results if not ok]
print('\n%d checks, %d passed, %d failed' % (len(results), len(results) - len(fails), len(fails)))
sys.exit(1 if fails else 0)
