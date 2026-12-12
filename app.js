/* AdFreeTube – مشغّل يوتيوب بدون إعلانات، بيشتغل جوّا صفحة youtube.com نفسها.
 *
 * ليش هيك؟ يوتيوب ما بيسمح لأي موقع تاني يجيب الفيديوهات (CORS)، وروابط الفيديو
 * مربوطة بعنوان IP الجهاز اللي طلبها. فإشارة مرجعية (Bookmarklet) بتحمّل هالملف
 * على youtube.com، والملف بيمسح صفحة يوتيوب وبيحط مكانها مشغّلنا:
 *  - البحث والقوائم والمقاطع بتجي من واجهة يوتيوب الداخلية (youtubei) مباشرة من الموبايل.
 *  - الفيديو بيتشغّل من روابط googlevideo الأصلية، فما في إعلانات وما في سيرفر.
 *  - الصوت بعنصر <audio> مستقل والصورة بـ <video> مكتوم ومتزامن، فالصوت بيكمل والشاشة مطفأة.
 */
(async () => {
'use strict';
const BASE = 'https://jalal-sarokhan.github.io/Adfreetube/';
const MAX_VIDEO_HEIGHT = 720;
const HOME_PLAYLIST = 'VLPL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i'; // أكثر الأغاني مشاهدة عالمياً

/* ================= تجهيز الصفحة ================= */
// Trusted Types: يوتيوب بيمنع innerHTML العادي، فمنعمل سياسة خاصة فينا
const TT = window.trustedTypes
  ? trustedTypes.createPolicy('adfreetube' + Date.now(), { createHTML: (s) => s })
  : { createHTML: (s) => s };
const setHTML = (el, s) => { el.innerHTML = TT.createHTML(s); };

const YT_VERSION = (window.ytcfg && ytcfg.get && ytcfg.get('INNERTUBE_CLIENT_VERSION')) || '2.20261210.10.00';
const startUrl = new URL(location.href);

// وقّف مشغّل يوتيوب الأصلي وامسح الصفحة
document.querySelectorAll('video,audio').forEach((m) => { try { m.pause(); m.removeAttribute('src'); m.load(); } catch {} });
for (let i = setTimeout(() => {}, 0); i > 0; i--) { clearTimeout(i); clearInterval(i); }
document.open(); document.close();
const css = await fetch(BASE + 'app.css?' + Date.now()).then((r) => r.text()).catch(() => '');
document.documentElement.lang = 'ar';
document.documentElement.dir = 'rtl';
setHTML(document.head, '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#0f0f12"><title>AdFreeTube</title>');
const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);
setHTML(document.body, `
  <header class="topbar">
    <button id="homeBtn" class="logo" aria-label="الرئيسية">▶ <span>AdFreeTube</span></button>
    <form id="searchForm" class="search" role="search">
      <input id="searchInput" type="search" placeholder="ابحث…" autocomplete="off" enterkeyhint="search" />
    </form>
  </header>
  <section id="watch" hidden>
    <div class="player" id="player">
      <video id="video" playsinline muted preload="auto"></video>
      <div id="overlay" class="overlay" hidden><button id="bigPlay" class="big-play" aria-label="تشغيل">▶</button></div>
      <div id="spinner" class="spinner" hidden></div>
    </div>
    <div class="controls" dir="ltr">
      <button id="prevBtn" class="ctl" aria-label="السابق">⏮</button>
      <button id="backBtn" class="ctl" aria-label="رجوع 10 ثواني">↺10</button>
      <button id="playBtn" class="ctl main" aria-label="تشغيل/إيقاف">▶</button>
      <button id="fwdBtn" class="ctl" aria-label="تقديم 10 ثواني">10↻</button>
      <button id="nextBtn" class="ctl" aria-label="التالي">⏭</button>
    </div>
    <div class="seek" dir="ltr">
      <span id="curTime">0:00</span>
      <input id="seekBar" type="range" min="0" max="1" step="0.1" value="0" />
      <span id="durTime">0:00</span>
    </div>
    <div class="toggles">
      <label><input type="checkbox" id="videoToggle" /> عرض الفيديو</label>
      <label><input type="checkbox" id="autoplayToggle" /> تشغيل تلقائي للتالي</label>
      <button id="fsBtn" class="chip" hidden>ملء الشاشة</button>
    </div>
    <h1 id="watchTitle" class="watch-title"></h1>
    <p id="watchMeta" class="watch-meta"></p>
    <h2 class="section-title">مقاطع مقترحة</h2>
    <div id="related" class="grid"></div>
  </section>
  <main id="view"></main>
  <div id="mini" class="mini" hidden>
    <img id="miniThumb" alt="" />
    <div id="miniTitle" class="mini-title"></div>
    <button id="miniPlay" class="ctl" aria-label="تشغيل/إيقاف">▶</button>
  </div>
  <div id="toast" class="toast" hidden></div>`);

/* ================= أدوات ================= */
const $ = (s) => document.querySelector(s);
const store = {
  get(k, d) { try { const v = localStorage.getItem('aft.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('aft.' + k, JSON.stringify(v)); } catch {} },
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const thumb = (id, q = 'mqdefault') => `https://i.ytimg.com/vi/${id}/${q}.jpg`;
function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) return '0:00';
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
}
function fmtViews(n) {
  n = +n;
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

/* ================= واجهة يوتيوب الداخلية ================= */
const WEB = { clientName: 'WEB', clientVersion: YT_VERSION, hl: 'ar', gl: 'DE' };
// عميل نظارات VR: بيعطي روابط مباشرة بدون تشفير وبدون إعلانات
const VR = { clientName: 'ANDROID_VR', clientVersion: '1.62.27', deviceMake: 'Oculus', deviceModel: 'Quest 3', androidSdkVersion: 32, osName: 'Android', osVersion: '12L', hl: 'ar', gl: 'DE' };

async function yt(endpoint, body, client = WEB) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch('/youtubei/v1/' + endpoint + '?prettyPrint=false', {
      method: 'POST', credentials: 'omit', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ context: { client }, ...body }),
    });
    if (!res.ok) throw new Error('يوتيوب ردّ بخطأ ' + res.status);
    return await res.json();
  } catch (e) {
    throw new Error(e.name === 'AbortError' || e instanceof TypeError ? 'ما في اتصال بالإنترنت.' : e.message);
  } finally { clearTimeout(timer); }
}

