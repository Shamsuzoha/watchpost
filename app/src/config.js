import { readFileSync } from 'node:fs';

const int = (value, fallback) => {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
};

export const config = {
  port: int(process.env.PORT, 3000),
  databaseUrl: process.env.DATABASE_URL,
  monitorsFile: process.env.MONITORS_FILE || '/config/monitors.json',
  // Days are cut in this timezone, so "today" on the page matches the owner's day.
  timezone: process.env.TZ_NAME || 'Asia/Dhaka',
  timeoutMs: int(process.env.CHECK_TIMEOUT_MS, 10000),
  // A monitor is only marked down after this many failed checks in a row. One slow
  // response on a home connection should not open an incident.
  failThreshold: int(process.env.FAIL_THRESHOLD, 2),
  rawRetentionDays: int(process.env.RAW_RETENTION_DAYS, 7),
  telegramToken: process.env.TELEGRAM_BOT_TOKEN || '',
  telegramChat: process.env.TELEGRAM_CHAT_ID || '',
  webhookUrl: process.env.ALERT_WEBHOOK_URL || '',
  pageTitle: process.env.PAGE_TITLE || 'Watchpost',
  // One line shown under the headline, for example where the checks run from.
  pageNote: process.env.PAGE_NOTE || '',
};

/**
 * Reads and validates monitors.json. Throws with a message that names the bad entry,
 * because a typo here should stop the container at start, not fail quietly later.
 */
export function loadMonitors(file = config.monitorsFile) {
  const list = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(list)) throw new Error(`${file} must contain a JSON array`);

  const seen = new Set();
  return list.map((m, i) => {
    const where = `${file} entry ${i + 1}`;
    if (!m.slug || !/^[a-z0-9-]+$/.test(m.slug)) throw new Error(`${where}: "slug" must be lowercase letters, digits or dashes`);
    if (seen.has(m.slug)) throw new Error(`${where}: slug "${m.slug}" is used twice`);
    seen.add(m.slug);
    if (!m.name) throw new Error(`${where}: "name" is required`);
    try {
      const u = new URL(m.url);
      if (!['http:', 'https:'].includes(u.protocol)) throw new Error('not http');
    } catch {
      throw new Error(`${where}: "url" must be an http or https address`);
    }
    return {
      slug: m.slug,
      name: m.name,
      url: m.url,
      group: m.group || 'Services',
      interval: Math.max(20, int(m.interval, 60)),
      // Optional: text that must appear in the response body.
      contains: m.contains || '',
      position: i,
    };
  });
}
