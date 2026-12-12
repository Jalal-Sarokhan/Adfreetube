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
if (window.__aft) { window.__aft.badge('AdFreeTube ist schon aktiv ✓'); return; }

const state = { skipped: 0 };

/* ---------- 1. Werbung im Player sofort beenden ----------
 * (Werbe-Daten zu löschen geht nicht mehr: dann wartet YouTubes Player ewig und startet nicht.) */
let mutedByUs = false;
setInterval(() => {
  const player = document.querySelector('.html5-video-player');
  const v = document.querySelector('video');
  const adOn = player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting'));
  if (adOn && v) {
    if (!v.muted) { v.muted = true; mutedByUs = true; }
    if (isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration - 0.2) { v.currentTime = v.duration - 0.1; state.skipped++; }
    v.playbackRate = 16;
  } else if (v && mutedByUs) {
    v.muted = false; mutedByUs = false;
    if (v.playbackRate === 16) v.playbackRate = 1;
  }
  document.querySelectorAll('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, .ytp-ad-skip-button-container button')
    .forEach((b) => { try { b.click(); } catch {} });
}, 250);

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
  .html5-video-player.ad-showing video, .html5-video-player.ad-interrupting video { opacity: 0 !important; }`;
(document.head || document.documentElement).appendChild(css);

/* ---------- 3. Hintergrund-Wiedergabe erlauben ---------- */
try {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  Object.defineProperty(document, 'webkitHidden', { configurable: true, get: () => false });
  Object.defineProperty(document, 'webkitVisibilityState', { configurable: true, get: () => 'visible' });
} catch {}
for (const ev of ['visibilitychange', 'webkitvisibilitychange']) {
  document.addEventListener(ev, (e) => e.stopImmediatePropagation(), true);
  window.addEventListener(ev, (e) => e.stopImmediatePropagation(), true);
}

/* ---------- Anzeige: kurz bestätigen, dass es läuft ---------- */
function badge(text) {
  const b = document.createElement('div');
  b.textContent = text;
  b.style.cssText = 'position:fixed;left:50%;top:calc(12px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:2147483647;' +
    'background:#ff5c5c;color:#fff;font:600 15px system-ui,-apple-system,sans-serif;padding:10px 16px;border-radius:999px;box-shadow:0 4px 16px rgba(0,0,0,.35);direction:ltr';
  document.documentElement.appendChild(b);
  setTimeout(() => b.remove(), 2500);
}
window.__aft = { state, badge };

// War beim Antippen schon ein Video mit Werbung offen? Dann neu starten, damit es ohne Werbung lädt.
const player = document.querySelector('.html5-video-player');
if (player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting'))) {
  const v = document.querySelector('video');
  if (v) { v.muted = true; mutedByUs = true; }
}
badge('AdFreeTube aktiv ✓ – ohne Werbung');
})();
