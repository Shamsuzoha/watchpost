// Pure logic, kept free of the database and the network so it can be unit tested.

/**
 * Decides a monitor's next status from its previous one and the latest check.
 *
 * @param {{status: string, fails: number}} prev  status is 'up', 'down' or 'unknown'
 * @param {boolean} ok        did the latest check pass
 * @param {number} threshold  failed checks in a row before a monitor counts as down
 * @returns {{status: string, fails: number, event: 'down'|'up'|null}}
 */
export function nextState(prev, ok, threshold = 2) {
  if (ok) {
    return { status: 'up', fails: 0, event: prev.status === 'down' ? 'up' : null };
  }
  const fails = prev.fails + 1;
  if (prev.status === 'down') return { status: 'down', fails, event: null };
  if (fails >= threshold) return { status: 'down', fails, event: 'down' };
  // Failing, but not for long enough yet. Keep the old status so the page does not flicker.
  return { status: prev.status, fails, event: null };
}

/** Uptime as a percentage with two decimals, or null when there is no data yet. */
export function uptimePercent(up, total) {
  if (!total) return null;
  return Math.floor((up / total) * 10000) / 100;
}

/** Overall banner state for a list of monitor statuses. */
export function overallStatus(statuses) {
  const known = statuses.filter((s) => s !== 'unknown');
  if (!known.length) return 'unknown';
  const down = known.filter((s) => s === 'down').length;
  if (down === 0) return 'up';
  return down === known.length ? 'down' : 'degraded';
}

/** "3 m", "2 h 5 m", "1 d 4 h". Used in alerts and the incident log. */
export function formatDuration(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ${minutes % 60} m`;
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

/** Turns a fetch failure into a short reason a person can read on the status page. */
export function describeError(err) {
  const code = err?.cause?.code || err?.code || '';
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return 'Timed out';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'DNS lookup failed';
  if (code === 'ECONNREFUSED') return 'Connection refused';
  if (code === 'ECONNRESET') return 'Connection reset';
  if (/CERT|SSL|TLS/i.test(code)) return 'TLS certificate problem';
  return 'Request failed';
}
