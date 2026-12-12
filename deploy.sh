#!/usr/bin/env bash
# Деплой WB Lockers на GitHub Pages
# Требуется GH_TOKEN с правами: repo (classic) или Repository creation + Administration + Contents + Pages (fine-grained)
set -euo pipefail

REPO_NAME="${REPO_NAME:-wb-lockers}"
VISIBILITY="${VISIBILITY:-public}"
BRANCH="main"
OWNER="$(gh api user --jq .login)"

echo "▸ Пользователь: $OWNER"

cd "$(dirname "$0")"

# пусть git использует авторизацию gh (GH_TOKEN или gh auth login)
gh auth setup-git >/dev/null 2>&1 || true

if [ ! -d .git ]; then
  git init -b "$BRANCH"
fi

git add -A
git diff --cached --quiet || git commit -m "WB Lockers: киоск выдачи оборудования, админ-панель, неон-интерфейс"

if ! gh repo view "$OWNER/$REPO_NAME" >/dev/null 2>&1; then
  echo "▸ Создаю репозиторий $OWNER/$REPO_NAME ($VISIBILITY)"
  gh repo create "$REPO_NAME" "--$VISIBILITY" --source=. --remote=origin --push
else
  echo "▸ Репозиторий уже существует, пушу изменения"
  git remote get-url origin >/dev/null 2>&1 || git remote add origin "https://github.com/$OWNER/$REPO_NAME.git"
  git push -u origin "$BRANCH"
fi

# ------------------------------------------------------------
# Сайт НЕ публикуется в интернет: киоск работает в локальной сети
# офиса (start-kiosk.bat + kiosk-mode.bat). Публичный доступ
# включается только осознанно:  PUBLISH_SITE=1 ./deploy.sh
# (например, позже — за Cloudflare Access с собственным доменом).
# ------------------------------------------------------------
if [ "${PUBLISH_SITE:-0}" = "1" ]; then
  echo "▸ Включаю GitHub Pages"
  gh api "repos/$OWNER/$REPO_NAME/pages" -X POST \
    -f "source[branch]=$BRANCH" -f "source[path]=/" >/dev/null 2>&1 ||
  gh api "repos/$OWNER/$REPO_NAME/pages" -X PUT \
    -f "source[branch]=$BRANCH" -f "source[path]=/" >/dev/null

  echo "▸ Ожидаю публикацию..."
  for i in $(seq 1 20); do
    STATUS="$(gh api "repos/$OWNER/$REPO_NAME/pages" --jq '.status' 2>/dev/null || echo building)"
    if [ "$STATUS" = "built" ]; then
      break
    fi
    sleep 6
  done

  URL="$(gh api "repos/$OWNER/$REPO_NAME/pages" --jq '.html_url')"
  echo "▸ Готово: $URL"
else
  if gh api "repos/$OWNER/$REPO_NAME/pages" >/dev/null 2>&1; then
    echo "⚠ Код запушен. GitHub Pages всё ещё включён — публичный адрес открыт."
    echo "  Закрыть сайт: ./close-site.sh"
  else
    echo "▸ Готово: код в репозитории, сайт не публикуется (работа в локальной сети)"
  fi
fi