// بيدوّر بكل مكان بالرد على مفتاح معيّن (يوتيوب بيغيّر شكل الرد كتير)
function collect(o, keys, out = []) {
  if (Array.isArray(o)) { for (const x of o) collect(x, keys, out); return out; }
  if (o && typeof o === 'object') {
    for (const k in o) {
      if (keys.includes(k)) out.push([k, o[k]]);
      else collect(o[k], keys, out);
    }
  }
  return out;
}
const txt = (t) => (t ? t.simpleText || (t.runs || []).map((r) => r.text).join('') || t.content || '' : '');

function parseItems(json) {
  const seen = new Set(), items = [];
  for (const [k, r] of collect(json, ['videoRenderer', 'compactVideoRenderer', 'playlistVideoRenderer', 'lockupViewModel'])) {
    let it;
    if (k === 'lockupViewModel') {
      if (!/VIDEO/.test(r.contentType || '')) continue;
      const m = r.metadata?.lockupMetadataViewModel;
      const parts = (m?.metadata?.contentMetadataViewModel?.metadataRows || [])
        .flatMap((row) => (row.metadataParts || []).map((p) => p.text?.content).filter(Boolean));
      const badge = collect(r.contentImage, ['thumbnailBadgeViewModel'])[0];
      it = { id: r.contentId, title: m?.title?.content, channel: parts[0], meta: parts.slice(1), dur: badge?.[1]?.text };
    } else {
      it = {
        id: r.videoId, title: txt(r.title),
        channel: txt(r.ownerText || r.shortBylineText || r.longBylineText),
        meta: [txt(r.shortViewCountText || r.viewCountText), txt(r.publishedTimeText)],
        dur: txt(r.lengthText) || (r.lengthSeconds ? fmtTime(r.lengthSeconds) : ''),
      };
    }
    if (!it.id || !/^[\w-]{11}$/.test(it.id) || !it.title || seen.has(it.id)) continue;
    seen.add(it.id);
    items.push(it);
  }
  return items;
}

const getHome = async () => parseItems(await yt('browse', { browseId: HOME_PLAYLIST })).slice(0, 60);
const getSearch = async (q) => parseItems(await yt('search', { query: q, params: 'EgIQAQ==' }));
const getRelated = async (id) => parseItems(await yt('next', { videoId: id })).filter((r) => r.id !== id);

