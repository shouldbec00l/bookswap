// Навантажувальний тест каталогу (NFR-01, NFR-02). Запуск без встановлення k6:
//   docker run --rm -i -e BASE_URL=http://<host> grafana/k6 run - < loadtest/k6-catalog.js
// Профіль: 90 % читання каталогу / 10 % запису (як у NFR-01), східчасте зростання RPS.
// Thresholds роблять тест quality gate: код виходу ≠ 0, якщо SLO порушено.
import http from 'k6/http';
import { check } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:8080';
const PEAK = Number(__ENV.PEAK_RPS || 100);   // t3.micro: починайте зі 100 і піднімайте

export const options = {
  scenarios: {
    ramp: {
      executor: 'ramping-arrival-rate',
      startRate: 10, timeUnit: '1s', preAllocatedVUs: 50, maxVUs: 400,
      stages: [
        { target: Math.round(PEAK / 4), duration: '1m' },
        { target: Math.round(PEAK / 2), duration: '2m' },
        { target: PEAK, duration: '3m' },
        { target: PEAK, duration: '2m' },   // плато — для графіків у Grafana
        { target: 0, duration: '30s' },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.005'],        // SLO доступності 99,5 %
    http_req_duration: ['p(95)<300'],       // NFR-02: p95 ≤ 300 мс
  },
};

export function setup() {
  // Реєструємо користувача для запису (повторна реєстрація → 409, це нормально)
  const creds = { email: 'k6@example.com', password: 'k6-pass-123', city: 'Lviv' };
  http.post(`${BASE}/api/auth/register`, JSON.stringify(creds), { headers: { 'Content-Type': 'application/json' } });
  const r = http.post(`${BASE}/api/auth/login`, JSON.stringify(creds), { headers: { 'Content-Type': 'application/json' } });
  return { token: r.json('token') };
}

export default function (data) {
  if (Math.random() < 0.9) {
    const res = http.get(`${BASE}/api/books?city=${Math.random() < 0.5 ? 'all' : 'Lviv'}`);
    check(res, { 'catalog 200': (r) => r.status === 200 });
  } else {
    const res = http.post(
      `${BASE}/api/books`,
      JSON.stringify({ title: `k6 book ${__ITER}`, author: 'k6' }),
      { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.token}` } },
    );
    check(res, { 'create 201': (r) => r.status === 201 });
  }
}
