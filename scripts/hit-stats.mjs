#!/usr/bin/env node
// Query anonymous download & save statistics from Cloudflare D1 (prettyscreens-stats).
// Usage:
//   npm run stats:hits
//   npm run stats:hits -- --days 7 --limit 15
//   npm run stats:hits -- --all
//   npm run stats:hits -- --slug alpine-winter-cabin-twilight-snow-4k

import { spawnSync } from 'node:child_process';

const DB_NAME = 'prettyscreens-stats';
const args = process.argv.slice(2);

let days = 30;
let allTime = false;
let limit = 20;
let slugFilter = '';

for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--all') {
    allTime = true;
  } else if (a === '--days' && args[i + 1]) {
    days = Math.max(1, Math.min(3650, Number(args[++i]) || 30));
  } else if (a === '--limit' && args[i + 1]) {
    limit = Math.max(1, Math.min(200, Number(args[++i]) || 20));
  } else if (a === '--slug' && args[i + 1]) {
    slugFilter = args[++i].trim();
  }
}

if (slugFilter && !/^[a-z0-9-]{2,120}$/.test(slugFilter)) {
  console.error('Invalid --slug value (expected lowercase letters, digits, hyphens).');
  process.exit(1);
}

const cutoffDate = new Date(Date.now() - (days - 1) * 86400 * 1000).toISOString().slice(0, 10);
const whereDay = allTime ? '1=1' : `day >= '${cutoffDate}'`;
const periodLabel = allTime ? 'all time' : `last ${days} days (since ${cutoffDate} UTC)`;

function runD1(sql) {
  const cmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const res = spawnSync(cmd, ['wrangler', 'd1', 'execute', DB_NAME, '--remote', '--json', '--command', sql], {
    encoding: 'utf8',
    shell: false,
  });
  if (res.error || res.status !== 0) {
    const errText = (res.stderr || res.stdout || res.error?.message || '').trim();
    throw new Error(errText || 'wrangler d1 execute failed');
  }
  const parsed = JSON.parse(res.stdout);
  return parsed?.[0]?.results || [];
}

function printTable(title, rows, cols) {
  console.log(`\n=== ${title} ===`);
  if (!rows.length) {
    console.log('  (no data)');
    return;
  }
  const widths = cols.map((c) => Math.max(c.label.length, ...rows.map((r) => String(r[c.key] ?? '').length)));
  const header = cols.map((c, idx) => c.label.padEnd(widths[idx])).join('  ');
  console.log(`  ${header}`);
  console.log(`  ${widths.map((w) => '-'.repeat(w)).join('  ')}`);
  for (const r of rows) {
    console.log(`  ${cols.map((c, idx) => String(r[c.key] ?? '').padEnd(widths[idx])).join('  ')}`);
  }
}

try {
  console.log(`PrettyScreens D1 Stats (${DB_NAME}) — ${periodLabel}`);

  if (slugFilter) {
    const rows = runD1(
      `SELECT day, event, variant, count FROM events_daily WHERE slug = '${slugFilter}' AND ${whereDay} ORDER BY day DESC, event ASC, count DESC LIMIT ${limit};`,
    );
    printTable(`Activity for ${slugFilter}`, rows, [
      { key: 'day', label: 'Day (UTC)' },
      { key: 'event', label: 'Event' },
      { key: 'variant', label: 'Variant' },
      { key: 'count', label: 'Count' },
    ]);
  } else {
    const totals = runD1(
      `SELECT day, SUM(CASE WHEN event='download' THEN count ELSE 0 END) AS downloads, SUM(CASE WHEN event='save' THEN count ELSE 0 END) AS saves FROM events_daily WHERE ${whereDay} GROUP BY day ORDER BY day DESC LIMIT 14;`,
    );
    const topDownloads = runD1(
      `SELECT slug, SUM(count) AS total FROM events_daily WHERE event='download' AND ${whereDay} GROUP BY slug ORDER BY total DESC LIMIT ${limit};`,
    );
    const topSaves = runD1(
      `SELECT slug, SUM(count) AS total FROM events_daily WHERE event='save' AND ${whereDay} GROUP BY slug ORDER BY total DESC LIMIT ${limit};`,
    );

    printTable('Daily totals (last 14 active days)', totals, [
      { key: 'day', label: 'Day (UTC)' },
      { key: 'downloads', label: 'Downloads' },
      { key: 'saves', label: 'Saves' },
    ]);
    printTable(`Top ${limit} downloads`, topDownloads, [
      { key: 'slug', label: 'Wallpaper slug' },
      { key: 'total', label: 'Downloads' },
    ]);
    printTable(`Top ${limit} saves`, topSaves, [
      { key: 'slug', label: 'Wallpaper slug' },
      { key: 'total', label: 'Saves' },
    ]);
  }
} catch (err) {
  console.error('\nCould not query Cloudflare D1 via Wrangler:', err.message);
  console.error('\nRun `npx wrangler login` (or set CLOUDFLARE_API_TOKEN), or paste these queries in Cloudflare Dashboard -> D1 -> prettyscreens-stats -> Console:');
  console.error("  -- Top downloads (last 30 days):");
  console.error("  SELECT slug, SUM(count) AS downloads FROM events_daily WHERE event = 'download' AND day >= date('now', '-29 days') GROUP BY slug ORDER BY downloads DESC LIMIT 20;");
  console.error("  -- Top saves (last 30 days):");
  console.error("  SELECT slug, SUM(count) AS saves FROM events_daily WHERE event = 'save' AND day >= date('now', '-29 days') GROUP BY slug ORDER BY saves DESC LIMIT 20;");
  process.exit(1);
}
