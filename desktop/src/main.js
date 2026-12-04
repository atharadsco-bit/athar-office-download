// مكتب أثر 2.0 — Athar Office for Windows and macOS.
// One bar, like the apps people use every day: the portal's own header IS the window's title bar (drag to move,
// back / forward / reload at its start, the app menu at its end, the system window buttons over the corner).
// The app's own screens cover the moments the portal is not there: splash, offline, and the update window.
// The live portal runs inside, so everyone always gets the latest version. Other pages open in the browser.
const { app, BrowserWindow, WebContentsView, Menu, shell, session, ipcMain, dialog, nativeTheme, nativeImage, clipboard, net, Notification } = require('electron');
const path = require('path');
const fs = require('fs');

const DEV = !app.isPackaged && process.env.ATHAR_SITE; // local testing only
const SITE = DEV || 'https://athar-egy.net';
const SUPA = 'joypurkohutvtbhezxgl.supabase.co';
const BAR = 56; // height of the portal header = the title bar
const ALLOWED_HOSTS = new Set(['athar-egy.net', 'www.athar-egy.net', SUPA]);
const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';
const APP_ID = 'net.athar-egy.office';

if (!app.requestSingleInstanceLock()) { app.quit(); }
app.setAppUserModelId(APP_ID);
app.setPath('userData', path.join(app.getPath('appData'), 'Athar Office'));

// ---------- saved preferences ----------
const file = (n) => path.join(app.getPath('userData'), n);
const readJson = (n, d) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch { return d; } };
const writeJson = (n, v) => { try { fs.writeFileSync(file(n), JSON.stringify(v)); } catch { /* ignore */ } };
const prefs = () => readJson('prefs.json', {});
const setPref = (k, v) => writeJson('prefs.json', { ...prefs(), [k]: v });

const allowed = (url) => { try { const u = new URL(url); return (u.protocol === 'https:' && ALLOWED_HOSTS.has(u.hostname)) || (DEV && url.startsWith(DEV)); } catch { return false; } };
const isPortal = (url) => { try { const u = new URL(url); return (u.hostname.endsWith('athar-egy.net') || (DEV && url.startsWith(DEV))) && /^\/(en\/)?portal\/?/.test(u.pathname); } catch { return false; } };

let win = null, site = null, updWin = null, unseen = 0;
const upd = { version: '', percent: 0, ready: false, error: false, notes: '' };
const state = { ready: false, failed: false, loading: true, online: true, slow: false, updateReady: '', fullscreen: false, lastUrl: '', title: '', lang: 'ar', theme: 'dark', user: null, unread: 0 };
{ const p = prefs(); if (p.lang === 'en') state.lang = 'en'; if (p.theme === 'light') state.theme = 'light'; }
const L = (ar, en) => (state.lang === 'en' ? en : ar);
const base = () => SITE + (state.lang === 'en' ? '/en/portal/' : '/portal/');

// Athar's own colours (same as the portal), night and day
const PAL = { dark: { bg: '#090a0d', bar: '#0b0c10', sym: '#c6cbd3' }, light: { bg: '#f5f4ef', bar: '#ffffff', sym: '#4a4f5b' } };
const pal = () => PAL[state.theme] || PAL.dark;
// Windows draws its buttons top-right: over the sidebar (always dark) in Arabic, over the header in English
const overlay = () => (state.lang === 'en' || !attached ? { color: pal().bar, symbolColor: pal().sym } : { color: '#0b0c11', symbolColor: '#c6cbd3' });

function pushState() {
  if (!win || win.isDestroyed()) return;
  const wc = site && site.webContents; const h = wc && wc.navigationHistory;
  const s = { ...state, version: app.getVersion(), canBack: !!(h && h.canGoBack()), canForward: !!(h && h.canGoForward()) };
  win.webContents.send('shell:state', s);
  if (wc && !wc.isDestroyed()) wc.send('athar:state', { canBack: s.canBack, canForward: s.canForward, loading: s.loading, online: s.online, updateReady: s.updateReady });
}

