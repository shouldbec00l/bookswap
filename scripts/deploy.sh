#!/usr/bin/env bash
# Виконується НА СЕРВЕРІ (через SSH із CD-пайплайну) у /opt/bookswap.
#   scripts/deploy.sh <IMAGE_TAG>      — оновити застосунок + моніторинг до вказаного тегу
#   scripts/deploy.sh --rollback       — повернутись до останнього успішного релізу
# Нова версія: docker compose pull && docker compose up -d (змінюються лише оновлені контейнери).
set -euo pipefail
cd "$(dirname "$0")/.."   # корінь розгортання (/opt/bookswap)

COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.monitoring.yml)
STATE_FILE=.last_good_tag

if [ "${1:-}" = "--rollback" ]; then
  [ -f "$STATE_FILE" ] || { echo "Немає збереженого успішного релізу — відкат неможливий" >&2; exit 1; }
  TAG="$(cat "$STATE_FILE")"
  echo "==> ВІДКАТ до $TAG"
else
  TAG="${1:?Вкажіть IMAGE_TAG, напр. sha-abc1234}"
fi

export IMAGE_TAG="$TAG"
# .env містить лише секрети й налаштування; IMAGE_TAG задається тут явно (має пріоритет над .env)

echo "==> pull образів ($TAG)"
"${COMPOSE[@]}" pull

echo "==> up -d"
"${COMPOSE[@]}" up -d --remove-orphans --no-build

echo "==> чекаємо, поки backend стане healthy (до 120 с)"
for i in $(seq 1 24); do
  status="$(docker inspect -f '{{.State.Health.Status}}' "$("${COMPOSE[@]}" ps -q backend)" 2>/dev/null || echo starting)"
  [ "$status" = "healthy" ] && break
  sleep 5
done
if [ "${status:-}" != "healthy" ]; then
  echo "Backend не став healthy (status=$status)" >&2
  "${COMPOSE[@]}" logs --tail=50 backend >&2 || true
  exit 1
fi

# Readiness (БД + Redis) зсередини мережі: nginx проксіює лише /api/
"${COMPOSE[@]}" exec -T backend node -e \
  "fetch('http://127.0.0.1:3000/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Реліз вважається «хорошим» після успішної перевірки зсередини; фінальне слово — smoke test із пайплайну.
echo "$TAG" > "${STATE_FILE}.candidate"
docker image prune -f >/dev/null
echo "==> OK: $TAG"
