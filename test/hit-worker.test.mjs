import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { UPSERT_HIT_SQL, handleHitRequest, parseHitPayload } from '../worker/index.js';

function createMockDb() {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async run() {
              calls.push({ sql, params });
              return { success: true };
            },
          };
        },
      };
    },
  };
}

test('parseHitPayload accepts valid download and save payloads', () => {
  const dl = parseHitPayload(JSON.stringify({ slug: 'alpine-cabin-4k', event: 'download', variant: '3840x2160' }));
  assert.deepEqual(dl, { ok: true, slug: 'alpine-cabin-4k', event: 'download', variant: '3840x2160' });

  const crop = parseHitPayload(JSON.stringify({ slug: 'alpine-cabin-4k', event: 'download', variant: 'crop:1290x2796' }));
  assert.deepEqual(crop, { ok: true, slug: 'alpine-cabin-4k', event: 'download', variant: 'crop:1290x2796' });

  const save = parseHitPayload(JSON.stringify({ slug: 'alpine-cabin-4k', event: 'save' }));
  assert.deepEqual(save, { ok: true, slug: 'alpine-cabin-4k', event: 'save', variant: '' });
});

test('parseHitPayload rejects invalid events, slugs, variants, and oversized payloads', () => {
  assert.equal(parseHitPayload('').status, 400);
  assert.equal(parseHitPayload('not-json').status, 400);
  assert.equal(parseHitPayload('[]').status, 400);
  assert.equal(parseHitPayload(JSON.stringify({ slug: 'alpine-cabin-4k', event: 'view' })).status, 400);
  assert.equal(parseHitPayload(JSON.stringify({ slug: 'UPPER_CASE', event: 'download' })).status, 400);
  assert.equal(parseHitPayload(JSON.stringify({ slug: 'a', event: 'download' })).status, 400);
  assert.equal(parseHitPayload(JSON.stringify({ slug: 'alpine-cabin-4k', event: 'download', variant: 'bad variant!' })).status, 400);
  assert.equal(parseHitPayload(JSON.stringify({ slug: 'alpine-cabin-4k', event: 'download', variant: 'x'.repeat(41) })).status, 400);
  assert.equal(parseHitPayload('{"slug":"' + 'a'.repeat(600) + '","event":"save"}').status, 413);
});

test('handleHitRequest records atomic UTC daily upsert for application/json and text/plain', async () => {
  const db = createMockDb();
  const fixedNow = new Date('2026-12-12T18:30:00Z');

  const reqJson = new Request('https://prettyscreens.com/api/hit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://prettyscreens.com' },
    body: JSON.stringify({ slug: 'quiet-lake-4k', event: 'download', variant: '3840x2160' }),
  });
  const res1 = await handleHitRequest(reqJson, { STATS_DB: db }, fixedNow);
  assert.equal(res1.status, 204);
  assert.equal(res1.headers.get('cache-control'), 'no-store');

  const reqBeaconText = new Request('https://prettyscreens.com/api/hit', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: JSON.stringify({ slug: 'quiet-lake-4k', event: 'save' }),
  });
  const res2 = await handleHitRequest(reqBeaconText, { STATS_DB: db }, fixedNow);
  assert.equal(res2.status, 204);

  assert.equal(db.calls.length, 2);
  assert.equal(db.calls[0].sql, UPSERT_HIT_SQL);
  assert.deepEqual(db.calls[0].params, ['2026-12-12', 'quiet-lake-4k', 'download', '3840x2160']);
  assert.deepEqual(db.calls[1].params, ['2026-12-12', 'quiet-lake-4k', 'save', '']);
});

test('worker guards methods, cross-origin POSTs, unknown /api/ routes, and falls back to ASSETS', async () => {
  const db = createMockDb();
  let assetFetched = false;
  const env = {
    STATS_DB: db,
    ASSETS: {
      async fetch(req) {
        assetFetched = true;
        return new Response(`asset:${new URL(req.url).pathname}`, { status: 200 });
      },
    },
  };

  const getHit = await worker.fetch(new Request('https://prettyscreens.com/api/hit', { method: 'GET' }), env);
  assert.equal(getHit.status, 405);

  const crossOrigin = await worker.fetch(
    new Request('https://prettyscreens.com/api/hit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ slug: 'quiet-lake-4k', event: 'save' }),
    }),
    env,
  );
  assert.equal(crossOrigin.status, 403);

  const unknownApi = await worker.fetch(new Request('https://prettyscreens.com/api/stats', { method: 'GET' }), env);
  assert.equal(unknownApi.status, 404);

  const staticPage = await worker.fetch(new Request('https://prettyscreens.com/wallpaper/quiet-lake-4k/'), env);
  assert.equal(staticPage.status, 200);
  assert.equal(assetFetched, true);
  assert.equal(await staticPage.text(), 'asset:/wallpaper/quiet-lake-4k/');
  assert.equal(db.calls.length, 0);
});
