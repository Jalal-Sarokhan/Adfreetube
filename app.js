/* AdFreeTube – PWA لمشاهدة يوتيوب بدون إعلانات، مع تشغيل بالخلفية.
 *
 * الفكرة:
 *  - البيانات وروابط الفيديو بتجي من Piped API (مفتوح المصدر)، فما في إعلانات أصلاً.
 *  - الصوت بيتشغل بعنصر <audio> مستقل، والصورة بعنصر <video> مكتوم ومتزامن معه.
 *    لما تطفي الشاشة، النظام بيوقف الفيديو بس الصوت بيكمل، وبس ترجع منعيد مزامنة الصورة.
 *  - Media Session API بتعطيك أزرار التحكم على شاشة القفل ومركز التحكم.
 */
'use strict';

/* ================= إعدادات ================= */
const DEFAULT_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://api.piped.yt',
  'https://pipedapi.adminforge.de',
  'https://piped-api.privacy.com.de',
  'https://pipedapi.drgns.space',
];
const REGION = 'DE';
const MAX_VIDEO_HEIGHT = 720;

/* ================= أدوات ================= */
const $ = (s) => document.querySelector(s);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage غير متاح */ } },
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const videoId = (url) => { const m = /[?&]v=([\w-]{11})/.exec(url || ''); return m ? m[1] : null; };

function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) return '0:00';
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
}
function fmtViews(n) {
  if (!n || n < 0) return '';
  if (n >= 1e9) return (n / 1e9).toFixed(1) + ' مليار مشاهدة';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + ' مليون مشاهدة';
  if (n >= 1e3) return Math.round(n / 1e3) + ' ألف مشاهدة';
  return n + ' مشاهدة';
}
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3500);
}

/* ================= API مع تبديل تلقائي بين السيرفرات ================= */
let instances = store.get('instances', DEFAULT_INSTANCES);
let currentInstance = store.get('instance', instances[0]);

