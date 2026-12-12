/* ============================================================
   WB LOCKERS — интеграция с Google Таблицами.
   Статический сайт не имеет сервера, поэтому запись идёт через
   Google Apps Script Web App (см. google-sheets/apps-script.js):
   каждая операция уходит в таблицу, справочник «где что и у кого»
   синхронизируется целиком. Очередь сохраняется в localStorage и
   досылается, когда связь восстановится.
   ============================================================ */
(function (global) {
  'use strict';

  const QUEUE_KEY = 'wb_lockers_gs_queue';
  const TYPE_LABEL = {
    issue: 'Выдача',
    return: 'Сдача',
    rotate: 'Ротация',
    add: 'Добавление',
    edit: 'Изменение',
    remove: 'Удаление',
    move: 'Перемещение',
    bind: 'Закрепление',
    repair: 'Ремонт',
    seize: 'Изъятие',
    shift: 'Смена',
    admin: 'Администрирование'
  };

  function cfg() {
    const s = WB.state.settings;
    if (!s.gsheet) {
      s.gsheet = { url: '', enabled: false, logOps: true, syncInventory: true, lastSync: null, lastResult: '' };
    }
    return s.gsheet;
  }

  function loadQueue() {
    try {
      return JSON.parse(localStorage.getItem(QUEUE_KEY)) || [];
    } catch (e) {
      return [];
    }
  }

  function saveQueue() {
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify(queue.slice(-500)));
    } catch (e) { /* noop */ }
  }

  let queue = loadQueue();
  let flushTimer = null;
  let flushing = false;
  let online = true;

  function endpoint() {
    return (cfg().url || WB.DEFAULT_GS_URL || '').trim();
  }

  function enabled() {
    return !!(cfg().enabled && endpoint().indexOf('script.google.com') > -1);
  }

  async function post(payload) {
    const url = endpoint();
    if (!url) throw new Error('Не задан URL Google Apps Script');
    /* text/plain — чтобы не вызывать CORS-preflight у Apps Script */
    let res = null;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        redirect: 'follow'
      });
    } catch (e) {
      online = false;
      throw new Error('Нет связи с Google Таблицей (' + e.message + ')');
    }
    if (!res.ok) {
      online = false;
      throw new Error('Ошибка сети: HTTP ' + res.status);
    }
    online = true;
    const text = await res.text();
    /* Apps Script всегда отвечает HTTP 200 — смотрим поле ok в JSON */
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      parsed = null;
    }
    if (parsed && parsed.ok === false) {
      throw new Error(parsed.error || 'Ошибка скрипта Google Таблицы');
    }
    return text;
  }

  /* строка журнала: [дата, операция, устройство, модель, шкаф, ячейка, сотрудник, ID сотрудника, оператор, комментарий] */
  function rowFromEntry(entry) {
    const dev = entry.device && entry.device !== '—' ? WB.deviceById(entry.device) : null;
    const emp = entry.employee && entry.employee !== '—' ? WB.employeeById(entry.employee) : null;
    return [
      WB.fmtDateTime(entry.ts),
      TYPE_LABEL[entry.type] || entry.type,
      entry.device || '—',
      dev ? dev.model : '—',
      dev ? dev.locker : '—',
      dev ? WB.cellText(dev.row, dev.col) : '—',
      emp ? emp.name : '—',
      entry.employee || '—',
      WB.actor(),
      entry.text
    ];
  }

  /* строка справочника устройств */
  function rowFromDevice(d) {
    const emp = d.employeeId ? WB.employeeById(d.employeeId) : null;
    return [
      d.id,
      d.model,
      (WB.KINDS[d.kind] || WB.KINDS.other).label,
      d.locker,
      WB.cellText(d.row, d.col),
      WB.STATUS[d.status].label,
      emp ? emp.name : '—',
      d.employeeId || '—',
      d.issuedAt ? WB.fmtDate(d.issuedAt) : '—',
      d.dueAt ? WB.fmtDate(d.dueAt) : '—',
      d.note || ''
    ];
  }

  function rowFromEmployee(e) {
    const devs = WB.devicesOfEmployee(e.id);
    return [
      e.id,
      e.name,
      e.role || '—',
      e.team || '—',
      devs.length,
      devs.filter((d) => d.status === 'issued').length
    ];
  }

  async function flush() {
    if (flushing) return;
    const c = cfg();
    if (!enabled() || !queue.length) return;
    flushing = true;
    const rows = queue.slice();
    try {
      await post({ action: 'log', rows: rows });
      queue.splice(0, rows.length);
      saveQueue();
      c.lastSync = WB.nowIso();
      c.lastResult = 'Журнал отправлен: ' + rows.length + ' строк';
      WB.save();
    } catch (err) {
      c.lastResult = 'Ошибка отправки: ' + err.message;
      WB.save();
    } finally {
      flushing = false;
    }
  }

  function scheduleFlush() {
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, 700);
  }

  /* приходит из store.addLog */
  function logEntry(entry) {
    const c = cfg();
    if (!enabled() || !c.logOps) return;
    queue.push(rowFromEntry(entry));
    saveQueue();
    scheduleFlush();
  }

  /* строка операции «получено / сдано» */
  function rowFromSession(s) {
    const dev = WB.deviceById(s.deviceId);
    const emp = WB.employeeById(s.employeeId);
    const ms = new Date(s.in || Date.now()).getTime() - new Date(s.out).getTime();
    const h = Math.round(ms / 3600000);
    return [
      s.deviceId,
      dev ? dev.model : '—',
      emp ? emp.name : '—',
      s.employeeId,
      WB.fmtDateTime(s.out),
      s.outBy || '—',
      s.in ? WB.fmtDateTime(s.in) : '—',
      s.inBy || '—',
      h < 48 ? h + ' ч' : Math.round(h / 24) + ' дн',
      s.in ? 'Сдано' : 'На руках'
    ];
  }

  /* ------------------ обмен между ПК через облако ------------------ */
  let publishing = false;
  let suppressAuto = false;
  let autoTimer = null;

  /* ------------------ постоянный обмен (работает «сам») ------------------ */
  /* Данные всегда свежие на всех ПК — ждать и обновлять страницу не нужно:
     - каждые 30 секунд ПК сам подтягивает изменения с других ПК;
     - любое действие (скан, клик, вход/выход) подтягивает их мгновенно;
     - запись идёт только когда что-то реально изменилось;
     - если окно мертвеет (2 часа без единого действия) — опрос замедляется
       до раза в 5 минут (экономия квот Apps Script) и мгновенно просыпается
       от первого же действия. */
  const LIVE_POLL_MS = 30000;     /* рабочий ритм: 2–3 ПК работают как одно */
  const IDLE_POLL_MS = 300000;    /* «ночь»: давно никто не подходил */
  const QUIET_AFTER_MS = 2 * 3600000;
  const PULL_MIN_MS = 15000;
  let lastActivity = Date.now();
  let lastPull = 0;
  let wakeTimer = null;
  let pollTimer = null;
  let errorBackoffMs = 0;

  /* любое действие пользователя: скан, клик, отправка формы, вход/выход */
  function touch() {
    lastActivity = Date.now();
    scheduleActivitySync();
  }

  function quietNow() {
    return Date.now() - lastActivity > QUIET_AFTER_MS;
  }

  function scheduleActivitySync() {
    if (suppressAuto || publishing || !enabled()) return;
    const now = Date.now();
    if (now - lastPull < PULL_MIN_MS) return;
    if (wakeTimer) return; /* уже поставлено */
    lastPull = now;
    wakeTimer = setTimeout(function () {
      wakeTimer = null;
      pull().then(function (remote) {
        if (remote) WB.mergeRemote(remote);
      }).catch(function () { /* связь не обязательна */ });
    }, 300);
  }

  /* фоновое обновление: цепочка setTimeout — период меняется «на лету» */
  function schedulePoll() {
    if (pollTimer) clearTimeout(pollTimer);
    const base = quietNow() ? IDLE_POLL_MS : LIVE_POLL_MS;
    pollTimer = setTimeout(runPoll, Math.max(base, errorBackoffMs));
    if (pollTimer && pollTimer.unref) pollTimer.unref();
  }

  function runPoll() {
    if (!enabled() || publishing || suppressAuto) {
      schedulePoll();
      return;
    }
    pull()
      .then(function (remote) {
        if (remote) WB.mergeRemote(remote);
        errorBackoffMs = 0;
      })
      .catch(function () {
        /* нет связи или квота — отступаем и пробуем позже */
        errorBackoffMs = Math.min(300000, (errorBackoffMs || 30000) * 2);
      })
      .then(schedulePoll);
  }

  function startPolling() {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = null;
    errorBackoffMs = 0;
    schedulePoll();
  }

  function stopPolling() {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = null;
  }

  /* загрузить состояние из облака */
  async function pull() {
    lastPull = Date.now();
    const text = await post({ action: 'pull' });
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      parsed = null;
    }
    if (!parsed) return null;
    const st = parsed.state;
    if (!st) return null;
    if (typeof st === 'string') {
      try {
        return JSON.parse(st);
      } catch (e) {
        return null;
      }
    }
    return st;
  }

  /* забрать чужие изменения и опубликовать свои */
  async function publish() {
    if (!enabled()) throw new Error('Интеграция не включена или не задан URL');
    if (publishing) return null;
    publishing = true;
    try {
      let merged = { added: 0, updated: 0 };
      suppressAuto = true;
      try {
        const remote = await pull();
        if (remote) merged = WB.mergeRemote(remote);
      } catch (e) {
        /* облако暂时 недоступно — публикуем как есть */
      } finally {
        suppressAuto = false;
      }
      await syncInventory();
      return merged;
    } finally {
      publishing = false;
    }
  }

  /* автопубликация при изменениях (не чаще чем раз в ~1.5 с) */
  function schedulePublish() {
    if (suppressAuto || publishing || !enabled()) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(function () {
      publish().catch(function () { /* попробуем при следующем изменении */ });
    }, 1500);
  }

  /* полная выгрузка справочника «где что и у кого» + снимок состояния */
  async function syncInventory() {
    const c = cfg();
    if (!enabled()) throw new Error('Интеграция не включена или не задан URL');
    const payload = {
      action: 'sync',
      ts: WB.fmtDateTime(WB.nowIso()),
      devices: [ ['ID', 'Модель', 'Тип', 'Шкаф', 'Ячейка', 'Статус', 'Сотрудник', 'ID сотрудника', 'Выдано', 'Ротация до', 'Примечание'] ]
        .concat(WB.state.devices.map(rowFromDevice)),
      employees: [ ['ID', 'ФИО', 'Должность', 'Команда', 'Устройств', 'На руках'] ]
        .concat(WB.state.employees.map(rowFromEmployee)),
      sessions: [ ['Устройство', 'Модель', 'Сотрудник', 'ID сотрудника', 'Получено', 'Выдал', 'Сдано', 'Принял', 'На руках', 'Статус'] ]
        .concat(
          WB.state.sessions
            .slice()
            .sort(function (a, b) { return new Date(b.out) - new Date(a.out); })
            .map(rowFromSession)
        ),
      users: [ ['ID бейджа', 'ФИО', 'Роль'] ].concat(
        WB.state.users.map(function (u) {
          return [u.id, u.name, WB.roleLabel(u.role)];
        })
      ),
      /* снимок состояния — чтобы другие ПК видели данные один в один */
      state: WB.serialize()
    };
    const text = await post(payload);
    c.lastSync = WB.nowIso();
    c.lastResult = 'Опубликовано: устройств ' + WB.state.devices.length + ', сотрудников ' + WB.state.employees.length +
      ', операций ' + WB.state.sessions.length;
    WB.save();
    return text;
  }

  /* ------------------ резервные копии базы (лист «Бэкапы») ------------------ */
  /* раз в сутки снимок базы сохраняется в таблицу; хранятся последние 10 */
  async function backupNow() {
    const c = cfg();
    const text = await post({ action: 'backup', ts: WB.nowIso(), state: WB.serialize() });
    c.lastBackup = WB.nowIso();
    WB.save();
    return text;
  }

  /* авто-бэкап: не чаще одного раза в 20 часов */
  async function autoBackup() {
    const c = cfg();
    if (!enabled()) return null;
    const last = Date.parse(c.lastBackup || '') || 0;
    if (Date.now() - last < 20 * 3600000) return null;
    return backupNow();
  }

  /* список бэкапов: [{id, ts, size, parts}] */
  async function listBackups() {
    const text = await post({ action: 'backups' });
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      parsed = null;
    }
    return (parsed && parsed.backups) || [];
  }

  /* скачать снимок выбранного бэкапа */
  async function restoreBackup(id) {
    const text = await post({ action: 'restore', id: String(id) });
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      parsed = null;
    }
    if (!parsed || parsed.state === undefined || parsed.state === null) {
      throw new Error('Бэкап не найден или повреждён');
    }
    const st = parsed.state;
    return typeof st === 'string' ? JSON.parse(st) : st;
  }

  async function test() {
    const c = cfg();
    const text = await post({ action: 'ping', ts: WB.fmtDateTime(WB.nowIso()) });
    c.lastSync = WB.nowIso();
    c.lastResult = 'Связь с таблицей проверена успешно';
    WB.save();
    return text;
  }

  global.GS = {
    cfg: cfg,
    enabled: enabled,
    online: () => online,
    touch: touch,
    pending: () => queue.length,
    flush: flush,
    logEntry: logEntry,
    syncInventory: syncInventory,
    publish: publish,
    pull: pull,
    backupNow: backupNow,
    autoBackup: autoBackup,
    listBackups: listBackups,
    restoreBackup: restoreBackup,
    test: test,
    /* для автотестов: сбросить троттлинг чтения */
    _resetThrottle: function () { lastPull = 0; lastActivity = Date.now(); }
  };
  global.WB_LOG_SINK = logEntry;

  /* любое изменение в базе автоматически публикуется в облако (действие → запись) */
  WB.subscribe(schedulePublish);

  /* любое действие пользователя (скан, клик, отправка формы) будит обмен —
     данные с других ПК подхватываются мгновенно, а не к следующему циклу */
  ['keydown', 'mousedown', 'submit'].forEach(function (evt) {
    document.addEventListener(evt, touch, true);
  });

  /* постоянный обмен между ПК (по умолчанию включён) */
  startPolling();
})(window);
