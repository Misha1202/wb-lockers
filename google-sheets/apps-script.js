/* ============================================================
   WB Lockers — Google Apps Script для Google Таблицы (v2)
   ------------------------------------------------------------
   Подключение:
   1. Откройте Google Таблицу → Расширения → Apps Script.
   2. Полностью замените код этим файлом и сохраните (Ctrl+S).
   3. Deploy → Manage deployments → (карандаш) → Version: New
      version → Deploy.  ВАЖНО: без новой версии изменения не
      подхватятся боевым URL!
   4. Deploy → New deployment (если ещё нет) → Web app:
        Execute as:      Me
        Who has access:  Anyone
      URL вида https://script.google.com/macros/s/.../exec
      вставьте в WB Lockers → «Google Таблицы».

   Листы, которые создаёт скрипт:
     • «Журнал»     — каждая операция (append-only);
     • «Устройства» — справочник «где что лежит»;
     • «Сотрудники» — кто чем владеет.

   Скрипт устойчив к ручным запускам: если doPost вызван кнопкой
   «Выполнить» (без объекта события e), он не падает, а пишет
   тестовую строку в журнал.
   ============================================================ */

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function logSheet_(ss) {
  const sh = ss.getSheetByName('Журнал') || ss.insertSheet('Журнал');
  if (sh.getLastRow() === 0) {
    sh.appendRow([
      'Дата', 'Операция', 'Устройство', 'Модель', 'Шкаф', 'Ячейка',
      'Сотрудник', 'ID сотрудника', 'Оператор', 'Комментарий'
    ]);
    sh.setFrozenRows(1);
  }
  return sh;
}

/* POST от WB Lockers: { action: 'log' | 'sync' | 'ping', ... } */
function doPost(e) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    /* ручной запуск из редактора — объект события отсутствует */
    if (!e || !e.postData) {
      logSheet_(ss).appendRow([
        new Date(), 'Тестовый запуск', '—', '—', '—', '—', '—', '—',
        'Apps Script', 'doPost запущен вручную из редактора — это нормально'
      ]);
      return json_({ ok: true, note: 'Тестовый запуск без события — строка записана в журнал' });
    }

    const data = JSON.parse(e.postData.contents || '{}');

    if (data.action === 'log') {
      /* журнал операций */
      const sh = logSheet_(ss);
      (data.rows || []).forEach(function (row) {
        sh.appendRow((row || []).map(function (v) {
          return v === undefined || v === null ? '' : v;
        }));
      });

    } else if (data.action === 'sync') {
      /* полный справочник «где что и у кого» */
      const dev = ss.getSheetByName('Устройства') || ss.insertSheet('Устройства');
      dev.clear();
      (data.devices || []).forEach(function (row) { dev.appendRow(row); });
      dev.setFrozenRows(1);

      const emp = ss.getSheetByName('Сотрудники') || ss.insertSheet('Сотрудники');
      emp.clear();
      (data.employees || []).forEach(function (row) { emp.appendRow(row); });
      emp.setFrozenRows(1);

      /* кто какое устройство получил и когда сдал */
      if (data.sessions) {
        const ops = ss.getSheetByName('Операции') || ss.insertSheet('Операции');
        ops.clear();
        data.sessions.forEach(function (row) { ops.appendRow(row); });
        ops.setFrozenRows(1);
      }

    } else if (data.action === 'ping') {
      logSheet_(ss).appendRow([
        new Date(), 'Проверка связи', '—', '—', '—', '—', '—', '—',
        'WB Lockers', 'Таблица подключена к системе учёта'
      ]);
    }

    return json_({ ok: true, ts: new Date().toISOString() });

  } catch (err) {
    /* ошибки не роняем молча — пишем в журнал и отвечаем ok:false */
    try {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      logSheet_(ss).appendRow([
        new Date(), 'Ошибка скрипта', '—', '—', '—', '—', '—', '—',
        'Apps Script', String(err)
      ]);
    } catch (ignore) { /* таблица недоступна */ }
    return json_({ ok: false, error: String(err) });
  }
}

function doGet() {
  return json_({ ok: true, service: 'WB Lockers' });
}
