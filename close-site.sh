#!/usr/bin/env bash
# ============================================================
#  WB Lockers — ЗАКРЫТЬ публичный сайт (отключить GitHub Pages).
#  После этого киоск доступен только в локальной сети офиса
#  (start-kiosk.bat). Данные и код остаются в репозитории.
#  Вернуть сайт обратно:  PUBLISH_SITE=1 ./deploy.sh
# ============================================================
set -euo pipefail

REPO_NAME="${REPO_NAME:-wb-lockers}"
OWNER="$(gh api user --jq .login)"

echo "▸ Закрываю публичный сайт $OWNER/$REPO_NAME ..."
if gh api "repos/$OWNER/$REPO_NAME/pages" -X DELETE; then
  echo "▸ Готово: публичный адрес отключён. Интернет-доступа больше нет."
  echo "  Работа киоска — через start-kiosk.bat в локальной сети офиса."
else
  echo "⚠ Не получилось отключить (возможно, уже закрыт или нет прав)."
  echo "  Проверьте вручную: GitHub → $REPO_NAME → Settings → Pages → Disable."
fi
