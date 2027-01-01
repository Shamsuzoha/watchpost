import { config } from './config.js';
import { formatDuration } from './state.js';

/**
 * Tells the owner a monitor went down or came back. Both channels are optional and a
 * failed alert is only logged: a broken webhook must never stop the checks.
 */
export async function sendAlert(monitor, event, detail = {}) {
  const text =
    event === 'down'
      ? `DOWN: ${monitor.name} (${detail.reason || 'no response'})\n${monitor.url}`
      : `RECOVERED: ${monitor.name} after ${formatDuration(detail.downMs || 0)}\n${monitor.url}`;

  const jobs = [];
  if (config.telegramToken && config.telegramChat) {
    jobs.push(post(`https://api.telegram.org/bot${config.telegramToken}/sendMessage`, {
      chat_id: config.telegramChat,
      text,
      disable_web_page_preview: true,
    }));
  }
  if (config.webhookUrl) {
    jobs.push(post(config.webhookUrl, { event, monitor: monitor.slug, name: monitor.name, url: monitor.url, text }));
  }
  const results = await Promise.allSettled(jobs);
  for (const r of results) {
    if (r.status === 'rejected') console.error('alert failed:', r.reason.message);
  }
}

async function post(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`alert endpoint answered ${res.status}`);
}