async function api(path) {
  const order = [currentInstance, ...instances.filter((i) => i !== currentInstance)];
  let lastErr;
  for (const base of order) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch(base + path, { signal: ctrl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      if (json && json.error) throw new Error(json.error);
      if (base !== currentInstance) {
        currentInstance = base;
        store.set('instance', base);
      }
      return json;
    } catch (e) {
      lastErr = e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('كل السيرفرات ما ردّت (' + (lastErr?.message || 'خطأ') + '). جرّب سيرفر تاني من الإعدادات.');
}

/* ================= عرض القوائم ================= */
function cardHTML(item) {
  const id = videoId(item.url);
  if (!id || (item.type && item.type !== 'stream')) return '';
  const dur = item.duration > 0 ? `<span class="duration">${fmtTime(item.duration)}</span>` : (item.duration === -1 ? '<span class="duration">مباشر</span>' : '');
  const meta = [item.uploaderName, fmtViews(item.views), item.uploadedDate].filter(Boolean).map(esc).join(' • ');
  return `<button class="card" data-id="${id}">
      <div class="thumb"><img loading="lazy" src="${esc(item.thumbnail)}" alt="">${dur}</div>
      <p class="card-title">${esc(item.title)}</p>
      <p class="card-meta">${meta}</p>
    </button>`;
}
function renderGrid(el, items) {
  const html = (items || []).map(cardHTML).join('');
  el.innerHTML = html || '<p class="empty">ما في نتائج.</p>';
}
function onCardClick(e) {
  const card = e.target.closest('.card');
  if (!card) return;
  unlockAudio(); // لازم يصير بنفس لحظة الضغطة (شرط iOS)
  location.hash = '#/watch?v=' + card.dataset.id;
}
$('#view').addEventListener('click', onCardClick);
$('#related').addEventListener('click', onCardClick);

/* ================= الصفحات ================= */
const view = $('#view');

async function showHome() {
  view.innerHTML = '<h2 class="section-title">الأكثر رواجاً</h2><div class="grid" id="homeGrid"><p class="empty">جاري التحميل…</p></div>';
  try {
    renderGrid($('#homeGrid'), await api('/trending?region=' + REGION));
  } catch (e) {
    $('#homeGrid').innerHTML = `<p class="error">${esc(e.message)}</p>`;
  }
}

async function showSearch(q) {
  $('#searchInput').value = q;
  view.innerHTML = `<h2 class="section-title">نتائج: ${esc(q)}</h2><div class="grid" id="searchGrid"><p class="empty">جاري البحث…</p></div>`;
  try {
    const res = await api('/search?q=' + encodeURIComponent(q) + '&filter=videos');
    renderGrid($('#searchGrid'), res.items);
  } catch (e) {
    $('#searchGrid').innerHTML = `<p class="error">${esc(e.message)}</p>`;
  }
}

function showSettings() {
  const list = instances.map((u) => `
      <label class="inst">
        <input type="radio" name="inst" value="${esc(u)}" ${u === currentInstance ? 'checked' : ''}>
        <span>${esc(u)}</span>
        <span class="status" data-url="${esc(u)}"></span>
      </label>`).join('');
  view.innerHTML = `
    <div class="settings">
      <h2>سيرفر Piped</h2>
      <p>التطبيق بيجيب الفيديوهات من سيرفرات Piped. إذا وقف واحد، بيجرّب الباقي لحاله. فيك تضيف سيرفر من القائمة الرسمية بـ github.com/TeamPiped/documentation.</p>
      <div id="instList">${list}</div>
      <div class="row">
        <input id="newInst" type="url" placeholder="https://pipedapi.example.com">
        <button class="btn" id="addInst">إضافة</button>
      </div>
      <div class="row">
        <button class="btn secondary" id="testInst">فحص السيرفرات</button>
        <button class="btn secondary" id="resetInst">استرجاع الافتراضي</button>
      </div>
      <h2>التثبيت كتطبيق</h2>
      <p><b>آيفون:</b> افتح الموقع بـ Safari ← زر المشاركة ← "إضافة إلى الشاشة الرئيسية".<br>
         <b>أندرويد:</b> افتحه بـ Chrome ← القائمة ⋮ ← "تثبيت التطبيق".</p>
      <h2>التشغيل والشاشة مطفأة</h2>
      <p>شغّل المقطع وطفّي الشاشة عادي، الصوت رح يكمل. وإذا بدك توفّر نت وبطارية، طفّي خيار "عرض الفيديو" وخليه صوت بس.</p>
    </div>`;

  $('#instList').addEventListener('change', (e) => {
    currentInstance = e.target.value;
    store.set('instance', currentInstance);
    toast('تم اختيار السيرفر');
  });
  $('#addInst').onclick = () => {
    let u = $('#newInst').value.trim().replace(/\/+$/, '');
    if (!/^https:\/\//.test(u)) return toast('الرابط لازم يبلّش بـ https://');
    if (!instances.includes(u)) instances.unshift(u);
    currentInstance = u;
    store.set('instances', instances); store.set('instance', u);
    showSettings();
  };
  $('#resetInst').onclick = () => {
    instances = [...DEFAULT_INSTANCES]; currentInstance = instances[0];
    store.set('instances', instances); store.set('instance', currentInstance);
    showSettings();
  };
  $('#testInst').onclick = () => {
    document.querySelectorAll('.status').forEach(async (el) => {
      el.textContent = '…';
      const t0 = performance.now();
      try {
        const r = await fetch(el.dataset.url + '/trending?region=' + REGION, { signal: AbortSignal.timeout(10000) });
        el.textContent = r.ok ? '✅ ' + Math.round(performance.now() - t0) + 'ms' : '❌ ' + r.status;
      } catch { el.textContent = '❌'; }
    });
  };
}

/* ================= المشغّل ================= */
const audio = new Audio();
audio.preload = 'auto';
audio.setAttribute('playsinline', '');
const video = $('#video');
const playerEl = $('#player');

let current = null;          // بيانات المقطع الحالي
let currentId = null;
let related = [];
const backStack = [];          // للرجوع للمقطع السابق
let videoEnabled = store.get('videoEnabled', true);
let autoplayNext = store.get('autoplay', true);
$('#videoToggle').checked = videoEnabled;
$('#autoplayToggle').checked = autoplayNext;

// iOS بيسمح بالتشغيل بس إذا play() انطلب بلحظة لمسة المستخدم.
// فمنشغّل صوت صامت قصير بنفس اللحظة حتى "نفتح" العنصر، وبعدين منحط الرابط الحقيقي.
let silentUrl;
function silentWav() {
  if (silentUrl) return silentUrl;
  const sr = 8000, n = 800, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 2, true);
  silentUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  return silentUrl;
}
let unlocked = false;
function unlockAudio() {
  if (unlocked && audio.src) return;
  if (!audio.src || audio.src === silentUrl) {
    audio.src = silentWav();
    audio.play().then(() => { unlocked = true; }).catch(() => {});
  }
}

function pickAudio(streams = []) {
  const ok = streams.filter((s) => s.url);
  // m4a (AAC) بيشتغل على كل الأجهزة بما فيها الآيفون
  const m4a = ok.filter((s) => /mp4|m4a/i.test(s.mimeType || s.format || ''));
  const pool = m4a.length ? m4a : ok;
  return pool.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
}
function pickVideo(streams = []) {
  const mp4 = streams.filter((s) => s.url && /mp4/i.test(s.mimeType || '') && (s.height || parseInt(s.quality)) <= MAX_VIDEO_HEIGHT);
  const h = (s) => s.height || parseInt(s.quality) || 0;
  const avc = mp4.filter((s) => /avc1/i.test(s.codec || ''));
  const pool = (avc.length ? avc : mp4).sort((a, b) => h(b) - h(a));
  return pool.find((s) => s.videoOnly) || pool[0];
}

function setPlayIcons() {
  const icon = audio.paused ? '▶' : '⏸';
  $('#playBtn').textContent = icon;
  $('#miniPlay').textContent = icon;
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
}

function setLoading(on) { $('#spinner').hidden = !on; }

async function loadVideo(id, { pushHistory = true } = {}) {
  if (id === currentId && current) return; // نفس المقطع: كمّل بدون إعادة تحميل
  if (pushHistory && currentId) backStack.push(currentId);
  currentId = id;
  current = null;
  $('#overlay').hidden = true;
  $('#watchTitle').textContent = '';
  $('#watchMeta').textContent = '';
  $('#related').innerHTML = '';
  video.removeAttribute('src'); video.load();
  setLoading(true);

  let s;
  try {
    s = await api('/streams/' + id);
  } catch (e) {
    setLoading(false);
    $('#watchTitle').textContent = e.message;
    return;
  }
  if (id !== currentId) return; // المستخدم اختار مقطع تاني بهالوقت
  current = s;

  $('#watchTitle').textContent = s.title;
  $('#watchMeta').textContent = [s.uploader, fmtViews(s.views)].filter(Boolean).join(' • ');
  document.title = s.title + ' – AdFreeTube';
  related = (s.relatedStreams || []).filter((r) => videoId(r.url));
  renderGrid($('#related'), related);

  const a = pickAudio(s.audioStreams);
  const v = pickVideo(s.videoStreams);
  if (a) {
    audio.src = a.url;
    current._video = v ? v.url : null;
  } else if (s.hls) {
    audio.src = s.hls;          // احتياط: HLS (Safari بيدعمه مباشرة)
    current._video = null;
  } else {
    setLoading(false);
    $('#watchTitle').textContent = 'ما لقيت رابط تشغيل لهالمقطع.';
    return;
  }
  applyVideoMode();
  setMediaSession(s);
  updateMini();

  try {
    await audio.play();
  } catch {
    setLoading(false);
    $('#overlay').hidden = false; // المتصفح طلب لمسة: اعرض زر التشغيل الكبير
  }
}

function applyVideoMode() {
  const url = current && current._video;
  if (videoEnabled && url) {
    playerEl.classList.remove('audio-only');
    playerEl.style.backgroundImage = '';
    if (video.src !== url) { video.src = url; }
    syncVideo(true);
  } else {
    video.pause();
    video.removeAttribute('src'); video.load();
    playerEl.classList.add('audio-only');
    if (current) playerEl.style.backgroundImage = `url("${current.thumbnailUrl}")`;
  }
}

function syncVideo(force) {
  if (!video.src || document.hidden || $('#watch').hidden) return;
  const diff = Math.abs(video.currentTime - audio.currentTime);
  if (force || diff > 0.35) {
    try { video.currentTime = audio.currentTime; } catch { /* metadata ما تحمّلت بعد */ }
  }
  if (!audio.paused && video.paused) video.play().catch(() => {});
  if (audio.paused && !video.paused) video.pause();
}

// أحداث الصوت = المصدر الأساسي للوقت
audio.addEventListener('playing', () => {
  if (audio.src === silentUrl) return; setLoading(false); $('#overlay').hidden = true; syncVideo(true); setPlayIcons(); });
audio.addEventListener('pause', () => { video.pause(); setPlayIcons(); });
audio.addEventListener('waiting', () => { setLoading(true); video.pause(); });
audio.addEventListener('seeked', () => syncVideo(true));
audio.addEventListener('loadedmetadata', () => { $('#seekBar').max = audio.duration || 0; $('#durTime').textContent = fmtTime(audio.duration); });
audio.addEventListener('error', () => {
  if (audio.src === silentUrl || !current) return;
  setLoading(false);
  toast('خطأ بالتشغيل. جرّب سيرفر تاني من الإعدادات.');
});
let lastPos = 0;
audio.addEventListener('timeupdate', () => {
  if (!seeking) $('#seekBar').value = audio.currentTime;
  $('#curTime').textContent = fmtTime(audio.currentTime);
  const now = Date.now();
  if ('mediaSession' in navigator && navigator.mediaSession.setPositionState && now - lastPos > 1000 && isFinite(audio.duration)) {
    lastPos = now;
    try { navigator.mediaSession.setPositionState({ duration: audio.duration, position: audio.currentTime, playbackRate: audio.playbackRate }); } catch {}
  }
});
audio.addEventListener('ended', () => { if (audio.src !== silentUrl && autoplayNext) playNext(); });

setInterval(() => syncVideo(false), 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncVideo(true); });

function togglePlay() {
  if (!audio.src || audio.src === silentUrl) return;
  audio.paused ? audio.play().catch(() => {}) : audio.pause();
}
function seekBy(d) { if (isFinite(audio.duration)) audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + d)); }
function playNext() {
  const next = related.find((r) => videoId(r.url) !== currentId);
  if (!next) return;
  const id = videoId(next.url);
  if (location.hash.startsWith('#/watch')) location.hash = '#/watch?v=' + id;
  else loadVideo(id);
}
function playPrev() {
  if (audio.currentTime > 5 || !backStack.length) { audio.currentTime = 0; return; }
  const id = backStack.pop();
  if (location.hash.startsWith('#/watch')) { backStack.push('__skip__'); location.hash = '#/watch?v=' + id; }
  else loadVideo(id, { pushHistory: false });
}

