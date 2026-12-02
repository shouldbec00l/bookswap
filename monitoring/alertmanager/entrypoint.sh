#!/bin/sh
# Формує робочий конфіг Alertmanager із шаблону та секретів оточення.
# Якщо Telegram не налаштований (локальна розробка) — працюємо з порожнім receiver,
# щоб Alertmanager не падав, а алерти просто були видимі в його UI.
set -eu

TMPL=/etc/alertmanager/alertmanager.yml.tmpl
OUT=/tmp/alertmanager.yml

if [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_CHAT_ID:-}" ]; then
  sed -e "s|__TELEGRAM_BOT_TOKEN__|${TELEGRAM_BOT_TOKEN}|" \
      -e "s|__TELEGRAM_CHAT_ID__|${TELEGRAM_CHAT_ID}|" "$TMPL" > "$OUT"
  echo "[alertmanager] Telegram-сповіщення увімкнено"
else
  printf 'route:\n  receiver: "null"\nreceivers:\n  - name: "null"\n' > "$OUT"
  echo "[alertmanager] TELEGRAM_* не задані — сповіщення вимкнено (receiver null)"
fi

exec /bin/alertmanager --config.file="$OUT" --storage.path=/alertmanager "$@"
