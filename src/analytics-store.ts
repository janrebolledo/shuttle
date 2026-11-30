import { DurableObject } from 'cloudflare:workers';

const EVENTS = new Set(['page_view', 'page_exit', 'location_sharing_enabled', 'ride_started', 'ride_ended', 'alert_reported']);
const DIRECTIONS = new Set(['to-current', 'to-ssb']);
const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

type AnalyticsEvent = {
  event: string;
  visitorId: string;
  sessionId: string;
  durationMs?: number;
  direction?: string;
  rideId?: string;
};

export class AnalyticsStore extends DurableObject<Env> {
  async fetch(request: Request) {
    if (request.method === 'GET' && new URL(request.url).pathname === '/summary') {
      const days = Number(new URL(request.url).searchParams.get('days'));
      if (![7, 30, 90].includes(days)) return Response.json({ error: 'Invalid period' }, { status: 400 });
      return this.summary(days);
    }
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: 'Invalid JSON' }, { status: 400 });
    }
    if (!isAnalyticsEvent(body)) return Response.json({ error: 'Invalid analytics event' }, { status: 400 });

    const now = Date.now();
    this.ensureSchema();
    const db = this.ctx.storage.sql;
    db.exec('DELETE FROM analytics_events WHERE created_at < ?', now - RETENTION_MS);
    db.exec(
      'INSERT INTO analytics_events (event, visitor_id, session_id, ride_id, direction, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      body.event, body.visitorId, body.sessionId, body.rideId ?? null, body.direction ?? null,
      body.durationMs ?? null, now,
    );
    return new Response(null, { status: 202 });
  }

  private ensureSchema() {
    const db = this.ctx.storage.sql;
    db.exec(`
      CREATE TABLE IF NOT EXISTS analytics_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event TEXT NOT NULL,
        visitor_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        ride_id TEXT,
        direction TEXT,
        duration_ms INTEGER,
        created_at INTEGER NOT NULL
      )
    `);
    db.exec('CREATE INDEX IF NOT EXISTS analytics_event_time ON analytics_events (event, created_at)');
    db.exec('CREATE INDEX IF NOT EXISTS analytics_visitor_time ON analytics_events (visitor_id, created_at)');
  }

  private summary(days: number) {
    this.ensureSchema();
    const db = this.ctx.storage.sql;
    const since = Date.now() - days * 24 * 60 * 60 * 1000;
    const totals = db.exec<{
      visits: number | null; uniqueVisitors: number; sessions: number;
      avgDwellMs: number | null; avgRideMs: number | null; rides: number | null; ridesEnded: number | null;
      sharingStarts: number | null; alerts: number | null;
    }>(`SELECT
      SUM(CASE WHEN event = 'page_view' THEN 1 ELSE 0 END) AS visits,
      COUNT(DISTINCT CASE WHEN event = 'page_view' THEN visitor_id END) AS uniqueVisitors,
      COUNT(DISTINCT CASE WHEN event = 'page_view' THEN session_id END) AS sessions,
      (SELECT AVG(duration_ms) FROM analytics_events WHERE event = 'page_exit' AND created_at >= ? AND duration_ms IS NOT NULL) AS avgDwellMs,
      (SELECT AVG(duration_ms) FROM analytics_events WHERE event = 'ride_ended' AND created_at >= ? AND duration_ms IS NOT NULL) AS avgRideMs,
      SUM(CASE WHEN event = 'ride_started' THEN 1 ELSE 0 END) AS rides,
      SUM(CASE WHEN event = 'ride_ended' THEN 1 ELSE 0 END) AS ridesEnded,
      SUM(CASE WHEN event = 'location_sharing_enabled' THEN 1 ELSE 0 END) AS sharingStarts,
      SUM(CASE WHEN event = 'alert_reported' THEN 1 ELSE 0 END) AS alerts
      FROM analytics_events WHERE created_at >= ?`, since, since, since).one();
    const directions = db.exec<{ direction: string; count: number }>(
      "SELECT direction, COUNT(*) AS count FROM analytics_events WHERE event = 'ride_started' AND created_at >= ? GROUP BY direction",
      since,
    ).toArray();
    const daily = db.exec<{ day: string; visits: number; uniqueVisitors: number; rides: number }>(`SELECT
      strftime('%Y-%m-%d', created_at / 1000, 'unixepoch') AS day,
      SUM(CASE WHEN event = 'page_view' THEN 1 ELSE 0 END) AS visits,
      COUNT(DISTINCT CASE WHEN event = 'page_view' THEN visitor_id END) AS uniqueVisitors,
      SUM(CASE WHEN event = 'ride_started' THEN 1 ELSE 0 END) AS rides
      FROM analytics_events WHERE created_at >= ? GROUP BY day ORDER BY day`, since).toArray();

    return Response.json({
      days,
      generatedAt: Date.now(),
      totals: {
        visits: totals.visits ?? 0,
        uniqueVisitors: totals.uniqueVisitors,
        sessions: totals.sessions,
        avgDwellMs: totals.avgDwellMs ?? 0,
        avgRideMs: totals.avgRideMs ?? 0,
        rides: totals.rides ?? 0,
        ridesEnded: totals.ridesEnded ?? 0,
        sharingStarts: totals.sharingStarts ?? 0,
        alerts: totals.alerts ?? 0,
      },
      directions: {
        toCurrent: directions.find(({ direction }) => direction === 'to-current')?.count ?? 0,
        toSsb: directions.find(({ direction }) => direction === 'to-ssb')?.count ?? 0,
      },
      daily,
    });
  }
}

function isAnalyticsEvent(value: unknown): value is AnalyticsEvent {
  if (!value || typeof value !== 'object') return false;
  const event = value as Record<string, unknown>;
  return typeof event.event === 'string' && EVENTS.has(event.event) &&
    typeof event.visitorId === 'string' && /^[0-9a-f-]{36}$/i.test(event.visitorId) &&
    typeof event.sessionId === 'string' && /^[0-9a-f-]{36}$/i.test(event.sessionId) &&
    (event.durationMs === undefined || typeof event.durationMs === 'number' && Number.isInteger(event.durationMs) && event.durationMs >= 0 && event.durationMs <= 86_400_000) &&
    (event.direction === undefined || typeof event.direction === 'string' && DIRECTIONS.has(event.direction)) &&
    (event.rideId === undefined || typeof event.rideId === 'string' && /^[0-9a-f-]{36}$/i.test(event.rideId));
}
