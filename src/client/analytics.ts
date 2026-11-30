const visitorKey = 'shuttle-analytics-visitor';
const sessionKey = 'shuttle-analytics-session';
const visitorMaxAge = 90 * 24 * 60 * 60 * 1000;

function id(key: string) {
  let value = localStorage.getItem(key);
  if (!value) {
    value = crypto.randomUUID();
    localStorage.setItem(key, value);
  }
  return value;
}

let visitorId = localStorage.getItem(visitorKey);
const visitorCreatedAtKey = `${visitorKey}-created-at`;
const visitorCreatedAt = Number(localStorage.getItem(visitorCreatedAtKey));
if (!visitorId || !visitorCreatedAt || Date.now() - visitorCreatedAt > visitorMaxAge) {
  visitorId = crypto.randomUUID();
  localStorage.setItem(visitorKey, visitorId);
  localStorage.setItem(visitorCreatedAtKey, String(Date.now()));
}
const sessionId = (() => {
  let value = sessionStorage.getItem(sessionKey);
  if (!value) {
    value = crypto.randomUUID();
    sessionStorage.setItem(sessionKey, value);
  }
  return value;
})();

export function trackAnalytics(event: string, details: { durationMs?: number; direction?: string; rideId?: string } = {}) {
  const body = JSON.stringify({ event, visitorId, sessionId, ...details });
  if (navigator.sendBeacon?.('/api/analytics', new Blob([body], { type: 'application/json' }))) return;
  void fetch('/api/analytics', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true });
}

const pageStartedAt = performance.now();
let pageExitSent = false;
trackAnalytics('page_view');
window.addEventListener('pagehide', () => {
  if (pageExitSent) return;
  pageExitSent = true;
  trackAnalytics('page_exit', { durationMs: Math.min(86_400_000, Math.round(performance.now() - pageStartedAt)) });
});
