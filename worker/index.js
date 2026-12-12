// Cloudflare Worker for prettyscreens.com
// Serves static Astro build via ASSETS binding and records anonymous download/save hits in D1.
// Zero cookies, zero IP addresses, zero User-Agent or personal data stored.

const SLUG_RE = /^[a-z0-9-]{2,120}$/;
const VARIANT_RE = /^[a-z0-9._x:-]{0,40}$/i;
const ALLOWED_EVENTS = new Set(['download', 'save']);
const MAX_BODY_BYTES = 512;

export const UPSERT_HIT_SQL =
  'INSERT INTO events_daily (day, slug, event, variant, count) VALUES (?, ?, ?, ?, 1) ' +
  'ON CONFLICT(day, slug, event, variant) DO UPDATE SET count = count + 1';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

/**
 * Validate and normalize a raw JSON payload for POST /api/hit.
 * @param {string} raw
 * @returns {{ ok: true, slug: string, event: 'download' | 'save', variant: string } | { ok: false, status: number, error: string }}
 */
export function parseHitPayload(raw) {
  if (typeof raw !== 'string' || raw.length === 0) {
    return { ok: false, status: 400, error: 'Empty body' };
  }
  if (raw.length > MAX_BODY_BYTES) {
    return { ok: false, status: 413, error: 'Payload too large' };
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, status: 400, error: 'Expected JSON object' };
  }

  const event = typeof data.event === 'string' ? data.event.trim() : '';
  if (!ALLOWED_EVENTS.has(event)) {
    return { ok: false, status: 400, error: 'Invalid event' };
  }

  const slug = typeof data.slug === 'string' ? data.slug.trim() : '';
  if (!SLUG_RE.test(slug)) {
    return { ok: false, status: 400, error: 'Invalid slug' };
  }

  let variant = '';
  if (data.variant !== undefined && data.variant !== null) {
    if (typeof data.variant !== 'string') {
      return { ok: false, status: 400, error: 'Invalid variant' };
    }
    variant = data.variant.trim().toLowerCase();
    if (!VARIANT_RE.test(variant)) {
      return { ok: false, status: 400, error: 'Invalid variant' };
    }
  }

  return { ok: true, slug, event, variant };
}

/**
 * Format UTC calendar day YYYY-MM-DD.
 * @param {Date} [now]
 */
export function utcDay(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

/**
 * Handle POST /api/hit requests.
 * @param {Request} request
 * @param {{ STATS_DB?: { prepare: (sql: string) => { bind: (...args: unknown[]) => { run: () => Promise<unknown> } } } }} env
 * @param {Date} [now]
 */
export async function handleHitRequest(request, env, now = new Date()) {
  if (request.method !== 'POST') {
    return new Response(null, {
      status: 405,
      headers: { ...NO_STORE_HEADERS, Allow: 'POST' },
    });
  }

  const url = new URL(request.url);
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) {
    return new Response(null, { status: 403, headers: NO_STORE_HEADERS });
  }

  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  const baseType = contentType.split(';')[0].trim();
  if (baseType && baseType !== 'application/json' && baseType !== 'text/plain') {
    return new Response(null, { status: 415, headers: NO_STORE_HEADERS });
  }

  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const len = Number(contentLengthHeader);
    if (Number.isFinite(len) && len > MAX_BODY_BYTES) {
      return new Response(null, { status: 413, headers: NO_STORE_HEADERS });
    }
  }

  let raw = '';
  try {
    raw = await request.text();
  } catch {
    return new Response(null, { status: 400, headers: NO_STORE_HEADERS });
  }

  const parsed = parseHitPayload(raw);
  if (!parsed.ok) {
    return new Response(null, { status: parsed.status, headers: NO_STORE_HEADERS });
  }

  if (!env?.STATS_DB) {
    return new Response(null, { status: 503, headers: NO_STORE_HEADERS });
  }

  try {
    const day = utcDay(now);
    await env.STATS_DB.prepare(UPSERT_HIT_SQL)
      .bind(day, parsed.slug, parsed.event, parsed.variant)
      .run();
    return new Response(null, { status: 204, headers: NO_STORE_HEADERS });
  } catch {
    return new Response(null, { status: 500, headers: NO_STORE_HEADERS });
  }
}

export default {
  /**
   * @param {Request} request
   * @param {{ ASSETS?: { fetch: (req: Request) => Promise<Response> }, STATS_DB?: any }} env
   */
  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/hit' || pathname === '/api/hit/') {
      return handleHitRequest(request, env);
    }

    // Never expose any other /api/* endpoints publicly
    if (pathname.startsWith('/api/')) {
      return new Response(null, { status: 404, headers: NO_STORE_HEADERS });
    }

    if (env?.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not Found', { status: 404 });
  },
};
