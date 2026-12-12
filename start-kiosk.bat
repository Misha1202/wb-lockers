@echo off
rem ============================================================
rem  WB Lockers — запуск киоска на локальном сервере (ПК в офисе).
rem  Двойной клик — и сервер поднят, киоск открыт на этом ПК.
rem  Остальные ПК открывают http://<IP-этого-ПК>:8080/
rem  Раздаётся сжатая (нечитаемая) версия из папки dist\.
rem ============================================================
cd /d "%~dp0"
title WB Lockers — локальный сервер (окно не закрывать!)
if exist "dist\index.html" cd dist
echo.
echo   WB Lockers - локальный сервер
echo   -----------------------------------------------
echo   Киоск на этом ПК:     http://localhost:8080/
echo   Для других ПК:        http://%COMPUTERNAME%:8080/
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /i "IPv4"') do (
  for /f "tokens=1" %%b in ("%%a") do echo   IP этой машины:      http://%%b:8080/
)
echo.
echo   Это окно НЕ закрывать - оно держит сервер.
echo   Чтобы остановить: закройте окно или нажмите Ctrl+C.
echo.
start "" http://localhost:8080/
py -3 -m http.server 8080 2>nul || python -m http.server 8080
pause