// أزرار
$('#playBtn').onclick = togglePlay;
$('#miniPlay').onclick = (e) => { e.stopPropagation(); togglePlay(); };
$('#bigPlay').onclick = () => { audio.play().catch(() => toast('ما قدرت شغّل المقطع')); };
$('#backBtn').onclick = () => seekBy(-10);
$('#fwdBtn').onclick = () => seekBy(10);
$('#nextBtn').onclick = () => { unlockAudio(); playNext(); };
$('#prevBtn').onclick = () => { unlockAudio(); playPrev(); };
let seeking = false;
$('#seekBar').addEventListener('input', () => { seeking = true; $('#curTime').textContent = fmtTime(+$('#seekBar').value); });
$('#seekBar').addEventListener('change', () => { audio.currentTime = +$('#seekBar').value; seeking = false; });
$('#videoToggle').onchange = (e) => { videoEnabled = e.target.checked; store.set('videoEnabled', videoEnabled); applyVideoMode(); };
$('#autoplayToggle').onchange = (e) => { autoplayNext = e.target.checked; store.set('autoplay', autoplayNext); };
$('#mini').onclick = () => { if (currentId) location.hash = '#/watch?v=' + currentId; };

// ملء الشاشة (على أندرويد؛ الآيفون ما بيدعمه لغير عنصر الفيديو، فلف الجهاز بالعرض بدالها)
if (document.fullscreenEnabled) {
  $('#fsBtn').hidden = false;
  $('#fsBtn').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else playerEl.requestFullscreen().then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
  };
}
playerEl.addEventListener('click', (e) => { if (e.target === video) togglePlay(); });

