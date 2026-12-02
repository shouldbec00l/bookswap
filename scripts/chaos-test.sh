#!/usr/bin/env bash
# Симуляція збою для верифікації НФВ: зупиняє контейнер і вимірює, за скільки секунд
#   (а) Prometheus переводить алерт у firing, (б) Alertmanager його отримує (→ Telegram),
#   (в) сервіс відновлюється після `docker compose start` (MTTR).
# Запуск НА СЕРВЕРІ в /opt/bookswap:  scripts/chaos-test.sh [service]   (за замовч. backend)
set -euo pipefail
cd "$(dirname "$0")/.."
SVC="${1:-backend}"
COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.monitoring.yml)
case "$SVC" in backend) ALERT="BackendDown" ;; *) ALERT="ContainerDown_${SVC}" ;; esac

now() { date +%s; }
firing_in() {  # $1 = URL API, шукаємо alertname у стані firing
  curl -s "$1" | grep -q "\"alertname\":\"$ALERT\"" 
}

echo "[chaos] $(date -Is) зупиняємо $SVC"
T0=$(now); "${COMPOSE[@]}" stop "$SVC"

echo "[chaos] чекаємо алерт $ALERT (таймаут 5 хв)"
PROM_T=""; AM_T=""
while [ $(( $(now) - T0 )) -lt 300 ]; do
  if [ -z "$PROM_T" ] && curl -s 'http://127.0.0.1:9090/api/v1/alerts' | grep -q "\"alertname\":\"$ALERT\".*\"state\":\"firing\"\|\"state\":\"firing\".*\"alertname\":\"$ALERT\""; then
    PROM_T=$(( $(now) - T0 )); echo "[chaos] Prometheus: firing через ${PROM_T}s"
  fi
  if [ -z "$AM_T" ] && firing_in 'http://127.0.0.1:9093/api/v2/alerts?active=true'; then
    AM_T=$(( $(now) - T0 )); echo "[chaos] Alertmanager отримав алерт через ${AM_T}s (сповіщення відправлено)"
  fi
  [ -n "$PROM_T" ] && [ -n "$AM_T" ] && break
  sleep 2
done

T1=$(now); echo "[chaos] відновлюємо $SVC"; "${COMPOSE[@]}" start "$SVC"
until [ "$(docker inspect -f '{{.State.Health.Status}}' "$("${COMPOSE[@]}" ps -q "$SVC")" 2>/dev/null || echo none)" = "healthy" ] \
   || [ $(( $(now) - T1 )) -gt 120 ]; do sleep 2; done
echo "[chaos] $SVC відновлено через $(( $(now) - T1 ))s після старту"
echo "[chaos] ПІДСУМОК: detection(Prometheus)=${PROM_T:-n/a}s, notification(Alertmanager)=${AM_T:-n/a}s"
echo "[chaos] Зробіть скріншот дашборду BookSwap за цей інтервал і повідомлення RESOLVED у Telegram."
