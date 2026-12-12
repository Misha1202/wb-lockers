@echo off
rem ============================================================
rem  WB Lockers — открыть киоск в полноэкранном режиме (kiosk).
rem  Использовать на РАБОЧИХ ПК (кабинеты выдачи).
rem  1. Впишите адрес сервера ниже (см. окно start-kiosk.bat).
rem  2. Повесьте ярлык этого файла в автозагрузку Windows,
rem     чтобы киоск открывался сразу при включении ПК.
rem ============================================================
set SERVER=http://192.168.1.10:8080

rem ищем Chrome: обычный и «для всех пользователей»
set CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe
if not exist "%CHROME%" set CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe
if not exist "%CHROME%" set CHROME=%LocalAppData%\Google\Chrome\Application\chrome.exe

if not exist "%CHROME%" (
  echo Chrome не найден. Установите Google Chrome или откройте киоск вручную: %SERVER%
  pause
  exit /b
)

rem --kiosk: без рамок и панелей, выход из полного экрана - Alt+F4
start "" "%CHROME%" --kiosk --disable-pinch --noerrdialogs "%SERVER%"
