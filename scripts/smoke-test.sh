#!/usr/bin/env bash
# Пост-деплойна перевірка (Smoke Test) ЗЗОВНІ — так, як бачить користувач.
#   ./smoke-test.sh http://<host>      — код виходу ≠ 0, якщо сервіс не відповідає 200 OK
set -euo pipefail
BASE_URL="${1:?Вкажіть базовий URL, напр. http://203.0.113.10}"
RETRIES="${RETRIES:-20}"; DELAY="${DELAY:-6}"
ENDPOINTS=("/" "/api/books")

check() {
  local url="$1" code
  for attempt in $(seq 1 "$RETRIES"); do
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$url" || true)"
    if [ "$code" = "200" ]; then echo "OK   $url -> 200 (спроба $attempt)"; return 0; fi
    echo "WAIT $url -> ${code:-000} (спроба $attempt/$RETRIES)"; sleep "$DELAY"
  done
  echo "FAIL $url не повернув 200 OK" >&2; return 1
}

for ep in "${ENDPOINTS[@]}"; do check "${BASE_URL%/}${ep}"; done
echo "Smoke test пройдено"