// أزرار شاشة القفل / مركز التحكم / سماعات البلوتوث
function setMediaSession(s) {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: s.title,
    artist: s.uploader || '',
    album: 'AdFreeTube',
    artwork: [{ src: s.thumbnailUrl, sizes: '480x360', type: 'image/jpeg' }],
  });
  const ms = navigator.mediaSession;
  const set = (a, h) => { try { ms.setActionHandler(a, h); } catch {} };
  set('play', () => audio.play());
  set('pause', () => audio.pause());
  set('seekbackward', (d) => seekBy(-(d.seekOffset || 10)));
  set('seekforward', (d) => seekBy(d.seekOffset || 10));
  set('seekto', (d) => { audio.currentTime = d.seekTime; });
  set('nexttrack', playNext);
  set('previoustrack', playPrev);
}

function updateMini() {
  const onWatch = location.hash.startsWith('#/watch');
  $('#mini').hidden = onWatch || !current;
  if (current) {
    $('#miniThumb').src = current.thumbnailUrl;
    $('#miniTitle').textContent = current.title;
  }
}

/* ================= التنقّل ================= */
function route() {
  const hash = location.hash || '#/';
  const [path, query] = hash.slice(1).split('?');
  const params = new URLSearchParams(query || '');
  const onWatch = path === '/watch';

  $('#watch').hidden = !onWatch;
  view.hidden = onWatch;
  window.scrollTo(0, 0);

  if (onWatch) {
    const id = params.get('v');
    if (backStack[backStack.length - 1] === '__skip__') { backStack.pop(); loadVideo(id, { pushHistory: false }); }
    else if (id) loadVideo(id);
    syncVideo(true);
  } else {
    if (!current) document.title = 'AdFreeTube';
    if (path === '/search' && params.get('q')) showSearch(params.get('q'));
    else if (path === '/settings') showSettings();
    else showHome();
  }
  updateMini();
}

$('#searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('#searchInput').value.trim();
  if (!q) return;
  $('#searchInput').blur();
  // رابط يوتيوب ملصوق؟ افتحه مباشرة
  const m = /(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/.exec(q);
  if (m) { unlockAudio(); location.hash = '#/watch?v=' + m[1]; return; }
  location.hash = '#/search?q=' + encodeURIComponent(q);
});
$('#homeBtn').onclick = () => { location.hash = '#/'; };
$('#settingsBtn').onclick = () => { location.hash = '#/settings'; };
window.addEventListener('hashchange', route);
route();

/* ================= Service Worker (للتثبيت والعمل كتطبيق) ================= */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
