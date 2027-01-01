import express from 'express';
import { config, loadMonitors } from './config.js';
import { pool, query, syncMonitors } from './db.js';
import { startChecker } from './checker.js';
import { uptimePercent, overallStatus } from './state.js';

const DAYS = 90;

/** Everything the status page needs, in one response. */
async function buildStatus() {
  const [monitors, days, latency, incidents] = await Promise.all([
    query(`SELECT id, slug, name, grp, status, last_checked, last_latency
           FROM monitors WHERE active ORDER BY position`),
    query(
      `SELECT monitor_id, to_char(day, 'YYYY-MM-DD') AS day, total, up,
              timezone($1, now())::date - day AS age
       FROM daily
       WHERE day > timezone($1, now())::date - $2::int
       ORDER BY day`,
      [config.timezone, DAYS],
    ),
    // Last 24 hours of response times, averaged into half-hour buckets for the sparkline.
    query(
      `SELECT monitor_id,
              floor(extract(epoch FROM ts) / 1800) * 1800 AS bucket,
              round(avg(latency_ms)) AS ms
       FROM checks
       WHERE ok AND ts > now() - interval '24 hours'
       GROUP BY monitor_id, bucket
       ORDER BY bucket`,
    ),
    query(
      `SELECT i.id, m.name, i.started_at, i.ended_at, i.cause
       FROM incidents i JOIN monitors m ON m.id = i.monitor_id
       WHERE m.active
       ORDER BY i.started_at DESC
       LIMIT 12`,
    ),
  ]);

  const result = monitors.map((m) => {
    const mine = days.filter((d) => d.monitor_id === m.id);
    // `age` is how many days ago the row is (0 = today), so gaps in the data do not
    // stretch a 7-day window further back than 7 days.
    const window = (n) => {
      const slice = mine.filter((d) => d.age < n);
      const up = slice.reduce((sum, d) => sum + d.up, 0);
      const total = slice.reduce((sum, d) => sum + d.total, 0);
      return uptimePercent(up, total);
    };
    return {
      slug: m.slug,
      name: m.name,
      group: m.grp,
      status: m.status,
      lastChecked: m.last_checked,
      latencyMs: m.last_latency,
      uptime: { d7: window(7), d30: window(30), d90: window(DAYS) },
      days: mine.map((d) => ({ day: d.day, total: d.total, up: d.up })),
      latency: latency.filter((l) => l.monitor_id === m.id).map((l) => [Number(l.bucket), Number(l.ms)]),
    };
  });

  return {
    title: config.pageTitle,
    note: config.pageNote,
    generatedAt: new Date().toISOString(),
    timezone: config.timezone,
    overall: overallStatus(result.map((m) => m.status)),
    monitors: result,
    incidents: incidents.map((i) => ({
      id: i.id,
      name: i.name,
      startedAt: i.started_at,
      endedAt: i.ended_at,
      cause: i.cause,
    })),
  };
}

const app = express();
app.disable('x-powered-by');

app.get('/healthz', async (_req, res) => {
  try {
    await query('SELECT 1');
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

app.get('/api/status', async (_req, res) => {
  try {
    // Short cache: nginx and browsers may reuse a response for a few seconds.
    res.set('Cache-Control', 'public, max-age=10');
    res.json(await buildStatus());
  } catch (err) {
    console.error('status failed:', err.message);
    res.status(500).json({ error: 'Could not load status' });
  }
});

const list = loadMonitors();
const rows = await syncMonitors(list);
const monitors = list.map((m) => ({ ...m, ...rows.find((r) => r.slug === m.slug) }));
const stopChecker = startChecker(monitors);

const server = app.listen(config.port, () => {
  console.log(`watchpost: ${monitors.length} monitors, listening on ${config.port}`);
});

// Docker sends SIGTERM on stop and during a redeploy. Finish open requests, then exit.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    stopChecker();
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  });
}
