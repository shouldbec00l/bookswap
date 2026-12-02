import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
  metricsMiddleware,
  renderMetrics,
  cacheHits,
  authFailures,
  httpRequestsTotal,
} from '../src/metrics.js';

function fakeRequest(method, path, routePath) {
  return { method, path, baseUrl: '', route: routePath ? { path: routePath } : undefined };
}

function run(req, statusCode) {
  const res = new EventEmitter();
  res.statusCode = statusCode;
  metricsMiddleware(req, res, () => {});
  res.emit('finish');
}

test('middleware рахує запити за шаблоном маршруту та статусом', () => {
  run(fakeRequest('GET', '/api/books', '/api/books'), 200);
  run(fakeRequest('GET', '/api/books', '/api/books'), 500);
  const out = renderMetrics();
  assert.match(out, /bookswap_http_requests_total\{method="GET",route="\/api\/books",status="200"\} 1/);
  assert.match(out, /bookswap_http_requests_total\{method="GET",route="\/api\/books",status="500"\} 1/);
});

test('невідомі URL потрапляють в одну мітку unmatched (низька кардинальність)', () => {
  run(fakeRequest('GET', '/random/123'), 404);
  run(fakeRequest('GET', '/random/456'), 404);
  assert.match(renderMetrics(), /route="unmatched",status="404"\} 2/);
});

test('/metrics не міряє сам себе', () => {
  const before = httpRequestsTotal.values.size;
  run(fakeRequest('GET', '/metrics', '/metrics'), 200);
  assert.equal(httpRequestsTotal.values.size, before);
});

test('гістограма віддає bucket/sum/count і +Inf', () => {
  run(fakeRequest('GET', '/api/books', '/api/books'), 200);
  const out = renderMetrics();
  assert.match(out, /bookswap_http_request_duration_seconds_bucket\{method="GET",route="\/api\/books",le="0\.3"\}/);
  assert.match(out, /le="\+Inf"\} \d+/);
  assert.match(out, /bookswap_http_request_duration_seconds_count\{method="GET",route="\/api\/books"\} 3/);
});

test('лічильники кешу та автентифікації експортуються', () => {
  cacheHits.inc();
  authFailures.inc();
  const out = renderMetrics();
  assert.match(out, /# TYPE bookswap_cache_hits_total counter\nbookswap_cache_hits_total 1/);
  assert.match(out, /bookswap_auth_failures_total 1/);
});

test('Counter без міток рендериться без фігурних дужок', () => {
  assert.match(renderMetrics(), /\nprocess_resident_memory_bytes \d+/);
});