async function getVideo(id) {
  const p = await yt('player', { videoId: id, contentCheckOk: true, racyCheckOk: true }, VR);
  const st = p.playabilityStatus || {};
  if (st.status !== 'OK') {
    // يوتيوب بيعمل هيك لما يشوف طلبات كتيرة من نفس الشبكة
    if (st.status === 'LOGIN_REQUIRED' && /bot|روبوت/i.test(st.reason || '')) {
      throw new Error('يوتيوب وقّف هالشبكة مؤقتاً (فحص روبوت). جرّب بعد شوي، أو بدّل من الواي فاي للنت الخلوي.');
    }
    throw new Error(st.reason || 'هالمقطع ما بينفتح.');
  }
  const d = p.videoDetails || {}, sd = p.streamingData || {};
  const af = (sd.adaptiveFormats || []).filter((f) => f.url);
  const audioF = af.filter((f) => /^audio\/mp4/.test(f.mimeType)).sort((a, b) => b.bitrate - a.bitrate)[0];
  const videoF = af.filter((f) => /^video\/mp4/.test(f.mimeType) && /avc1/.test(f.mimeType) && (f.height || 0) <= MAX_VIDEO_HEIGHT)
    .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate)[0];
  const muxed = (sd.formats || []).find((f) => f.url && f.itag === 18);
  return {
    id, title: d.title || '', uploader: d.author || '', views: d.viewCount, live: !!d.isLive,
    audio: audioF?.url || muxed?.url, video: videoF?.url || muxed?.url, hls: sd.hlsManifestUrl,
  };
}

/* ================= عرض القوائم ================= */
function cardHTML(it) {
  const dur = it.dur ? `<span class="duration">${esc(it.dur)}</span>` : '';
  const meta = [it.channel, ...(it.meta || [])].filter(Boolean).map(esc).join(' • ');
  return `<button class="card" data-id="${it.id}">
      <div class="thumb"><img loading="lazy" src="${thumb(it.id)}" alt="">${dur}</div>
      <p class="card-title">${esc(it.title)}</p>
      <p class="card-meta">${meta}</p>
    </button>`;
}
function renderGrid(el, items) {
  setHTML(el, items.map(cardHTML).join('') || '<p class="empty">ما في نتائج.</p>');
}
const showError = (el, e) => setHTML(el, `<p class="error">${esc(e.message)}</p>`);
function onCardClick(e) {
  const card = e.target.closest('.card');
  if (!card) return;
  unlockAudio(); // لازم يصير بنفس لحظة الضغطة (شرط iOS)
  go('/watch?v=' + card.dataset.id);
}
$('#view').addEventListener('click', onCardClick);
$('#related').addEventListener('click', onCardClick);

/* ================= الصفحات ================= */
const view = $('#view');
async function showHome() {
  setHTML(view, '<h2 class="section-title">الأكثر مشاهدة</h2><div class="grid" id="homeGrid"><p class="empty">جاري التحميل…</p></div>');
  try { renderGrid($('#homeGrid'), await getHome()); } catch (e) { showError($('#homeGrid'), e); }
}
async function showSearch(q) {
  $('#searchInput').value = q;
  setHTML(view, `<h2 class="section-title">نتائج: ${esc(q)}</h2><div class="grid" id="searchGrid"><p class="empty">جاري البحث…</p></div>`);
  try { renderGrid($('#searchGrid'), await getSearch(q)); } catch (e) { showError($('#searchGrid'), e); }
}

/* ================= المشغّل ================= */
const audio = new Audio();
audio.preload = 'auto';
audio.setAttribute('playsinline', '');
const video = $('#video');
const playerEl = $('#player');

let current = null, currentId = null, related = [];
const backStack = [];
let videoEnabled = store.get('videoEnabled', true);
let autoplayNext = store.get('autoplay', true);
$('#videoToggle').checked = videoEnabled;
$('#autoplayToggle').checked = autoplayNext;

// iOS بيسمح بالتشغيل بس إذا play() انطلب بلحظة لمسة المستخدم،
// فمنشغّل صوت صامت قصير بنفس اللحظة حتى "نفتح" العنصر.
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
function unlockAudio() {
  if (!audio.src || audio.src === silentUrl) {
    audio.src = silentWav();
    audio.play().catch(() => {});
  }
}

