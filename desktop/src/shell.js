// مكتب أثر — title bar, splash and offline screen. Follows the portal's language (Arabic / English) and day / night theme.
(function () {
  const api = window.atharShell;
  const $ = (s) => document.querySelector(s);
  document.body.classList.add(api.platform === 'darwin' ? 'mac' : api.platform === 'win32' ? 'win' : 'linux');
  const mod = api.platform === 'darwin' ? '⌘' : 'Ctrl';
  const TX = {
    ar: { brand: 'مكتب أثر', chip: 'مكتب', back: 'رجوع', fwd: 'تقدّم', reload: 'تحديث الصفحة', menu: 'القائمة', search: 'ابحث عن عميل أو عرض سعر أو صفحة…', online: 'متصل', offline: 'غير متصل', upd: (v) => 'تحديث ' + v + ' جاهز', sub: 'عروض الأسعار والفواتير والعملاء والمحتوى في مكان واحد', prep: 'جارٍ تجهيز مكتبك…', slow: 'الاتصال بطيء قليلًا… لحظات', offH: 'لا يوجد اتصال بالإنترنت', offP: 'تأكد من الشبكة أو الواي فاي. البرنامج سيعود تلقائيًا فور رجوع الاتصال.', retry: 'إعادة المحاولة', auto: (n) => 'محاولة تلقائية خلال ' + n + ' ثوانٍ', trying: 'جارٍ المحاولة…', ver: 'الإصدار ' },
    en: { brand: 'Athar Office', chip: 'Office', back: 'Back', fwd: 'Forward', reload: 'Reload', menu: 'Menu', search: 'Search for a client, quotation or page…', online: 'Online', offline: 'Offline', upd: (v) => 'Update ' + v + ' ready', sub: 'Quotations, invoices, clients and content in one place', prep: 'Getting your office ready…', slow: 'The connection is a little slow…', offH: 'No internet connection', offP: 'Check your network or Wi-Fi. The app reconnects by itself as soon as you are back online.', retry: 'Try again', auto: (n) => 'Retrying in ' + n + ' s', trying: 'Trying…', ver: 'Version ' }
  };
  let lang = 'ar', last = {};
  const T = () => TX[lang];
  function applyLang() {
    const t = T();
    document.documentElement.lang = lang; document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
    $('#brand').textContent = t.chip; document.title = t.brand;
    [['#back', t.back], ['#fwd', t.fwd], ['#reload', t.reload + ' (' + mod + '+R)'], ['#menu', t.menu]].forEach(([s, l]) => { $(s).title = l; $(s).setAttribute('aria-label', l); });
    $('#search-l').textContent = t.search; $('#search kbd').textContent = mod + ' K';
    $('#splash h1').textContent = t.brand; $('#sub').textContent = t.sub;
    $('#offline h1').textContent = t.offH; $('#offline p').textContent = t.offP; $('#retry').textContent = t.retry;
  }
  $('#back').addEventListener('click', () => api.send('back'));
  $('#fwd').addEventListener('click', () => api.send('forward'));
  $('#reload').addEventListener('click', () => api.send('reload'));
  $('#search').addEventListener('click', () => api.send('palette'));
  $('#menu').addEventListener('click', (e) => { const r = e.currentTarget.getBoundingClientRect(); api.send('menu', { x: Math.round(lang === 'en' ? r.right - 240 : r.left), y: Math.round(r.bottom + 4) }); });
  $('#upd').addEventListener('click', () => api.send('install-update'));
  $('#retry').addEventListener('click', () => api.send('retry'));
  addEventListener('online', () => api.send('retry'));

  // the red number on the Windows taskbar icon
  api.on('draw-badge', (n) => {
    const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d');
    x.fillStyle = '#e5384b'; x.beginPath(); x.arc(16, 16, 15, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#fff'; x.font = '800 ' + (n > 9 ? 15 : 19) + 'px "Segoe UI", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(n > 9 ? '9+' : String(n), 16, 17);
    api.send('badge', c.toDataURL('image/png'));
  });

  let retryTimer = null;
  api.on('state', (s) => {
    if (s.lang && s.lang !== lang) { lang = s.lang === 'en' ? 'en' : 'ar'; applyLang(); }
    if (s.theme) document.documentElement.dataset.theme = s.theme;
    const t = T();
    $('#back').disabled = !s.canBack; $('#fwd').disabled = !s.canForward;
    $('#reload').classList.toggle('spin', !!s.loading && !!s.ready);
    $('#progress').classList.toggle('on', !!s.loading && !!s.ready);
    $('#title').textContent = s.title || '';
    $('#net').classList.toggle('off', !s.online); $('#net').title = s.online ? t.online : t.offline;
    $('#upd').hidden = !s.updateReady; if (s.updateReady) $('#upd span').textContent = t.upd(s.updateReady);
    const av = $('#av'); const nm = s.user && (s.user.name || s.user.email) || '';
    av.hidden = !nm; av.textContent = nm ? nm.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('') : '';
    document.body.classList.toggle('ready', !!s.ready && !s.failed);
    document.body.classList.toggle('fullscreen', !!s.fullscreen);
    $('#splash').hidden = !!s.failed; $('#offline').hidden = !s.failed;
    $('#ver').textContent = t.ver + s.version;
    $('#splash-note').textContent = s.slow ? t.slow : t.prep;
    if (!!s.failed !== !!last.failed) {
      clearInterval(retryTimer);
      if (s.failed) {
        let n = 10; $('#retry-note').textContent = t.auto(n);
        retryTimer = setInterval(() => { n -= 1; if (n <= 0) { clearInterval(retryTimer); $('#retry-note').textContent = T().trying; api.send('retry'); } else $('#retry-note').textContent = T().auto(n); }, 1000);
      }
    }
    last = s;
  });
  applyLang();
  api.send('shell-ready');
})();
