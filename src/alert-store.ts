import { DurableObject } from 'cloudflare:workers';

const alertTypes = new Set(['driver-on-break', 'reduced-service', 'traffic', 'other']);

export class AlertStore extends DurableObject<Env> {
  async fetch(request: Request) {
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: 'Invalid JSON' }, { status: 400 });
    }
    if (!body || typeof body !== 'object' || !('alert' in body) || typeof body.alert !== 'string' || !alertTypes.has(body.alert)) {
      return Response.json({ error: 'Invalid alert' }, { status: 400 });
    }

    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        alert TEXT NOT NULL CHECK (alert IN ('driver-on-break', 'reduced-service', 'traffic', 'other')),
        created_at INTEGER NOT NULL
      )
    `);
    this.ctx.storage.sql.exec('INSERT INTO alerts (alert, created_at) VALUES (?, ?)', body.alert, Date.now());
    return new Response(null, { status: 204 });
  }
}
