// Мінімальний експортер метрик у текстовому форматі Prometheus (exposition format 0.0.4).
// Без зовнішніх залежностей: package-lock.json і образ не змінюються, Trivy-поверхня не росте.
// Назви відповідають таблиці з README (розділ 2.1, NFR-06).

import { monitorEventLoopDelay } from 'node:perf_hooks';

const escapeLabel = (v) => String(v).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');

function labelsToString(labels) {
  const entries = Object.entries(labels);
  if (!entries.length) return '';
  return `{${entries.map(([k, v]) => `${k}="${escapeLabel(v)}"`).join(',')}}`;
}

const keyOf = (labels) => JSON.stringify(Object.entries(labels).sort(([a], [b]) => a.localeCompare(b)));

class Counter {
  constructor(name, help) {
    this.name = name;
    this.help = help;
    this.values = new Map();
  }
  inc(labels = {}, value = 1) {
    const key = keyOf(labels);
    const entry = this.values.get(key) || { labels, value: 0 };
    entry.value += value;
    this.values.set(key, entry);
  }
  render() {
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} counter`];
    for (const { labels, value } of this.values.values()) {
      lines.push(`${this.name}${labelsToString(labels)} ${value}`);
    }
    return lines.join('\n');
  }
}

class Gauge {
  constructor(name, help, collect) {
    this.name = name;
    this.help = help;
    this.value = 0;
    this.collect = collect; // необов'язково: значення береться у момент скрейпу
  }
  inc(n = 1) {
    this.value += n;
  }
  dec(n = 1) {
    this.value -= n;
  }
  render() {
    const v = this.collect ? this.collect() : this.value;
    return [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} gauge`, `${this.name} ${v}`].join('\n');
  }
}

class Histogram {
  constructor(name, help, buckets) {
    this.name = name;
    this.help = help;
    this.buckets = [...buckets].sort((a, b) => a - b);
    this.series = new Map();
  }
  observe(labels, value) {
    const key = keyOf(labels);
    let s = this.series.get(key);
    if (!s) {
      s = { labels, counts: new Array(this.buckets.length).fill(0), sum: 0, count: 0 };
      this.series.set(key, s);
    }
    this.buckets.forEach((le, i) => {
      if (value <= le) s.counts[i] += 1;
    });
    s.sum += value;
    s.count += 1;
  }
  render() {
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} histogram`];
    for (const s of this.series.values()) {
      this.buckets.forEach((le, i) => {
        lines.push(`${this.name}_bucket${labelsToString({ ...s.labels, le })} ${s.counts[i]}`);
      });
      lines.push(`${this.name}_bucket${labelsToString({ ...s.labels, le: '+Inf' })} ${s.count}`);
      lines.push(`${this.name}_sum${labelsToString(s.labels)} ${s.sum}`);
      lines.push(`${this.name}_count${labelsToString(s.labels)} ${s.count}`);
    }
    return lines.join('\n');
  }
}

// ---------- реєстр ----------

export const httpRequestsTotal = new Counter(
  'bookswap_http_requests_total',
  'Кількість HTTP-запитів за маршрутом і статусом',
);
export const httpRequestDuration = new Histogram(
  'bookswap_http_request_duration_seconds',
  'Тривалість обробки HTTP-запиту, секунди',
  [0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 2.5, 5],
);
export const httpInFlight = new Gauge('bookswap_http_requests_in_flight', 'Запити, що обробляються зараз');
export const cacheHits = new Counter('bookswap_cache_hits_total', 'Влучання в кеш каталогу (Redis)');
export const cacheMisses = new Counter('bookswap_cache_misses_total', 'Промахи кешу каталогу (Redis)');
export const authFailures = new Counter('bookswap_auth_failures_total', 'Невдалі спроби автентифікації');

const eventLoop = monitorEventLoopDelay({ resolution: 20 });
eventLoop.enable();

const processGauges = [
  new Gauge('process_resident_memory_bytes', 'Resident-пам’ять процесу', () => process.memoryUsage().rss),
  new Gauge('nodejs_heap_used_bytes', 'Використаний heap V8', () => process.memoryUsage().heapUsed),
  new Gauge('process_cpu_seconds_total', 'Сумарний CPU-час процесу (user+system)', () => {
    const { user, system } = process.cpuUsage();
    return (user + system) / 1e6;
  }),
  new Gauge('process_start_time_seconds', 'Unix-час старту процесу', () =>
    Math.floor(Date.now() / 1000 - process.uptime()),
  ),
  new Gauge('nodejs_eventloop_lag_p99_seconds', 'p99 затримки event loop', () => {
    const v = eventLoop.percentile(99) / 1e9;
    eventLoop.reset();
    return Number.isFinite(v) ? v : 0;
  }),
];
// Prometheus очікує TYPE counter для *_total
processGauges[2].render = function render() {
  return [
    `# HELP ${this.name} ${this.help}`,
    `# TYPE ${this.name} counter`,
    `${this.name} ${this.collect()}`,
  ].join('\n');
};

const all = [
  httpRequestsTotal,
  httpRequestDuration,
  httpInFlight,
  cacheHits,
  cacheMisses,
  authFailures,
  ...processGauges,
];

export function renderMetrics() {
  return `${all.map((m) => m.render()).join('\n')}\n`;
}

export const CONTENT_TYPE = 'text/plain; version=0.0.4; charset=utf-8';

// Express-middleware: міряє кожен запит. Мітка route — шаблон маршруту
// (/api/books), а не фактичний URL, щоб не створювати нескінченну кардинальність.
export function metricsMiddleware(req, res, next) {
  if (req.path === '/metrics') return next();
  const start = process.hrtime.bigint();
  httpInFlight.inc();
  res.on('finish', () => {
    httpInFlight.dec();
    const seconds = Number(process.hrtime.bigint() - start) / 1e9;
    const route = req.route?.path ? `${req.baseUrl || ''}${req.route.path}` : 'unmatched';
    httpRequestsTotal.inc({ method: req.method, route, status: res.statusCode });
    httpRequestDuration.observe({ method: req.method, route }, seconds);
  });
  next();
}
