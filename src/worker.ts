import { Hono } from 'hono';

export { ShuttleState } from './shuttle-state';
export { AlertStore } from './alert-store';
export { AnalyticsStore } from './analytics-store';

const app = new Hono<{ Bindings: Env }>();
const alertTypes = new Set(['driver-on-break', 'reduced-service', 'traffic', 'other']);

// Browser tokens are intentionally delivered to MapKit, never signing keys.
app.get('/api/mapkit-token', (c) => {
  c.header('Cache-Control', 'no-store');
  const token = c.env.APPLE_MAPKIT_TOKEN?.trim();
  return c.json({ token: token || null });
});

app.get('/analytics', (c) => c.env.ASSETS.fetch(new Request(new URL('/analytics.html', c.req.url))));

app.post('/api/alerts', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON' }, 400);
  }

  if (!body || typeof body !== 'object' || !('alert' in body) || typeof body.alert !== 'string' || !alertTypes.has(body.alert)) {
    return c.json({ error: 'Invalid alert' }, 400);
  }

  const id = c.env.ALERTS.idFromName('service-alerts');
  const response = await c.env.ALERTS.get(id).fetch('https://alerts/insert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ alert: body.alert }),
  });
  if (!response.ok) return c.json({ error: 'Could not save alert' }, 503);
  return c.body(null, 202);
});

app.post('/api/analytics', async (c) => {
  const id = c.env.ANALYTICS.idFromName('site-analytics');
  const response = await c.env.ANALYTICS.get(id).fetch('https://analytics/event', c.req.raw);
  return new Response(response.body, { status: response.status, headers: response.headers });
});

app.get('/api/analytics/summary', async (c) => {
  const expectedHash = c.env.ANALYTICS_ADMIN_TOKEN_SHA256?.trim().toLowerCase();
  if (!expectedHash) return c.json({ error: 'Analytics access is not configured' }, 503);
  const token = c.req.header('Authorization')?.replace(/^Bearer /, '');
  if (!token || !/^[0-9a-f]{64}$/i.test(token)) {
    c.header('WWW-Authenticate', 'Bearer');
    return c.json({ error: 'Unauthorized' }, 401);
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const suppliedHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  if (suppliedHash !== expectedHash) {
    c.header('WWW-Authenticate', 'Bearer');
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const days = c.req.query('days') ?? '30';
  const id = c.env.ANALYTICS.idFromName('site-analytics');
  const response = await c.env.ANALYTICS.get(id).fetch(`https://analytics/summary?days=${encodeURIComponent(days)}`);
  response.headers.set('Cache-Control', 'no-store');
  return new Response(response.body, { status: response.status, headers: response.headers });
});

// One Durable Object coordinates the single shuttle's temporary shared estimate.
app.get('/ws', (c) => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') {
    return c.text('WebSocket upgrade required', 426);
  }
  const id = c.env.SHUTTLE.idFromName('single-shuttle');
  return c.env.SHUTTLE.get(id).fetch(c.req.raw);
});

app.notFound((c) => c.json({ error: 'Not found' }, 404));
export default app;
