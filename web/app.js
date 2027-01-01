// Status page. Loads /api/status, draws the board, and refreshes every 30 seconds.

const DAYS = 90;
const REFRESH_MS = 30000;
const $ = (id) => document.getElementById(id);

const HEADLINES = {
  up: 'Everything is up.',
  degraded: 'Some things are down.',
  down: 'Everything is down.',
  unknown: 'Waiting for the first check.',
};

let lastLoaded = 0;
let failed = false;

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'text') node.textContent = value;
    else if (key.startsWith('data-') || key.startsWith('aria-') || key === 'role' || key === 'datetime' || key === 'type') node.setAttribute(key, value);
    else node[key] = value;
  }
  for (const child of [].concat(children)) if (child) node.append(child);
  return node;
}

const pct = (value) => (value === null ? 'n/a' : value.toFixed(2) + '%');

/** The last 90 calendar days as YYYY-MM-DD strings in the server's timezone, oldest first. */
function dayList(timezone) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const days = [];
  for (let i = DAYS - 1; i >= 0; i--) days.push(fmt.format(new Date(Date.now() - i * 86400000)));
  return days;
}

function level(day) {
  if (!day || !day.total) return 'none';
  const ratio = day.up / day.total;
  if (ratio === 1) return 'ok';
  return ratio >= 0.95 ? 'warn' : 'bad';
}

const longDate = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function dayLabel(iso, day) {
  if (!day || !day.total) return `${longDate(iso)}\nNo data`;
  const failedChecks = day.total - day.up;
  const detail = failedChecks ? `${failedChecks} of ${day.total} checks failed` : `${day.total} checks, none failed`;
  return `${longDate(iso)}\n${pct(Math.floor((day.up / day.total) * 10000) / 100)} up\n${detail}`;
}

/** Response-time line for the last 24 hours. Points are [unix seconds, ms]. */
function sparkline(points) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 20');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  if (points.length < 2) return svg;
  const values = points.map((p) => p[1]);
  const min = Math.min(...values);
  const span = Math.max(1, Math.max(...values) - min);
  const t0 = points[0][0];
  const tSpan = Math.max(1, points[points.length - 1][0] - t0);
  const d = points
    .map((p, i) => `${i ? 'L' : 'M'}${(((p[0] - t0) / tSpan) * 100).toFixed(1)} ${(18 - ((p[1] - min) / span) * 16).toFixed(1)}`)
    .join(' ');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

function service(monitor, days) {
  const byDay = new Map(monitor.days.map((d) => [d.day, d]));
  const stateText = { up: 'Up', down: 'Down', unknown: 'No data yet' }[monitor.status];

  const bars = el('div', { className: 'days', role: 'group', 'aria-label': `Daily uptime for ${monitor.name}, last ${DAYS} days` });
  for (const iso of days) {
    const day = byDay.get(iso);
    const label = dayLabel(iso, day);
    bars.append(el('button', { type: 'button', className: 'day', 'data-level': level(day), 'data-tip': label, 'aria-label': label.replaceAll('\n', ', ') }));
  }

  const ms = monitor.latencyMs;
  return el('article', { className: 'svc', 'data-status': monitor.status }, [
    el('div', { className: 'svc-top' }, [
      el('div', { className: 'svc-name' }, [el('h3', { text: monitor.name }), el('span', { className: 'svc-state', text: stateText })]),
      el('div', { className: 'spark', title: 'Response time, last 24 hours' }, [sparkline(monitor.latency), el('b', { text: ms === null ? '' : `${ms} ms` })]),
      el('div', { className: 'pct' }, [document.createTextNode(pct(monitor.uptime.d90)), el('small', { text: `${DAYS} DAYS` })]),
    ]),
    bars,
    el('div', { className: 'days-scale', 'aria-hidden': 'true' }, [el('span', { text: `${DAYS} days ago` }), el('span', { text: 'today' })]),
  ]);
}

function duration(startIso, endIso) {
  const minutes = Math.max(1, Math.round((new Date(endIso) - new Date(startIso)) / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ${minutes % 60} min`;
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

/** "Timed out" reads better mid-sentence as "timed out", but "HTTP 502" and "DNS ..." must stay as they are. */
function lowerFirst(text) {
  return /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}

function incident(item, timezone) {
  const when = new Date(item.startedAt).toLocaleString('en-GB', { timeZone: timezone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const open = !item.endedAt;
  return el('li', {}, [
    el('time', { datetime: item.startedAt, text: when }),
    el('span', { className: 'what' }, [el('b', { text: item.name }), document.createTextNode(item.cause ? `: ${lowerFirst(item.cause)}` : ' did not respond')]),
    el('span', { className: open ? 'dur open' : 'dur', text: open ? 'ongoing' : duration(item.startedAt, item.endedAt) }),
  ]);
}

function render(data) {
  document.body.dataset.state = data.overall;
  document.title = `${HEADLINES[data.overall].replace('.', '')} | ${data.title}`;
  $('title').textContent = data.title;
  $('headline').textContent = HEADLINES[data.overall];
  $('note').textContent = data.note || '';
  $('tz').textContent = `${data.timezone.replace('_', ' ')} time`;

  const days = dayList(data.timezone);
  const groups = new Map();
  for (const m of data.monitors) {
    if (!groups.has(m.group)) groups.set(m.group, []);
    groups.get(m.group).push(m);
  }
  $('board').replaceChildren(
    ...[...groups].map(([name, monitors]) => el('div', { className: 'group' }, [el('h2', { text: name }), ...monitors.map((m) => service(m, days))])),
  );

  $('incidents').replaceChildren(
    ...(data.incidents.length
      ? data.incidents.map((i) => incident(i, data.timezone))
      : [el('li', {}, el('span', { className: 'none', text: 'Nothing has gone down yet.' }))]),
  );
}

async function load() {
  try {
    const res = await fetch('/api/status', { cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    render(await res.json());
    lastLoaded = Date.now();
    failed = false;
  } catch {
    failed = true;
  }
  tick();
}

/** "Updated 12 s ago", counted on the client so it keeps moving between refreshes. */
function tick() {
  if (!lastLoaded) {
    $('fresh').textContent = failed ? 'Could not reach the server' : 'Loading';
    return;
  }
  const seconds = Math.round((Date.now() - lastLoaded) / 1000);
  const age = seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min`;
  $('fresh').textContent = failed ? `Offline, last update ${age} ago` : `Updated ${age} ago`;
}

// One tooltip for all day bars, shown on hover and on keyboard focus.
const tip = $('tip');
function showTip(target) {
  const text = target?.dataset?.tip;
  if (!text) return hideTip();
  tip.textContent = text;
  tip.style.whiteSpace = 'pre';
  tip.hidden = false;
  const box = target.getBoundingClientRect();
  const half = tip.offsetWidth / 2;
  const x = Math.min(Math.max(box.left + box.width / 2, half + 8), document.documentElement.clientWidth - half - 8);
  tip.style.left = `${x + window.scrollX}px`;
  tip.style.top = `${box.top + window.scrollY}px`;
}
function hideTip() {
  tip.hidden = true;
}
document.addEventListener('pointerover', (e) => showTip(e.target.closest('.day')));
document.addEventListener('focusin', (e) => showTip(e.target.closest('.day')));
document.addEventListener('focusout', hideTip);
document.addEventListener('scroll', hideTip, { passive: true });

load();
setInterval(load, REFRESH_MS);
setInterval(tick, 1000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) load();
});