function layout() {
  if (!win || !site) return;
  const [w, h] = win.getContentSize();
  site.setBounds({ x: 0, y: 0, width: w, height: h }); // the portal header is the title bar
}
let attached = false;
function showSite(on) {
  if (!site || on === attached) return;
  if (on) { win.contentView.addChildView(site); layout(); site.webContents.focus(); } else win.contentView.removeChildView(site);
  attached = on; applyTheme();
}
const siteJs = (code) => (site ? site.webContents.executeJavaScript(code).catch(() => null) : Promise.resolve(null));

// Inside the app the portal is the whole product: no "install the app" offers, app-style scrollbars, and its header
// becomes the title bar. Window buttons: Windows top-right (138 px), macOS top-left (traffic lights, 80 px).
const SITE_CSS = `
[data-install], .dk-auth, .dk-b, html.dk2 .top .menu-b { display: none !important; }
html.dk2 { --dk-bar: ${BAR}px; }
html.dk2 .top { height: var(--dk-bar); min-height: var(--dk-bar); padding-block: 0; box-sizing: border-box; gap: .6rem; -webkit-app-region: drag; background: var(--dk-top, #0b0c10); backdrop-filter: none; }
html.dk2[data-theme=light] .top { --dk-top: #ffffff; }
html.dk2 .top :is(button, a, input, select, label, kbd, .pv, .bell-w, .bell-p, .crumb) { -webkit-app-region: no-drag; }
html.dk2 .side { padding-top: 0; }
html.dk2 .side .brand { height: var(--dk-bar); display: flex; align-items: center; margin: 0 -.85rem .2rem; padding: 0 1.1rem; border-bottom: 1px solid #1a1d25; -webkit-app-region: drag; box-sizing: border-box; }
html.dk2 .side .brand img { height: 1.45rem; -webkit-app-region: no-drag; }
html.dk2.dk-win[dir=rtl] .side .brand { padding-right: 150px; }
html.dk2.dk-win[dir=ltr] .top { padding-right: 150px; }
html.dk2.dk-mac[dir=ltr] .side .brand { padding-left: 86px; }
html.dk2.dk-mac[dir=rtl] .top { padding-left: 86px; }
.auth-mode::before { content: ""; position: fixed; inset: 0 0 auto 0; height: 40px; z-index: 50; -webkit-app-region: drag; }
.dk2-nav { display: flex; align-items: center; gap: 2px; flex: none; }
.dk2-nav button, .dk2-menu { width: 30px; height: 30px; display: grid; place-items: center; border: 0; border-radius: 8px; background: none; color: var(--mute, #9298a5); cursor: pointer; padding: 0; }
.dk2-nav button:hover:not(:disabled), .dk2-menu:hover { background: color-mix(in srgb, currentColor 12%, transparent); color: var(--txt, #eceef3); }
.dk2-nav button:disabled { opacity: .3; cursor: default; }
[dir=ltr] .dk2-nav svg { transform: scaleX(-1); }
.dk2-nav .spin svg { animation: dk2spin .8s linear infinite; }
@keyframes dk2spin { to { transform: rotate(360deg); } }
.dk2-end { display: flex; align-items: center; gap: 6px; flex: none; }
.dk2-sep { width: 1px; height: 22px; background: var(--line, #23262f); margin-inline: 2px; }
.dk2-upd { height: 28px; display: inline-flex; align-items: center; gap: 6px; padding: 0 10px; border: 0; border-radius: 99px; background: color-mix(in srgb, #3ecf8e 16%, transparent); color: #2fb67a; font: 700 12px Cairo, system-ui, sans-serif; cursor: pointer; }
.dk2-upd[hidden], .dk2-off[hidden] { display: none; }
.dk2-off { height: 26px; display: inline-flex; align-items: center; padding: 0 10px; border-radius: 99px; background: color-mix(in srgb, #ff5d6c 14%, transparent); color: #ff5d6c; font: 700 12px Cairo, system-ui, sans-serif; }
::-webkit-scrollbar { width: 11px; height: 11px; }
::-webkit-scrollbar-thumb { background: rgba(140, 146, 160, .28); border-radius: 8px; border: 3px solid transparent; background-clip: content-box; }
::-webkit-scrollbar-thumb:hover { background-color: rgba(140, 146, 160, .45); }
::-webkit-scrollbar-track { background: transparent; }
`;