function setPlayIcons() {
  const icon = audio.paused ? '▶' : '⏸';
  $('#playBtn').textContent = icon;
  $('#miniPlay').textContent = icon;
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
}
const setLoading = (on) => { $('#spinner').hidden = !on; };

async function loadVideo(id, { pushHistory = true } = {}) {
  if (id === currentId && current) return;
  if (pushHistory && currentId) backStack.push(currentId);
  currentId = id;
  current = null;
  if (audio.src && audio.src !== silentUrl) audio.pause(); // sonst löst "ended" Autoplay aus
  $('#overlay').hidden = true;
  $('#watchTitle').textContent = '';
  $('#watchMeta').textContent = '';
  setHTML($('#related'), '');
  video.removeAttribute('src'); video.load();
  $('#seekBar').max = 1; $('#seekBar').value = 0; $('#curTime').textContent = $('#durTime').textContent = '0:00';
  playerEl.style.backgroundImage = `url("${thumb(id, 'hqdefault')}")`;
  setLoading(true);

  getRelated(id).then((r) => { if (id === currentId) { related = r; renderGrid($('#related'), r); } }).catch(() => {});

  let s;
  try { s = await getVideo(id); } catch (e) {
    if (id !== currentId) return;
    setLoading(false);
    $('#watchTitle').textContent = e.message;
    return;
  }
  if (id !== currentId) return;
  current = s;
  $('#watchTitle').textContent = s.title;
  $('#watchMeta').textContent = [s.uploader, fmtViews(s.views)].filter(Boolean).join(' • ');
  document.title = s.title + ' – AdFreeTube';
  setMediaSession(s);
  updateMini();

  if (s.audio && !s.live) { audio.src = s.audio; s._video = s.video; }
  else if (s.hls) { audio.src = s.hls; s._video = null; }
  else { setLoading(false); $('#watchTitle').textContent = 'ما لقيت رابط تشغيل لهالمقطع.'; return; }
  applyVideoMode();
  try { await audio.play(); } catch { setLoading(false); $('#overlay').hidden = false; }
}

function applyVideoMode() {
  const url = current && current._video;
  if (videoEnabled && url) {
    playerEl.classList.remove('audio-only');
    if (video.src !== url) video.src = url;
    syncVideo(true);
  } else {
    video.pause();
    video.removeAttribute('src'); video.load();
    playerEl.classList.add('audio-only');
  }
}
function syncVideo(force) {
  if (!video.src || document.hidden || $('#watch').hidden) return;
  if (force || Math.abs(video.currentTime - audio.currentTime) > 0.35) {
    try { video.currentTime = audio.currentTime; } catch {}
  }
  if (!audio.paused && video.paused) video.play().catch(() => {});
  if (audio.paused && !video.paused) video.pause();
}

audio.addEventListener('playing', () => { if (audio.src === silentUrl) return; setLoading(false); $('#overlay').hidden = true; syncVideo(true); setPlayIcons(); });
audio.addEventListener('pause', () => { video.pause(); setPlayIcons(); });
audio.addEventListener('waiting', () => { if (audio.src !== silentUrl) setLoading(true); video.pause(); });
audio.addEventListener('seeked', () => syncVideo(true));
audio.addEventListener('loadedmetadata', () => { $('#seekBar').max = audio.duration || 0; $('#durTime').textContent = fmtTime(audio.duration); });
audio.addEventListener('error', () => {
  if (audio.src === silentUrl || !current) return;
  setLoading(false);
  // الروابط بتنتهي بعد ساعات: منجيب روابط جديدة ومنكمّل من نفس المكان
  const t = audio.currentTime, id = currentId;
  current = null; currentId = null;
  loadVideo(id, { pushHistory: false }).then(() => { if (t) audio.currentTime = t; });
});
let seeking = false, lastPos = 0;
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
  const next = related.find((r) => r.id !== currentId);
  if (!next) return;
  if (route.path === '/watch') go('/watch?v=' + next.id); else loadVideo(next.id);
}
function playPrev() {
  if (audio.currentTime > 5 || !backStack.length) { audio.currentTime = 0; return; }
  const id = backStack.pop();
  if (route.path === '/watch') { skipPush = true; go('/watch?v=' + id); } else loadVideo(id, { pushHistory: false });
}

