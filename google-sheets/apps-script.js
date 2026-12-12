/* ============================================================
   WB Lockers — Google Apps Script для Google Таблицы
   ------------------------------------------------------------
   Как подключить:
   1. Создайте Google Таблицу (например, «WB Lockers»).
   2. Расширения → Apps Script. Удалите шаблон и вставьте этот код.
   3. Deploy → New deployment → Web app:
        Execute as:      Me
        Who has access:  Anyone
   4. Скопируйте URL вида https://script.google.com/macros/s/.../exec
      и вставьте его в админ-панели WB Lockers → «Google Таблицы».
   5. Нажмите «Проверить связь» и «Синхронизировать справочник».

   В таблице появятся три листа:
     • «Журнал»     — каждая выдача / сдача / ротация / изменение;
     • «Устройства» — полный справочник: ID, модель, шкаф, ячейка,
                      статус, сотрудник, даты ротации (где что лежит);
     • «Сотрудники» — ФИО, должность, закреплённые устройства.
   ============================================================ */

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

function doPost(e) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const data = JSON.parse(e.postData.contents);

  if (data.action === 'log') {
    /* журнал операций: append-only */
    const sh = logSheet_(ss);
    (data.rows || []).forEach(function (row) {
      sh.appendRow(row.map(function (v) { return v === undefined || v === null ? '' : v; }));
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

  } else if (data.action === 'ping') {
    /* проверка связи — фиксируем в журнале */
    logSheet_(ss).appendRow([
      new Date(), 'Проверка связи', '—', '—', '—', '—', '—', '—',
      'WB Lockers', 'Таблица подключена к системе учёта'
    ]);
  }

  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, ts: new Date().toISOString() }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, service: 'WB Lockers' }))
    .setMimeType(ContentService.MimeType.JSON);
}
