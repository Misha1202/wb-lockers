#!/usr/bin/env bash
# ============================================================
#  WB Lockers — сборка НЕЧИТАЕМОЙ версии (dist/) для локального киоска.
#  Код сжимается до нечитаемого вида (минификация), правый клик и
#  «просмотр кода» блокируются. Публикации в интернет нет — dist/
#  раздаётся только в локальной сети офиса (start-kiosk.bat).
#  Запуск:  ./build-dist.sh        (нужны node и esbuild)
# ============================================================
set -euo pipefail
cd "$(dirname "$0")"

ESBUILD="${ESBUILD:-/tmp/opencode/node_modules/.bin/esbuild}"
[ -x "$ESBUILD" ] || ESBUILD="npx esbuild"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# защита от «подглядывания»: контекстное меню, F12, Ctrl+U перехватываются
cat > "$WORK/antipeep.js" << 'EOF'
document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
document.addEventListener('dragstart', function (e) { e.preventDefault(); });
document.addEventListener('keydown', function (e) {
  var k = String(e.key || '').toLowerCase();
  if (e.key === 'F12' || (e.ctrlKey && e.shiftKey && 'ijc'.indexOf(k) > -1) || (e.ctrlKey && k === 'u')) {
    e.preventDefault();
    return false;
  }
});
EOF

# один сжатый пакет: все модули приложения + защита
cat "$WORK/antipeep.js" js/icons.js js/store.js js/gsheet.js js/kiosk.js js/admin.js > "$WORK/bundle.js"
"$ESBUILD" "$WORK/bundle.js" --minify --outfile=dist/app.min.js
"$ESBUILD" css/style.css --minify --outfile=dist/style.min.css

# index.html ссылается только на сжатые файлы
sed -e 's#<link rel="stylesheet" href="css/style.css">#<link rel="stylesheet" href="style.min.css">#' \
    -e '/<script src="js\//d' \
    index.html | sed 's#</body>#  <script src="app.min.js"></script>\n</body>#' > dist/index.html

# инструкция для админа (кнопка «Скачать файл» в админке)
cp -r google-sheets dist/google-sheets

echo "▸ dist/ собран:"
ls -la dist | tail -n +2