function applyTheme() {
  nativeTheme.themeSource = state.theme;
  if (!win || win.isDestroyed()) return;
  const p = pal();
  win.setBackgroundColor(p.bg);
  if (site) site.setBackgroundColor(p.bg);
  if (isWin) { try { win.setTitleBarOverlay({ ...overlay(), height: BAR - 1 }); } catch { /* ignore */ } }
}

function createWindow() {
  const st = readJson('window-state.json', { width: 1440, height: 900, maximized: true });
  const p = pal();
  win = new BrowserWindow({
    x: st.x, y: st.y, width: st.width || 1440, height: st.height || 900, minWidth: 1024, minHeight: 680,
    title: L('مكتب أثر', 'Athar Office'), backgroundColor: p.bg, show: false,
    icon: path.join(__dirname, '..', 'build', isWin ? 'icon.ico' : 'icon.png'),
    titleBarStyle: 'hidden',
    ...(isWin ? { titleBarOverlay: { ...overlay(), height: BAR - 1 } } : {}),
    ...(isMac ? { trafficLightPosition: { x: 16, y: 21 } } : {}),
    webPreferences: { preload: path.join(__dirname, 'shell-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false }
  });
  if (!isMac) win.setMenuBarVisibility(false);
  if (st.maximized) win.maximize();
  win.loadFile(path.join(__dirname, 'shell.html'));
  win.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) win.show(); });
  const save = () => { try { if (!win.isFullScreen()) writeJson('window-state.json', { ...win.getNormalBounds(), maximized: win.isMaximized() }); } catch { /* ignore */ } };
  ['resize', 'move', 'close'].forEach((ev) => win.on(ev, save));
  ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen'].forEach((ev) => win.on(ev, () => { state.fullscreen = win.isFullScreen(); layout(); pushState(); }));
  win.on('closed', () => { win = null; site = null; attached = false; });
  win.on('focus', clearAttention);
  win.webContents.on('before-input-event', onKeys);
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  // ----- the portal view -----
  site = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  site.setBackgroundColor(p.bg);
  const wc = site.webContents;
  wc.setUserAgent(wc.getUserAgent().replace(/\s?Electron\/\S+/, '').replace(/\s?athar-office\/\S+/i, '') + ' AtharOffice/' + app.getVersion());
  wc.on('before-input-event', onKeys);
  wc.on('dom-ready', () => wc.insertCSS(SITE_CSS).catch(() => {}));

  // Links outside the portal open in the normal browser (WhatsApp, payment pages, the website…); invoices & files open in a window
  wc.setWindowOpenHandler(({ url }) => {
    if (url === 'about:blank' || /^https:\/\/athar-egy\.net\/(pay|quote)\//.test(url) || (allowed(url) && /\.(pdf|png|jpe?g|webp|csv|xlsx)(\?|$)/i.test(url)))
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, backgroundColor: '#ffffff', icon: path.join(__dirname, 'img', 'icon.png') } };
    if (/^(https?:|mailto:|tel:|whatsapp:)/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    if (isPortal(url)) return;
    e.preventDefault();
    if (/^(https?:|mailto:|tel:)/.test(url)) shell.openExternal(url);
  });
  const remember = (url) => { if (isPortal(url) && /#\/./.test(url)) writeJson('last.json', { url }); };
  wc.on('did-navigate-in-page', (_e, url, isMain) => { if (isMain) { remember(url); pushState(); } });
  wc.on('did-navigate', (_e, url) => { remember(url); pushState(); });
  wc.on('did-start-loading', () => { state.loading = true; pushState(); });
  wc.on('did-stop-loading', () => { state.loading = false; pushState(); });
  wc.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) state.failed = false; });
  wc.on('did-finish-load', () => {
    if (state.failed) return;
    state.ready = true; state.online = true; state.slow = false;
    setTimeout(() => { showSite(true); pushState(); }, attached ? 0 : 250);
  });
  wc.on('did-fail-load', (_e, code, _d, url, isMain) => {
    if (!isMain || code === -3) return;
    state.failed = true; state.online = false; state.lastUrl = url || state.lastUrl; showSite(false); pushState();
  });
  wc.on('render-process-gone', () => { state.failed = true; showSite(false); pushState(); });
  wc.on('page-title-updated', (_e, title) => {
    const clean = title && !/^https?:/.test(title) ? title.split('·')[0].trim() : '';
    state.title = /^(بوابة أثر|ATHAR Portal)$/i.test(clean) ? '' : clean;
    if (win) win.setTitle(state.title ? state.title + ' — ' + L('مكتب أثر', 'Athar Office') : L('مكتب أثر', 'Athar Office'));
    pushState();
  });
  wc.on('context-menu', (_e, p2) => {
    const items = [];
    if (p2.isEditable) items.push({ label: L('قص', 'Cut'), role: 'cut', enabled: p2.editFlags.canCut }, { label: L('نسخ', 'Copy'), role: 'copy', enabled: p2.editFlags.canCopy }, { label: L('لصق', 'Paste'), role: 'paste', enabled: p2.editFlags.canPaste }, { type: 'separator' }, { label: L('تحديد الكل', 'Select all'), role: 'selectAll' });
    else if (p2.selectionText) items.push({ label: L('نسخ', 'Copy'), role: 'copy' });
    if (p2.linkURL) items.push({ type: 'separator' }, { label: L('نسخ الرابط', 'Copy link'), click: () => clipboard.writeText(p2.linkURL) }, { label: L('فتح في المتصفح', 'Open in browser'), click: () => shell.openExternal(p2.linkURL) });
    if (!items.length) items.push({ label: L('رجوع', 'Back'), enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() }, { label: L('تحديث الصفحة', 'Reload'), click: () => wc.reload() }, { label: L('طباعة…', 'Print…'), click: () => wc.print() });
    Menu.buildFromTemplate(items).popup({ window: win });
  });

  const last = readJson('last.json', {}).url;
  state.lastUrl = last && isPortal(last) ? last : base() + '#/dash';
  setTimeout(() => { if (!state.ready && !state.failed) { state.slow = true; pushState(); } }, 9000);
  // Fast start: the portal's files stay on this computer (they are versioned, so changes still arrive at once);
  // old copies are dropped once after each app update, not on every launch.
  const start = () => wc.loadURL(state.lastUrl, { extraHeaders: 'Cache-Control: no-cache\nPragma: no-cache\n' });
  if (prefs().cacheVer !== app.getVersion()) session.defaultSession.clearCache().catch(() => {}).finally(() => { setPref('cacheVer', app.getVersion()); start(); });
  else start();
}

