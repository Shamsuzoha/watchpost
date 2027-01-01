import pg from 'pg';
import { config } from './config.js';

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 5 });

/** Runs a query and returns its rows. */
export async function query(text, params) {
  const result = await pool.query(text, params);
  return result.rows;
}

/**
 * Makes the monitors table match monitors.json. Monitors that were removed from the
 * file are switched off, not deleted, so their history stays in the database.
 */
export async function syncMonitors(list) {
  for (const m of list) {
    await query(
      `INSERT INTO monitors (slug, name, url, grp, interval_s, position, active)
       VALUES ($1, $2, $3, $4, $5, $6, true)
       ON CONFLICT (slug) DO UPDATE
         SET name = $2, url = $3, grp = $4, interval_s = $5, position = $6, active = true`,
      [m.slug, m.name, m.url, m.group, m.interval, m.position],
    );
  }
  await query('UPDATE monitors SET active = false WHERE NOT (slug = ANY($1))', [list.map((m) => m.slug)]);
  return query('SELECT id, slug, status, fails FROM monitors WHERE active');
}

/** Saves one check: the raw row, the day's running totals, and the monitor's current state. */
export async function recordCheck(monitorId, check, state) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      'INSERT INTO checks (monitor_id, ok, code, latency_ms, error) VALUES ($1, $2, $3, $4, $5)',
      [monitorId, check.ok, check.code, check.latencyMs, check.error],
    );
    await client.query(
      `INSERT INTO daily (monitor_id, day, total, up, latency_sum)
       VALUES ($1, timezone($2, now())::date, 1, $3, $4)
       ON CONFLICT (monitor_id, day) DO UPDATE
         SET total = daily.total + 1, up = daily.up + $3, latency_sum = daily.latency_sum + $4`,
      [monitorId, config.timezone, check.ok ? 1 : 0, check.ok ? check.latencyMs : 0],
    );
    await client.query(
      'UPDATE monitors SET status = $2, fails = $3, last_checked = now(), last_latency = $4 WHERE id = $1',
      [monitorId, state.status, state.fails, check.latencyMs],
    );
    if (state.event === 'down') {
      await client.query('INSERT INTO incidents (monitor_id, cause) VALUES ($1, $2)', [monitorId, check.error]);
    }
    let closed = null;
    if (state.event === 'up') {
      const res = await client.query(
        `UPDATE incidents SET ended_at = now()
         WHERE monitor_id = $1 AND ended_at IS NULL
         RETURNING started_at, ended_at`,
        [monitorId],
      );
      closed = res.rows[0] || null;
    }
    await client.query('COMMIT');
    return closed;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export function pruneChecks() {
  return query(`DELETE FROM checks WHERE ts < now() - make_interval(days => $1)`, [config.rawRetentionDays]);
}