$('#playBtn').onclick = togglePlay;
$('#miniPlay').onclick = (e) => { e.stopPropagation(); togglePlay(); };
$('#bigPlay').onclick = () => { audio.play().catch(() => toast('ما قدرت شغّل المقطع')); };
$('#backBtn').onclick = () => seekBy(-10);
$('#fwdBtn').onclick = () => seekBy(10);
$('#nextBtn').onclick = () => { unlockAudio(); playNext(); };
$('#prevBtn').onclick = () => { unlockAudio(); playPrev(); };
$('#seekBar').addEventListener('input', () => { seeking = true; $('#curTime').textContent = fmtTime(+$('#seekBar').value); });
$('#seekBar').addEventListener('change', () => { audio.currentTime = +$('#seekBar').value; seeking = false; });
$('#videoToggle').onchange = (e) => { videoEnabled = e.target.checked; store.set('videoEnabled', videoEnabled); applyVideoMode(); };
$('#autoplayToggle').onchange = (e) => { autoplayNext = e.target.checked; store.set('autoplay', autoplayNext); };
$('#mini').onclick = () => { if (currentId) go('/watch?v=' + currentId); };
if (document.fullscreenEnabled) {
  $('#fsBtn').hidden = false;
  $('#fsBtn').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else playerEl.requestFullscreen().then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
  };
}
playerEl.addEventListener('click', (e) => { if (e.target === video) togglePlay(); });

// أزرار شاشة القفل / مركز التحكم / السماعات
function setMediaSession(s) {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: s.title, artist: s.uploader, album: 'AdFreeTube',
    artwork: [{ src: thumb(s.id, 'hqdefault'), sizes: '480x360', type: 'image/jpeg' }],
  });
  const set = (a, h) => { try { navigator.mediaSession.setActionHandler(a, h); } catch {} };
  set('play', () => audio.play());
  set('pause', () => audio.pause());
  set('seekbackward', (d) => seekBy(-(d.seekOffset || 10)));
  set('seekforward', (d) => seekBy(d.seekOffset || 10));
  set('seekto', (d) => { audio.currentTime = d.seekTime; });
  set('nexttrack', playNext);
  set('previoustrack', playPrev);
}
function updateMini() {
  $('#mini').hidden = route.path === '/watch' || !current;
  if (current) { $('#miniThumb').src = thumb(current.id); $('#miniTitle').textContent = current.title; }
}

/* ================= التنقّل (#aft/...) ================= */
let skipPush = false;
const go = (path) => { location.hash = '#aft' + path; };
function route() {
  const raw = location.hash.startsWith('#aft') ? location.hash.slice(4) : '/';
  const [path, query] = (raw || '/').split('?');
  const params = new URLSearchParams(query || '');
  route.path = path;
  const onWatch = path === '/watch';
  $('#watch').hidden = !onWatch;
  view.hidden = onWatch;
  window.scrollTo(0, 0);
  if (onWatch) {
    const id = params.get('v');
    if (id) { loadVideo(id, { pushHistory: !skipPush }); skipPush = false; }
    syncVideo(true);
  } else {
    if (!current) document.title = 'AdFreeTube';
    if (path === '/search' && params.get('q')) showSearch(params.get('q'));
    else showHome();
  }
  updateMini();
}
$('#searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('#searchInput').value.trim();
  if (!q) return;
  $('#searchInput').blur();
  const m = /(?:v=|youtu\.be\/|shorts\/|live\/)([\w-]{11})/.exec(q); // رابط يوتيوب ملصوق؟
  if (m) { unlockAudio(); go('/watch?v=' + m[1]); return; }
  go('/search?q=' + encodeURIComponent(q));
});
$('#homeBtn').onclick = () => go('/');
window.addEventListener('hashchange', route);

// إذا كنت فاتح مقطع على يوتيوب وضغطت الإشارة: افتح نفس المقطع
const openId = startUrl.searchParams.get('v') || (/^\/(?:shorts|live)\/([\w-]{11})/.exec(startUrl.pathname) || [])[1];
if (!location.hash.startsWith('#aft') && openId) go('/watch?v=' + openId);
else if (!location.hash.startsWith('#aft') && startUrl.pathname === '/results' && startUrl.searchParams.get('search_query')) go('/search?q=' + encodeURIComponent(startUrl.searchParams.get('search_query')));
else route();
})();
