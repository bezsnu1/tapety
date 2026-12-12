-- Anonymous daily download & save counters for prettyscreens.com (Cloudflare D1)
-- No cookies, no IP addresses, no User-Agent, no personal data.

CREATE TABLE IF NOT EXISTS events_daily (
  day TEXT NOT NULL,
  slug TEXT NOT NULL,
  event TEXT NOT NULL,
  variant TEXT NOT NULL DEFAULT '',
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, slug, event, variant)
);

CREATE INDEX IF NOT EXISTS idx_events_daily_event_day
  ON events_daily (event, day);

CREATE INDEX IF NOT EXISTS idx_events_daily_slug
  ON events_daily (slug, event);
