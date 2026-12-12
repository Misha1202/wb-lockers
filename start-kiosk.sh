#!/bin/bash
# ============================================================
#  WB Lockers — запуск киоска на локальном сервере (macOS/Linux).
#  Запуск:  ./start-kiosk.sh
#  Это окно держит сервер — не закрывать. Раздаётся сжатая версия dist/.
# ============================================================
cd "$(dirname "$0")"
[ -f dist/index.html ] && cd dist
echo
echo "  WB Lockers - локальный сервер"
echo "  -----------------------------------------------"
echo "  Киоск на этом ПК:  http://localhost:8080/"
IP=$(hostname -I 2>/dev/null | awk '{print $1}')
[ -n "$IP" ] && echo "  Для других ПК:     http://$IP:8080/"
echo
echo "  Окно не закрывать - оно держит сервер. Стоп: Ctrl+C."
echo
command -v python3 >/dev/null && python3 -m http.server 8080 || python -m http.server 8080
