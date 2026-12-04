// مكتب أثر 2.0 — runs inside the portal page.
// 1) A small, safe bridge for the portal (notifications, taskbar badge, who is signed in).
// 2) Makes the portal's own header the window's title bar: back / forward / reload on its start,
//    the app menu on its end, the system window buttons drawn over the corner. One bar, no duplicates.
const { contextBridge, ipcRenderer } = require('electron');
const clip = (v, n) => String(v == null ? '' : v).slice(0, n);
const PLATFORM = process.platform;

contextBridge.exposeInMainWorld('atharDesktop', {
  isDesktop: true, platform: PLATFORM, shell: 2,
  version: () => ipcRenderer.invoke('athar:version'),
  focus: () => ipcRenderer.send('athar:focus'),
  setUser: (u) => ipcRenderer.send('athar:user', u ? { name: clip(u.name, 80), email: clip(u.email, 120), role: clip(u.role, 40) } : null),
  setNotices: (n) => ipcRenderer.send('athar:notices', { unread: Number(n && n.unread) || 0 }),
  notify: (n) => ipcRenderer.send('athar:notify', { title: clip(n && n.title, 120), body: clip(n && n.body, 300), route: clip(n && n.route, 30) })
});

const html = () => document.documentElement;
const mark = () => { const h = html(); if (h) h.classList.add('is-desktop', 'is-app', 'dk2', PLATFORM === 'darwin' ? 'dk-mac' : PLATFORM === 'win32' ? 'dk-win' : 'dk-linux'); };
mark(); document.addEventListener('DOMContentLoaded', mark);

// language and day / night follow the portal
const sendLang = () => { const l = (html() && html().lang) || 'ar'; ipcRenderer.send('athar:lang', /^en/i.test(l) ? 'en' : 'ar'); };
const sendTheme = () => { const t = html() && html().dataset.theme; if (t) ipcRenderer.send('athar:theme', t); };

// ---------- the app controls inside the portal header ----------
const SVG = (d, s = 16) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  back: SVG('<path d="M9 6l6 6-6 6"/>'), fwd: SVG('<path d="M15 6l-6 6 6 6"/>'),
  reload: SVG('<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>', 15),
  menu: SVG('<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>'),
  up: SVG('<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>', 14)
};
const AR = () => !/^en/i.test((html() && html().lang) || 'ar');
const L = (ar, en) => (AR() ? ar : en);
let st = { canBack: false, canForward: false, loading: false, online: true, updateReady: '' };

function build() {
  const top = document.querySelector('.top'); if (!top) return;
  let nav = top.querySelector('.dk2-nav');
  if (!nav) {
    nav = document.createElement('div'); nav.className = 'dk2-nav';
    nav.innerHTML = `<button type="button" data-dk="back">${ICON.back}</button><button type="button" data-dk="forward">${ICON.fwd}</button><button type="button" data-dk="reload">${ICON.reload}</button>`;
    top.insertBefore(nav, top.firstChild);
  }
  let end = top.querySelector('.dk2-end');
  if (!end) {
    end = document.createElement('div'); end.className = 'dk2-end';
    end.innerHTML = `<span class="dk2-off" hidden></span><button type="button" class="dk2-upd" data-dk="install-update" hidden>${ICON.up}<span></span></button><span class="dk2-sep"></span><button type="button" class="dk2-menu" data-dk="menu">${ICON.menu}</button>`;
    top.appendChild(end);
  }
  paint();
}
function paint() {
  const top = document.querySelector('.top'); if (!top) return;
  const q = (s) => top.querySelector(s);
  const set = (s, label) => { const b = q(s); if (b) { b.title = label; b.setAttribute('aria-label', label); } };
  set('[data-dk="back"]', L('رجوع (Alt ←)', 'Back (Alt ←)')); set('[data-dk="forward"]', L('تقدّم', 'Forward'));
  set('[data-dk="reload"]', L('تحديث الصفحة (Ctrl R)', 'Reload (Ctrl R)')); set('[data-dk="menu"]', L('قائمة البرنامج', 'App menu'));
  const b = q('[data-dk="back"]'), f = q('[data-dk="forward"]'), r = q('[data-dk="reload"]');
  if (b) b.disabled = !st.canBack; if (f) f.disabled = !st.canForward; if (r) r.classList.toggle('spin', !!st.loading);
  const u = q('.dk2-upd'); if (u) { u.hidden = !st.updateReady; u.querySelector('span').textContent = st.updateReady ? L(`تحديث ${st.updateReady} جاهز`, `Update ${st.updateReady} ready`) : ''; }
  const o = q('.dk2-off'); if (o) { o.hidden = !!st.online; o.textContent = L('غير متصل', 'Offline'); }
}
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-dk]');
  if (btn) {
    e.preventDefault(); e.stopPropagation();
    const a = btn.dataset.dk;
    if (a === 'menu') { const r = btn.getBoundingClientRect(); ipcRenderer.send('shell:menu', { x: Math.round(AR() ? r.left : r.right - 250), y: Math.round(r.bottom + 6) }); }
    else ipcRenderer.send('shell:' + a);
    return;
  }
  // the logo goes to the website in a browser; in the app it opens Today
  if (e.target.closest('.side .brand')) { e.preventDefault(); location.hash = '#/dash'; }
}, true);
ipcRenderer.on('athar:state', (_e, s) => { st = { ...st, ...(s || {}) }; paint(); });

document.addEventListener('DOMContentLoaded', () => {
  sendLang(); sendTheme(); build();
  new MutationObserver(() => { sendLang(); sendTheme(); paint(); }).observe(html(), { attributes: true, attributeFilter: ['lang', 'dir', 'data-theme'] });
  // the header is static, but keep the controls if anything ever re-creates it
  new MutationObserver(() => { const t = document.querySelector('.top'); if (t && !t.querySelector('.dk2-end')) build(); }).observe(document.body, { childList: true });
});
