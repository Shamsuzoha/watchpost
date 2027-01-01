import { config } from './config.js';
import { recordCheck, pruneChecks } from './db.js';
import { nextState, describeError } from './state.js';
import { sendAlert } from './alerts.js';

/** Requests one URL and reports whether it passed, how long it took and why it failed. */
export async function probe(monitor) {
  const started = performance.now();
  try {
    const res = await fetch(monitor.url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(config.timeoutMs),
      headers: { 'user-agent': 'Watchpost/1.0 (uptime check)' },
    });
    let ok = res.status >= 200 && res.status < 400;
    let error = ok ? null : `HTTP ${res.status}`;
    if (ok && monitor.contains) {
      const body = await res.text();
      if (!body.includes(monitor.contains)) {
        ok = false;
        error = 'Expected text missing';
      }
    } else {
      // Drop the body so the connection can be reused.
      await res.body?.cancel();
    }
    return { ok, code: res.status, latencyMs: Math.round(performance.now() - started), error };
  } catch (err) {
    return { ok: false, code: null, latencyMs: Math.round(performance.now() - started), error: describeError(err) };
  }
}

/**
 * Starts one loop per monitor. Each loop waits for its own check to finish before it
 * schedules the next, so a slow site can never pile up overlapping requests.
 *
 * @param {Array} monitors  entries from monitors.json, each with the `id`, `status` and `fails` from the database
 * @returns {() => void} stop function
 */
export function startChecker(monitors) {
  const timers = new Set();
  let stopped = false;

  const later = (fn, ms) => {
    const t = setTimeout(() => {
      timers.delete(t);
      fn();
    }, ms);
    timers.add(t);
  };

  const run = async (monitor) => {
    if (stopped) return;
    try {
      const check = await probe(monitor);
      const state = nextState(monitor, check.ok, config.failThreshold);
      const closed = await recordCheck(monitor.id, check, state);
      monitor.status = state.status;
      monitor.fails = state.fails;
      if (state.event === 'down') await sendAlert(monitor, 'down', { reason: check.error });
      if (state.event === 'up') {
        const downMs = closed ? new Date(closed.ended_at) - new Date(closed.started_at) : 0;
        await sendAlert(monitor, 'up', { downMs });
      }
    } catch (err) {
      console.error(`check for ${monitor.slug} failed:`, err.message);
    }
    later(() => run(monitor), monitor.interval * 1000);
  };

  // Spread the first checks over a few seconds so they do not all fire at once.
  monitors.forEach((monitor, i) => later(() => run(monitor), 500 + i * 700));

  const prune = setInterval(() => {
    pruneChecks().catch((err) => console.error('prune failed:', err.message));
  }, 60 * 60 * 1000);

  return () => {
    stopped = true;
    clearInterval(prune);
    timers.forEach(clearTimeout);
  };
}
