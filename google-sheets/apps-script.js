/* ============================================================
   WB Lockers — Google Apps Script для Google Таблицы (v3)
   ------------------------------------------------------------
   Общая база для нескольких ПК: состояние хранится в таблице и
   обменивается между рабочими местами.

   Подключение:
   1. Откройте Google Таблицу → Расширения → Apps Script.
   2. Полностью замените код этим файлом и сохраните (Ctrl+S).
   3. Deploy → Manage deployments → (карандаш) → Version: New
      version → Deploy.  ВАЖНО: без новой версии изменения не
      подхватятся боевым URL!
   4. Deploy → New deployment (если ещё нет) → Web app:
        Execute as:      Me
        Who has access:  Anyone

   Листы, которые создаёт скрипт:
     • «Журнал»     — каждая операция (append-only);
     • «Устройства» — справочник «где что лежит»;
     • «Сотрудники» — кто чем владеет;
     • «Пользователи» — реестр доступов (роли);
     • «Операции»   — пары «получено / сдано»;
     • «Состояние»  — снимок базы для обмена между ПК (технический).

   Формат вызова (POST, JSON):
     { action: 'sync',  devices:[...], employees:[...], sessions:[...],
       users:[...], state:{...} }   — публикация снимка + рисование листов
     { action: 'pull' }             — ответ { ok:true, state:{...} }
     { action: 'log',   rows:[...] } — добавить строки в «Журнал»
     { action: 'ping' }             — проверка связи

   Скрипт устойчив к ручным запускам: без объекта события не падает.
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

/* ---- снимок состояния для обмена между ПК (кратим по 45 000 символов) ---- */
function stateSheet_(ss) {
  return ss.getSheetByName('Состояние') || ss.insertSheet('Состояние');
}

function snapshotWrite_(ss, jsonText) {
  const sh = stateSheet_(ss);
  sh.clear();
  const size = 45000;
  let row = 1;
  for (let i = 0; i < jsonText.length; i += size) {
    sh.getRange(row, 1).setValue(row);
    sh.getRange(row, 2).setValue(jsonText.substr(i, size));
    row++;
  }
  /* служебный лист: прячем, чтобы не путал (данные пишутся и читаются как раньше) */
  try {
    if (!sh.isSheetHidden()) sh.hideSheet();
  } catch (e) { /* старая версия Apps Script */ }
  return jsonText.length;
}

function snapshotRead_(ss) {
  const sh = stateSheet_(ss);
  const last = sh.getLastRow();
  if (!last) return null;
  const vals = sh.getRange(1, 2, last, 1).getValues();
  return vals.map(function (r) { return String(r[0] || ''); }).join('');
}

function writeTable_(ss, name, rows) {
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.clear();
  (rows || []).forEach(function (r) { sh.appendRow(r); });
  if (rows && rows.length) sh.setFrozenRows(1);
  return sh;
}

function doPost(e) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    /* ручной запуск из редактора — объекта события нет */
    if (!e || !e.postData) {
      logSheet_(ss).appendRow([
        new Date(), 'Тестовый запуск', '—', '—', '—', '—', '—', '—',
        'Apps Script', 'doPost запущен вручную из редактора — это нормально'
      ]);
      return json_({ ok: true, note: 'Тестовый запуск без события — строка записана в журнал' });
    }

    const data = JSON.parse(e.postData.contents || '{}');

    if (data.action === 'sync') {
      /* публикация: снимок состояния + читаемые листы */
      if (data.devices) writeTable_(ss, 'Устройства', data.devices);
      if (data.employees) writeTable_(ss, 'Сотрудники', data.employees);
      if (data.sessions) writeTable_(ss, 'Операции', data.sessions);
      if (data.users) writeTable_(ss, 'Пользователи', data.users);
      let snapshot = 0;
      if (data.state !== undefined) {
        snapshot = snapshotWrite_(ss, typeof data.state === 'string' ? data.state : JSON.stringify(data.state));
      }
      return json_({ ok: true, ts: new Date().toISOString(), snapshot: snapshot });

    } else if (data.action === 'pull') {
      /* другой ПК забирает общее состояние */
      const raw = snapshotRead_(ss);
      return json_({ ok: true, ts: new Date().toISOString(), state: raw ? JSON.parse(raw) : null });

    } else if (data.action === 'log') {
      const sh = logSheet_(ss);
      (data.rows || []).forEach(function (row) {
        sh.appendRow((row || []).map(function (v) {
          return v === undefined || v === null ? '' : v;
        }));
      });
      return json_({ ok: true, ts: new Date().toISOString() });

    } else if (data.action === 'ping') {
      logSheet_(ss).appendRow([
        new Date(), 'Проверка связи', '—', '—', '—', '—', '—', '—',
        'WB Lockers', 'Таблица подключена к системе учёта'
      ]);
      return json_({ ok: true, ts: new Date().toISOString() });
    }

    return json_({ ok: true, ts: new Date().toISOString() });

  } catch (err) {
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
  return json_({ ok: true, service: 'WB Lockers', version: 3 });
}
