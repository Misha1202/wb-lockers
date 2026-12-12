/* ============================================================
   WB Lockers — Google Apps Script для Google Таблицы (v4)
   ------------------------------------------------------------
   Общая база для нескольких ПК: состояние хранится в таблице и
   обменивается между рабочими местами. Кроме того, скрипт ведёт
   автоматические резервные копии базы (лист «Бэкапы», последние
   10 снимков) с возможностью восстановления.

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
     • «Состояние»  — снимок базы для обмена между ПК (технический);
     • «Бэкапы»     — резервные копии базы (хранится 10 последних).

   Формат вызова (POST, JSON):
     { action: 'sync',  devices:[...], employees:[...], sessions:[...],
       users:[...], state:{...} }   — публикация снимка + рисование листов
     { action: 'pull' }             — ответ { ok:true, state:{...} }
     { action: 'log',   rows:[...] } — добавить строки в «Журнал»
     { action: 'backup', state:{...} } — сохранить резервную копию
     { action: 'backups' }          — список резервных копий
     { action: 'restore', id:'...' } — отдать снимок выбранной копии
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

/* ---- резервные копии базы (лист «Бэкапы», хранится 10 последних) ---- */
var BACKUPS_KEEP = 10;
var BACKUP_CHUNK = 45000;

function backupsSheet_(ss) {
  const sh = ss.getSheetByName('Бэкапы') || ss.insertSheet('Бэкапы');
  if (sh.getLastRow() === 0) {
    sh.appendRow(['ID бэкапа', 'Время', 'Часть', 'Данные']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function backupWrite_(ss, stateObj) {
  const text = typeof stateObj === 'string' ? stateObj : JSON.stringify(stateObj);
  const sh = backupsSheet_(ss);
  const id = String(new Date().getTime());
  let part = 1;
  for (let i = 0; i < text.length; i += BACKUP_CHUNK) {
    sh.appendRow([id, new Date(), part, text.substr(i, BACKUP_CHUNK)]);
    part++;
  }
  backupPrune_(sh);
  return { id: id, ts: new Date().toISOString(), size: text.length, parts: part - 1 };
}

/* удалить всё, кроме BACKUPS_KEEP последних бэкапов */
function backupPrune_(sh) {
  const last = sh.getLastRow();
  if (last <= 1) return;
  const vals = sh.getRange(2, 1, last - 1, 1).getValues();
  const ids = [];
  for (let i = 0; i < vals.length; i++) {
    const id = String(vals[i][0]);
    if (ids.indexOf(id) === -1) ids.push(id);
  }
  if (ids.length <= BACKUPS_KEEP) return;
  const drop = ids.slice(0, ids.length - BACKUPS_KEEP);
  for (let r = last; r >= 2; r--) {
    if (drop.indexOf(String(sh.getRange(r, 1).getValue())) > -1) sh.deleteRow(r);
  }
}

function backupsList_(ss) {
  const sh = backupsSheet_(ss);
  const last = sh.getLastRow();
  if (last <= 1) return [];
  const vals = sh.getRange(2, 1, last - 1, 4).getValues(); /* ID, Время, Часть, Данные */
  const map = {};
  const order = [];
  for (let i = 0; i < vals.length; i++) {
    const id = String(vals[i][0]);
    if (!map[id]) {
      map[id] = { id: id, ts: vals[i][1], parts: 0, size: 0 };
      order.push(id);
    }
    map[id].parts++;
    map[id].size += String(vals[i][3] || '').length;
  }
  return order.slice().reverse().map(function (id) {
    const b = map[id];
    return { id: b.id, ts: (b.ts instanceof Date ? b.ts.toISOString() : String(b.ts)), parts: b.parts, size: b.size };
  });
}

function backupRead_(ss, id) {
  const sh = backupsSheet_(ss);
  const last = sh.getLastRow();
  if (last <= 1) return null;
  const vals = sh.getRange(2, 1, last - 1, 4).getValues(); /* ID, Время, Часть, Данные */
  const parts = [];
  for (let i = 0; i < vals.length; i++) {
    if (String(vals[i][0]) === String(id)) {
      parts.push({ part: Number(vals[i][2]) || 0, text: String(vals[i][3] || '') });
    }
  }
  if (!parts.length) return null;
  parts.sort(function (a, b) { return a.part - b.part; });
  return parts.map(function (p) { return p.text; }).join('');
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

    } else if (data.action === 'backup') {
      /* резервная копия базы */
      const info = backupWrite_(ss, data.state);
      return json_({ ok: true, ts: new Date().toISOString(), backup: info });

    } else if (data.action === 'backups') {
      return json_({ ok: true, ts: new Date().toISOString(), backups: backupsList_(ss) });

    } else if (data.action === 'restore') {
      const text = backupRead_(ss, data.id);
      if (text === null) return json_({ ok: false, error: 'Бэкап ' + data.id + ' не найден' });
      return json_({ ok: true, ts: new Date().toISOString(), state: JSON.parse(text) });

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
  return json_({ ok: true, service: 'WB Lockers', version: 4 });
}
