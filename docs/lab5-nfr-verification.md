# Лаб. 5 — Ретроспектива та верифікація НФВ

> Заповнюється після реального прогону на сервері. Скриншоти зберігайте в `docs/img/lab5/`.

## 1. Підготовка
```bash
ssh -L 3000:127.0.0.1:3000 -L 9090:127.0.0.1:9090 -L 9093:127.0.0.1:9093 ubuntu@<IP>
# Grafana: http://localhost:3000  → Dashboards → BookSwap → "BookSwap — Overview (USE + RED + SLO)"
```

## 2. Навантажувальний тест (NFR-01, NFR-02, NFR-03)
```bash
# з вашої машини (або з іншої VM, не з самого сервера)
docker run --rm -i -e BASE_URL=http://<IP> -e PEAK_RPS=100 grafana/k6 run - < loadtest/k6-catalog.js
```
| Показник | Вимога | Результат k6 | Графік Grafana |
|---|---|---|---|
| Піковий RPS читання | NFR-01: до 500 RPS (на t3.micro реалістично менше — зафіксуйте межу) | _?_ | `img/lab5/rate.png` |
| p95 каталогу | ≤ 300 мс | _?_ | `img/lab5/p95.png` |
| Частка 5xx | < 0,5 % | _?_ | `img/lab5/errors.png` |
| CPU / RAM хоста на піку | < 85 % / < 90 % | _?_ | `img/lab5/host.png` |
| Cache hit ratio | високий (cache-aside) | _?_ | `img/lab5/cache.png` |

## 3. Симуляція збою (NFR-03, NFR-06, алертинг)
```bash
ssh ubuntu@<IP>; cd /opt/bookswap && scripts/chaos-test.sh backend
```
| Подія | Час, с | Доказ |
|---|---|---|
| Контейнер зупинено (T0) | 0 | — |
| Алерт `BackendDown` у стані firing (Prometheus) | _?_ | скриншот Prometheus → Alerts |
| Алерт отримав Alertmanager / повідомлення в Telegram | _?_ | скриншот Telegram |
| Контейнер знову healthy (MTTR) | _?_ | вивід скрипта |
| Вплив на SLI: Errors/Availability на дашборді | — | `img/lab5/outage.png` |

Теоретичний час виявлення: scrape 15 с + `for: 30s` + group_wait 10 с ≈ 40–60 с.

## 4. Висновки (заповніть)
- Які НФВ підтверджено, які ні (наприклад: NFR-03 — ні, одна репліка → короткий простій при деплої).
- Вузьке місце за графіками (CPU/RAM `t3.micro`?) і план масштабування.
