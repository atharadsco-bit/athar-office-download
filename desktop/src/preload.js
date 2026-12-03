// Lets the ATHAR portal know it runs inside مكتب أثر (no "install the app" offers, Windows notifications, taskbar badge).
const { contextBridge, ipcRenderer } = require('electron');
const clip = (v, n) => String(v == null ? '' : v).slice(0, n);
contextBridge.exposeInMainWorld('atharDesktop', {
  isDesktop: true, platform: process.platform,
  version: () => ipcRenderer.invoke('athar:version'),
  focus: () => ipcRenderer.send('athar:focus'),
  setUser: (u) => ipcRenderer.send('athar:user', u ? { name: clip(u.name, 80), email: clip(u.email, 120), role: clip(u.role, 40) } : null),
  setNotices: (n) => ipcRenderer.send('athar:notices', { unread: Number(n && n.unread) || 0 }),
  notify: (n) => ipcRenderer.send('athar:notify', { title: clip(n && n.title, 120), body: clip(n && n.body, 300), route: clip(n && n.route, 30) })
});
const mark = () => document.documentElement && document.documentElement.classList.add('is-desktop', 'is-app');
mark(); document.addEventListener('DOMContentLoaded', mark);
// the title bar, menus and update window follow the portal's language and its day / night theme
const sendLang = () => { const l = (document.documentElement && document.documentElement.lang) || 'ar'; ipcRenderer.send('athar:lang', /^en/i.test(l) ? 'en' : 'ar'); };
const sendTheme = () => { const t = document.documentElement && document.documentElement.dataset.theme; if (t) ipcRenderer.send('athar:theme', t); };
document.addEventListener('DOMContentLoaded', () => {
  sendLang(); sendTheme();
  new MutationObserver(() => { sendLang(); sendTheme(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'dir', 'data-theme'] });
});
