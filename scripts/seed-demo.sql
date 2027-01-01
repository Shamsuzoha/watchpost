-- DEMO DATA ONLY. Fills 90 days of invented history so the page can be screenshotted
-- or shown locally without waiting three months. Never run this on a public instance:
-- a status page with made-up uptime is worse than an empty one.
--
--   docker compose exec -T db psql -U watchpost -d watchpost < scripts/seed-demo.sql

SELECT setseed(0.42);

DELETE FROM incidents;
DELETE FROM checks;
DELETE FROM daily WHERE day < timezone('Asia/Dhaka', now())::date;

INSERT INTO daily (monitor_id, day, total, up, latency_sum)
SELECT m.id,
       d::date,
       t.total,
       t.total - t.failed,
       (t.total - t.failed) * (180 + (m.id * 60) + (random() * 80)::int)
FROM monitors m
CROSS JOIN generate_series(timezone('Asia/Dhaka', now())::date - 89, timezone('Asia/Dhaka', now())::date - 1, interval '1 day') AS d
CROSS JOIN LATERAL (
  SELECT (86400 / m.interval_s) AS total,
         CASE
           -- two rough days and a few blips, different for each monitor
           WHEN (timezone('Asia/Dhaka', now())::date - d::date) = 61 AND m.position = 1 THEN 96
           WHEN (timezone('Asia/Dhaka', now())::date - d::date) = 23 AND m.position = 0 THEN 31
           WHEN (timezone('Asia/Dhaka', now())::date - d::date) = 23 AND m.position = 2 THEN 12
           WHEN (timezone('Asia/Dhaka', now())::date - d::date) = 8  AND m.position = 1 THEN 4
           WHEN random() < 0.03 THEN 1 + (random() * 3)::int
           ELSE 0
         END AS failed
) AS t;

INSERT INTO incidents (monitor_id, started_at, ended_at, cause)
SELECT id, now() - interval '61 days 4 hours', now() - interval '61 days 52 minutes', 'HTTP 502' FROM monitors WHERE position = 1
UNION ALL
SELECT id, now() - interval '23 days 9 hours', now() - interval '23 days 8 hours 29 minutes', 'Timed out' FROM monitors WHERE position = 0
UNION ALL
SELECT id, now() - interval '23 days 9 hours', now() - interval '23 days 8 hours 36 minutes', 'Timed out' FROM monitors WHERE position = 2
UNION ALL
SELECT id, now() - interval '8 days 2 hours', now() - interval '8 days 1 hour 52 minutes', 'Connection reset' FROM monitors WHERE position = 1;

-- A day of response times for the sparklines.
INSERT INTO checks (monitor_id, ts, ok, code, latency_ms)
SELECT m.id, ts, true, 200,
       (170 + m.id * 55 + 60 * sin(extract(epoch FROM ts) / 9000.0) + random() * 70)::int
FROM monitors m
CROSS JOIN generate_series(now() - interval '24 hours', now() - interval '10 minutes', interval '10 minutes') AS ts;