// ---------- title-bar actions ----------
const ROUTES = ['dash', 'quotes', 'invoices', 'clients', 'tasks'];
const show = () => { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); };
const go = (r) => {
  if (!site) return; state.failed = false;
  if (isPortal(site.webContents.getURL()) && state.ready) siteJs(`location.hash = ${JSON.stringify('#/' + r)}`);
  else site.webContents.loadURL(base() + '#/' + r);
  show();
};
const retry = () => { if (!site || !state.failed) return; state.failed = false; state.online = true; pushState(); site.webContents.loadURL(state.lastUrl || base() + '#/dash'); };
const zoom = (d) => { if (!site) return; const wc = site.webContents; wc.setZoomLevel(d === 0 ? 0 : Math.max(-3, Math.min(4, wc.getZoomLevel() + d))); };
// the title-bar search opens the portal's own quick search, so there is one search, not two
const palette = () => { if (site && attached) { site.webContents.focus(); siteJs(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true}))`); } };
function clearAttention() {
  unseen = 0; if (!win) return;
  win.flashFrame(false);
  try { app.setBadgeCount(0); } catch { /* ignore */ }
  if (isWin) win.setOverlayIcon(null, '');
}

ipcMain.on('shell:shell-ready', pushState);
ipcMain.on('shell:go', (_e, r) => { if (ROUTES.includes(r)) go(r); });
ipcMain.on('shell:back', () => site && site.webContents.navigationHistory.canGoBack() && site.webContents.navigationHistory.goBack());
ipcMain.on('shell:forward', () => site && site.webContents.navigationHistory.canGoForward() && site.webContents.navigationHistory.goForward());
ipcMain.on('shell:reload', () => { if (state.failed) retry(); else if (site) site.webContents.reload(); });
ipcMain.on('shell:retry', retry);
ipcMain.on('shell:palette', palette);
ipcMain.on('shell:install-update', () => { if (updater && upd.ready) { app.isQuitting = true; setImmediate(() => updater.quitAndInstall(true, true)); } });
ipcMain.on('shell:update-later', () => { if (updWin && !updWin.isDestroyed()) updWin.close(); });
ipcMain.on('shell:update-ready-ui', () => sendUpd());
ipcMain.on('shell:menu', (_e, pos) => appMenu().popup({ window: win, x: pos && pos.x, y: pos && pos.y }));
// the red number on the Windows taskbar icon (drawn by the title bar page)
ipcMain.on('shell:badge', (_e, data) => {
  if (!isWin || !win || !unseen || typeof data !== 'string' || !data.startsWith('data:image/png;base64,')) return;
  try { win.setOverlayIcon(nativeImage.createFromDataURL(data), L(`${unseen} إشعارات جديدة`, `${unseen} new notifications`)); } catch { /* ignore */ }
});

// ---------- from the portal (preload.js) ----------
ipcMain.handle('athar:version', () => app.getVersion());
ipcMain.on('athar:focus', show);
ipcMain.on('athar:user', (_e, u) => {
  state.user = u && typeof u === 'object' ? { name: String(u.name || '').slice(0, 80), email: String(u.email || '').slice(0, 120), role: String(u.role || '').slice(0, 40) } : null;
  pushState();
});
ipcMain.on('athar:notices', (_e, n) => { state.unread = Math.max(0, Math.min(999, Number(n && n.unread) || 0)); pushState(); });
// a new notice: a Windows / macOS notification, the taskbar badge and a flash when the app is in the background
ipcMain.on('athar:notify', (_e, n) => {
  if (!n || typeof n !== 'object') return;
  const route = /^[a-zA-Z]{1,30}$/.test(n.route || '') ? n.route : '';
  if (prefs().notify !== false && Notification.isSupported()) {
    const note = new Notification({ title: String(n.title || L('مكتب أثر', 'Athar Office')).slice(0, 120), body: String(n.body || '').slice(0, 300), icon: path.join(__dirname, 'img', 'icon.png') });
    note.on('click', () => { show(); if (route) go(route); });
    note.show();
  }
  if (win && !win.isFocused()) {
    unseen = Math.min(99, unseen + 1);
    try { app.setBadgeCount(unseen); } catch { /* ignore */ }
    win.flashFrame(true);
    if (isWin) win.webContents.send('shell:draw-badge', unseen);
  }
});
ipcMain.on('athar:lang', (_e, lg) => {
  const v = lg === 'en' ? 'en' : 'ar'; if (v === state.lang) return;
  state.lang = v; setPref('lang', v); applyTheme(); buildMenu(); pushState(); sendUpd();
});
ipcMain.on('athar:theme', (_e, t) => {
  const v = t === 'light' ? 'light' : 'dark'; if (v === state.theme) return;
  state.theme = v; setPref('theme', v); applyTheme(); pushState(); sendUpd();
});

function about() {
  dialog.showMessageBox(win, { type: 'info', title: L('حول البرنامج', 'About'), icon: path.join(__dirname, 'img', 'icon.png'), message: L('مكتب أثر', 'Athar Office'), detail: L(`الإصدار ${app.getVersion()}\nبوابة أثر للفريق والعملاء على athar-egy.net\nيتحدّث البرنامج تلقائيًا.`, `Version ${app.getVersion()}\nThe ATHAR portal for the team and clients at athar-egy.net\nUpdates itself automatically.`), buttons: [L('تم', 'OK')] });
}
async function clearData() {
  const r = await dialog.showMessageBox(win, { type: 'warning', buttons: [L('مسح وتسجيل الخروج', 'Clear & sign out'), L('إلغاء', 'Cancel')], defaultId: 1, cancelId: 1, message: L('مسح بيانات البرنامج؟', 'Clear the app data?'), detail: L('سيتم تسجيل الخروج ومسح البيانات المؤقتة لهذا الجهاز فقط.', 'You will be signed out and this computer’s temporary data will be cleared.') });
  if (r.response === 0) { await session.defaultSession.clearStorageData(); writeJson('last.json', {}); if (site) site.webContents.loadURL(base() + '#/dash'); }
}
// the Arabic and English portals live at /portal and /en/portal
function toggleLang() {
  if (!site) return;
  const hash = site.webContents.getURL().split('#')[1] || '/dash';
  state.lang = state.lang === 'en' ? 'ar' : 'en'; setPref('lang', state.lang); applyTheme(); buildMenu(); pushState();
  site.webContents.loadURL(base() + '#' + hash);
}
function setAutostart(on) { setPref('autostart', on); try { app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] }); } catch { /* ignore */ } }
function appMenu() {
  const u = state.user; const pr = prefs();
  return Menu.buildFromTemplate([
    ...(u ? [{ label: u.name || u.email, enabled: false }, ...(u.name && u.email ? [{ label: u.email + (u.role ? ' · ' + u.role : ''), enabled: false }] : []), { type: 'separator' }] : []),
    { label: L('بحث سريع', 'Quick search'), accelerator: 'CmdOrCtrl+K', click: palette },
    { type: 'separator' },
    { label: L('لوحة اليوم', 'Today'), accelerator: 'CmdOrCtrl+1', click: () => go('dash') },
    { label: L('عروض الأسعار', 'Quotations'), accelerator: 'CmdOrCtrl+2', click: () => go('quotes') },
    { label: L('الفواتير', 'Invoices'), accelerator: 'CmdOrCtrl+3', click: () => go('invoices') },
    { label: L('العملاء', 'Clients'), accelerator: 'CmdOrCtrl+4', click: () => go('clients') },
    { label: L('المهام', 'Tasks'), accelerator: 'CmdOrCtrl+5', click: () => go('tasks') },
    { type: 'separator' },
    { label: L('English', 'العربية'), click: toggleLang },
    { label: L('تحديث الصفحة', 'Reload'), accelerator: 'CmdOrCtrl+R', click: () => site && site.webContents.reload() },
    { label: L('طباعة…', 'Print…'), accelerator: 'CmdOrCtrl+P', click: () => site && site.webContents.print() },
    { label: L('حجم العرض', 'Zoom'), submenu: [
      { label: L('تكبير', 'Zoom in'), accelerator: 'CmdOrCtrl+=', click: () => zoom(0.5) },
      { label: L('تصغير', 'Zoom out'), accelerator: 'CmdOrCtrl+-', click: () => zoom(-0.5) },
      { label: L('الحجم الطبيعي', 'Actual size'), accelerator: 'CmdOrCtrl+0', click: () => zoom(0) }
    ] },
    { label: L('ملء الشاشة', 'Full screen'), accelerator: isMac ? 'Ctrl+Cmd+F' : 'F11', click: () => win && win.setFullScreen(!win.isFullScreen()) },
    { type: 'separator' },
    { label: L('إشعارات الجهاز', 'Desktop notifications'), type: 'checkbox', checked: pr.notify !== false, click: (i) => setPref('notify', i.checked) },
    { label: L('يفتح مع تشغيل الجهاز', 'Open at login'), type: 'checkbox', checked: !!pr.autostart, click: (i) => setAutostart(i.checked) },
    { type: 'separator' },
    { label: L('التحقق من وجود تحديث', 'Check for updates'), click: () => checkUpdates(true) },
    { label: L('مسح البيانات وتسجيل الخروج…', 'Clear data & sign out…'), click: clearData },
    { label: L('حول البرنامج', 'About Athar Office'), click: about },
    { type: 'separator' },
    ...(u ? [{ label: L('تسجيل الخروج', 'Sign out'), click: () => siteJs(`(function(){var b=document.querySelector('[data-signout]');if(b){b.click();return 1}return 0})()`) }] : []),
    { label: L('إنهاء', 'Quit'), accelerator: isMac ? 'Cmd+Q' : 'Alt+F4', click: () => app.quit() }
  ]);
}

// Keyboard shortcuts (in the title bar and in the portal). Ctrl+K is the portal's own quick search.
function onKeys(e, input) {
  if (input.type !== 'keyDown') return;
  const mod = isMac ? input.meta : input.control; const k = (input.key || '').toLowerCase();
  let hit = true;
  if (mod && /^[1-5]$/.test(k)) go(ROUTES[+k - 1]);
  else if ((mod && k === 'r') || k === 'f5') { if (state.failed) retry(); else if (site) { if (input.shift) site.webContents.reloadIgnoringCache(); else site.webContents.reload(); } }
  else if (mod && k === 'p') site && site.webContents.print();
  else if (mod && (k === '=' || k === '+')) zoom(0.5);
  else if (mod && k === '-') zoom(-0.5);
  else if (mod && k === '0') zoom(0);
  else if ((input.alt && k === 'arrowleft') || (isMac && input.meta && k === '[')) site && site.webContents.navigationHistory.canGoBack() && site.webContents.navigationHistory.goBack();
  else if ((input.alt && k === 'arrowright') || (isMac && input.meta && k === ']')) site && site.webContents.navigationHistory.canGoForward() && site.webContents.navigationHistory.goForward();
  else if (!isMac && k === 'f11') win && win.setFullScreen(!win.isFullScreen());
  else hit = false;
  if (hit) e.preventDefault();
}

// macOS needs an app menu for copy / paste and Cmd+Q; Windows uses the title-bar menu
function buildMenu() {
  if (!isMac) { Menu.setApplicationMenu(null); return; }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Athar Office', submenu: [{ label: L('حول مكتب أثر', 'About Athar Office'), click: about }, { label: L('التحقق من وجود تحديث', 'Check for updates'), click: () => checkUpdates(true) }, { type: 'separator' }, { label: L('إخفاء', 'Hide'), role: 'hide' }, { label: L('إخفاء الآخرين', 'Hide others'), role: 'hideOthers' }, { type: 'separator' }, { label: L('إنهاء', 'Quit'), role: 'quit' }] },
    { label: L('تحرير', 'Edit'), submenu: [{ label: L('تراجع', 'Undo'), role: 'undo' }, { label: L('إعادة', 'Redo'), role: 'redo' }, { type: 'separator' }, { label: L('قص', 'Cut'), role: 'cut' }, { label: L('نسخ', 'Copy'), role: 'copy' }, { label: L('لصق', 'Paste'), role: 'paste' }, { label: L('تحديد الكل', 'Select all'), role: 'selectAll' }] },
    { label: L('انتقال', 'Go'), submenu: [
      { label: L('لوحة اليوم', 'Today'), accelerator: 'Cmd+1', click: () => go('dash') },
      { label: L('عروض الأسعار', 'Quotations'), accelerator: 'Cmd+2', click: () => go('quotes') },
      { label: L('الفواتير', 'Invoices'), accelerator: 'Cmd+3', click: () => go('invoices') },
      { label: L('العملاء', 'Clients'), accelerator: 'Cmd+4', click: () => go('clients') },
      { label: L('المهام', 'Tasks'), accelerator: 'Cmd+5', click: () => go('tasks') },
      { type: 'separator' }, { label: L('English', 'العربية'), click: toggleLang }] },
    { label: L('نافذة', 'Window'), role: 'windowMenu' }
  ]));
}

// ---------- auto-update (GitHub releases) ----------
// A new version downloads by itself; a small window shows the progress and then "restart & update".
let updater = null;
const notesText = (n) => { const t = Array.isArray(n) ? n.map((x) => x.note || '').join('\n') : String(n || ''); return t.replace(/<[^>]+>/g, '\n').split('\n').map((x) => x.replace(/^[-*•\s]+/, '').trim()).filter(Boolean).slice(0, 6).join('\n'); };
function sendUpd() { if (updWin && !updWin.isDestroyed()) updWin.webContents.send('shell:update', { ...upd, current: app.getVersion(), lang: state.lang, theme: state.theme }); state.updateReady = upd.ready ? upd.version : ''; pushState(); }
function showUpdateWindow() {
  if (!win) return;
  if (updWin && !updWin.isDestroyed()) { updWin.show(); return sendUpd(); }
  updWin = new BrowserWindow({
    parent: win, modal: false, width: 560, height: 500, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    frame: false, transparent: true, show: false, skipTaskbar: true, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'shell-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  updWin.loadFile(path.join(__dirname, 'update.html'));
  updWin.once('ready-to-show', () => { const b = win.getBounds(); updWin.setPosition(Math.round(b.x + (b.width - 560) / 2), Math.round(b.y + Math.min(140, Math.max(0, (b.height - 500) / 2)))); updWin.show(); });
  updWin.on('closed', () => { updWin = null; });
}
function checkUpdates(manual) {
  if (!app.isPackaged) { if (manual) dialog.showMessageBox(win, { message: L('التحديث التلقائي يعمل في النسخة المثبّتة فقط.', 'Automatic updates work in the installed app only.') }); return; }
  try {
    if (!updater) {
      updater = require('electron-updater').autoUpdater;
      updater.autoDownload = true; updater.autoInstallOnAppQuit = true; updater.allowDowngrade = false;
      updater.on('update-available', (info) => { upd.notes = notesText(info.releaseNotes); upd.version = info.version; upd.percent = 0; upd.ready = false; upd.error = false; showUpdateWindow(); sendUpd(); });
      updater.on('download-progress', (pr) => { upd.percent = pr.percent; sendUpd(); });
      updater.on('update-downloaded', (info) => { upd.notes = upd.notes || notesText(info.releaseNotes); upd.version = info.version; upd.ready = true; upd.percent = 100; showUpdateWindow(); sendUpd(); });
      updater.on('update-not-available', () => { if (updater._manual) dialog.showMessageBox(win, { type: 'info', message: L('أنت تستخدم أحدث إصدار.', 'You have the latest version.'), detail: L('الإصدار ', 'Version ') + app.getVersion() }); });
      updater.on('error', (err) => { if (upd.version && !upd.ready) { upd.error = true; sendUpd(); } if (updater._manual) dialog.showMessageBox(win, { type: 'warning', message: L('تعذّر التحقق من التحديثات الآن.', 'Could not check for updates right now.'), detail: L('تأكد من الاتصال بالإنترنت وحاول بعد قليل.', 'Check your internet connection and try again shortly.') + '\n\n' + String((err && err.message) || err || '').slice(0, 300) }); });
    }
    updater._manual = manual;
    if (upd.ready) { showUpdateWindow(); return; }
    updater.checkForUpdates().catch(() => {});
  } catch { /* updater unavailable */ }
}

app.on('second-instance', (_e, argv) => {
  show();
  const link = (argv || []).find((a) => /^athar:\/\//.test(a));
  if (link) { const r = link.replace(/^athar:\/\/\/?/, '').replace(/\/$/, ''); if (ROUTES.includes(r)) go(r); }
});
if (!DEV) { try { app.setAsDefaultProtocolClient('athar'); } catch { /* ignore */ } }

app.whenReady().then(() => {
  nativeTheme.themeSource = state.theme;
  const PERMS = ['notifications', 'clipboard-sanitized-write', 'fullscreen'];
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(PERMS.includes(perm) && allowed(wc.getURL())));
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin) => PERMS.includes(perm) && allowed(origin || (wc && wc.getURL()) || ''));
  // open the connections to the portal and its database while the window is drawing
  if (!DEV) [SITE, 'https://' + SUPA].forEach((url) => { try { session.defaultSession.preconnect({ url, numSockets: 2 }); } catch { /* ignore */ } });
  buildMenu();
  createWindow();
  setTimeout(() => checkUpdates(false), 3000);
  setInterval(() => checkUpdates(false), 60 * 60 * 1000);
  setInterval(() => { const on = net.isOnline(); if (on !== state.online && !state.failed) { state.online = on; pushState(); } }, 4000);
});
app.on('activate', () => { if (!win) createWindow(); });
app.on('window-all-closed', () => { if (!isMac) app.quit(); });

// local testing only: screenshot the window and the portal view, then quit
if (DEV && process.env.ATHAR_SHOT) app.whenReady().then(() => setTimeout(async () => {
  const out = process.env.ATHAR_SHOT;
  if (process.env.ATHAR_EVAL) { await siteJs(process.env.ATHAR_EVAL); await new Promise((r) => setTimeout(r, 1200)); }
  fs.writeFileSync(out + '-shell.png', (await win.webContents.capturePage()).toPNG());
  if (attached) fs.writeFileSync(out + '-view.png', (await site.webContents.capturePage()).toPNG());
  fs.writeFileSync(out + '-b.json', JSON.stringify({ size: win.getContentSize(), view: attached ? site.getBounds() : null }));
  app.quit();
}, +process.env.ATHAR_WAIT || 9000));
