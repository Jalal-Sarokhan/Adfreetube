/* AdFreeTube – Werbeblocker für youtube.com, gestartet über ein Lesezeichen (Bookmarklet).
 *
 * YouTubes eigener Player lädt die Videos ganz normal; wir kümmern uns nur um die Werbung:
 *  1. Läuft eine Werbung: unsichtbar + stumm schalten, sofort ans Ende springen, „Überspringen“ drücken.
 *  2. Werbe-Kacheln, Banner und „App öffnen“-Hinweise werden ausgeblendet.
 *  3. Wiedergabe im Hintergrund / bei gesperrtem Bildschirm wird nicht mehr gestoppt.
 * Gilt bis die Seite komplett neu geladen wird – danach das Lesezeichen wieder antippen.
 */
(() => {
'use strict';
if (window.__aft) { window.__aft.diag(); return; }

const state = { skipped: 0, lastAd: 0 };

/* ---------- 1. Werbung im Player sofort beenden ----------
 * (Werbe-Daten zu löschen geht nicht mehr: dann wartet YouTubes Player ewig und startet nicht.) */
// Alle Player und alle <video> prüfen (m.youtube.com hat oft mehrere, z. B. eine Vorschau im Hintergrund).
const AD_CLASS = '.ad-showing, .ad-interrupting';
const AD_UI = '.ytp-ad-player-overlay, .ytp-ad-player-overlay-layout, .ytp-ad-preview-container, .ytp-ad-text, ' +
  '.ytp-ad-duration-remaining, .ytp-ad-badge, .ytp-ad-simple-ad-badge, .ytp-ad-visit-advertiser-button, .ytp-ad-skip-button-container';
function isAdPlayer(p) { return !!p && (p.matches(AD_CLASS) || !!p.querySelector(AD_UI) || !!p.closest(AD_CLASS)); }
function tick() {
  for (const v of document.querySelectorAll('video')) {
    const p = v.closest('.html5-video-player') || v.parentElement;
    if (isAdPlayer(p)) {
      if (!v.muted) { v.muted = true; v.__aftMuted = true; }
      v.style.opacity = '0';
      if (isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration - 0.3) { v.currentTime = v.duration - 0.1; state.skipped++; }
      try { v.playbackRate = 16; } catch {}
      state.lastAd = Date.now();
    } else if (v.__aftMuted || v.style.opacity === '0') {
      if (v.__aftMuted) v.muted = false;
      v.__aftMuted = false;
      v.style.opacity = '';
      if (v.playbackRate === 16) v.playbackRate = 1;
    }
  }
  document.querySelectorAll('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, .ytp-ad-skip-button-container button')
    .forEach((b) => { try { b.click(); } catch {} });
}
setInterval(tick, 250);

/* ---------- 2. Werbe-Elemente ausblenden ---------- */
const css = document.createElement('style');
css.textContent = `
  ytm-promoted-sparkles-web-renderer, ytm-promoted-sparkles-text-search-renderer, ytm-promoted-video-renderer,
  ytm-companion-ad-renderer, ytm-companion-slot, ad-slot-renderer, ytm-ad-slot-renderer, ytd-ad-slot-renderer,
  ytm-display-ad-renderer, ytd-display-ad-renderer, ytd-in-feed-ad-layout-renderer, ytd-banner-promo-renderer,
  ytm-rich-item-renderer:has(ad-slot-renderer), ytm-rich-item-renderer:has(ytm-ad-slot-renderer),
  ytd-rich-item-renderer:has(ytd-ad-slot-renderer), ytm-item-section-renderer:has(ytm-promoted-sparkles-web-renderer),
  ytd-player-legacy-desktop-watch-ads-renderer, #player-ads, .ytp-ad-overlay-container, .ytp-ad-module,
  ytm-paid-content-overlay-renderer, ytm-mealbar-promo-renderer, ytm-statement-banner-renderer,
  ytm-engagement-panel-section-list-renderer[target-id*="ads"], .mealbar-promo-renderer, ytm-open-app-promo-renderer
  { display: none !important; }
  .ad-showing video, .ad-interrupting video { opacity: 0 !important; }`;
if (document.documentElement) document.documentElement.appendChild(css);
else document.addEventListener('DOMContentLoaded', () => document.documentElement.appendChild(css));

/* ---------- 3. Hintergrund-Wiedergabe erlauben ----------
 * a) YouTube darf nicht merken, dass die Seite im Hintergrund ist (sonst pausiert es selbst).
 * b) iOS pausiert Videos beim Sperren des Bildschirms trotzdem selbst. Kommt so eine Pause
 *    direkt nach dem Wechsel in den Hintergrund, starten wir sofort weiter (dann nur Ton).
 *    Pausierst du selbst (z. B. auf dem Sperrbildschirm), bleibt es pausiert. */
const realHidden = (() => {
  const d = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
  return () => { try { return d ? d.get.call(document) : false; } catch { return false; } };
})();
// Hat der Nutzer selbst pausiert (Sperrbildschirm, Kopfhörer, Auto)? Das läuft über die Media Session.
let userPausedAt = 0;
if (navigator.mediaSession && navigator.mediaSession.setActionHandler) {
  const orig = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession);
  navigator.mediaSession.setActionHandler = (action, handler) => orig(action, handler && ((d) => {
    if (action === 'pause' || action === 'stop') userPausedAt = Date.now();
    return handler(d);
  }));
}
let wentHiddenAt = 0, lastPause = null;
const userPausedRecently = () => Date.now() - userPausedAt < 2500;
const resume = (v) => {
  for (const ms of [0, 300, 1000, 2500]) setTimeout(() => {
    if (v.paused && !v.ended && realHidden() && !userPausedRecently()) v.play().catch(() => {});
  }, ms);
};
// Reihenfolge ist je nach iOS-Version verschieden: erst Pause, dann Hintergrund – oder umgekehrt.
const markHidden = () => {
  if (!realHidden()) return;
  wentHiddenAt = Date.now();
  if (lastPause && Date.now() - lastPause.at < 2000 && !userPausedRecently()) resume(lastPause.v);
};
document.addEventListener('pause', (e) => {
  const v = e.target;
  if (!(v instanceof HTMLMediaElement) || v.ended || v.style.opacity === '0') return;
  lastPause = { v, at: Date.now() };
  // Im Hintergrund pausiert, ohne dass der Nutzer Pause gedrückt hat -> weiter
  if (realHidden() && !userPausedRecently()) resume(v);
}, true);
for (const ev of ['pagehide', 'blur', 'freeze']) {
  window.addEventListener(ev, (e) => {
    if (e.target !== window && e.target !== document) return; // Fokuswechsel in der Seite nicht anfassen
    markHidden();
    if (ev !== 'pagehide') e.stopImmediatePropagation();
  }, true);
}
try {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  Object.defineProperty(document, 'webkitHidden', { configurable: true, get: () => false });
  Object.defineProperty(document, 'webkitVisibilityState', { configurable: true, get: () => 'visible' });
} catch {}
for (const ev of ['visibilitychange', 'webkitvisibilitychange']) {
  document.addEventListener(ev, (e) => { markHidden(); e.stopImmediatePropagation(); }, true);
  window.addEventListener(ev, (e) => { markHidden(); e.stopImmediatePropagation(); }, true);
}

/* ---------- Anzeige: kurz bestätigen, dass es läuft ---------- */
function badge(text) {
  const b = document.createElement('div');
  b.textContent = text;
  b.style.cssText = 'position:fixed;left:50%;top:calc(12px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:2147483647;' +
    'background:#ff5c5c;color:#fff;font:600 15px system-ui,-apple-system,sans-serif;padding:10px 16px;border-radius:999px;box-shadow:0 4px 16px rgba(0,0,0,.35);direction:ltr';
  (document.body || document.documentElement).appendChild(b);
  setTimeout(() => b.remove(), 2500);
}
// Diagnose (zweites Antippen des Lesezeichens): zeigt, was gerade im Player passiert
function diag() {
  const lines = ['AdFreeTube v3 aktiv ✓  übersprungen: ' + state.skipped + (state.lastAd ? '  letzte Werbung vor ' + Math.round((Date.now() - state.lastAd) / 1000) + 's' : '')];
  document.querySelectorAll('.html5-video-player').forEach((p, i) => {
    lines.push('Player ' + i + ': ' + String(p.className).replace(/\s+/g, ' ').slice(0, 160) + (isAdPlayer(p) ? '  [WERBUNG]' : ''));
  });
  document.querySelectorAll('video').forEach((v, i) => {
    const chain = []; let e = v.parentElement;
    for (let k = 0; k < 4 && e; k++, e = e.parentElement) chain.push(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 3).join('.') : ''));
    lines.push('Video ' + i + ': ' + (isFinite(v.duration) ? v.currentTime.toFixed(0) + '/' + v.duration.toFixed(0) + 's' : '?') + (v.paused ? ' pausiert' : ' läuft') + (v.muted ? ' stumm' : '') + ' | ' + chain.join(' < '));
  });
  const adEls = [...new Set([...document.querySelectorAll('[class*="ad-"],[class*="-ad"],[id*="ad-"]')].map((e) => e.tagName.toLowerCase() + '.' + String(e.className).trim().split(/\s+/).filter((c) => /(^|-)ads?(-|$)/.test(c)).slice(0, 2).join('.')).filter((x) => !x.endsWith('.')))].slice(0, 14);
  lines.push('Werbe-Elemente: ' + (adEls.join(', ') || 'keine'));
  const box = document.createElement('div');
  box.textContent = lines.join('\n');
  box.style.cssText = 'position:fixed;inset:auto 8px calc(90px + env(safe-area-inset-bottom,0px)) 8px;max-height:60vh;overflow:auto;z-index:2147483647;' +
    'background:rgba(0,0,0,.88);color:#fff;font:12px/1.45 ui-monospace,Menlo,monospace;white-space:pre-wrap;word-break:break-all;padding:12px;border-radius:12px;direction:ltr;text-align:left';
  box.onclick = () => box.remove();
  document.documentElement.appendChild(box);
}
window.__aft = { state, badge, diag };

tick();
// Als Userscript (automatisch) ohne Hinweis, beim Lesezeichen kurz bestätigen
if (typeof GM_info === 'undefined') badge('AdFreeTube aktiv ✓ – ohne Werbung');
})();
