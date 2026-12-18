/* ============================================================
   WB LOCKERS — слой данных, хранение и бизнес-логика
   ------------------------------------------------------------
   Структура хранения оборудования:
     • 2 шкафа (Шкаф 1, Шкаф 2)
     • по горизонтали 12 позиций = 6 ячеек × 2 устройства в каждой
     • по вертикали 7 рядов: A B C D E F G
     • итого 12 × 7 × 2 = 168 слотов (1 устройство = 1 слот)
   Хранение: localStorage (демо-режим статического приложения).
   ============================================================ */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'wb_lockers_v2';

  /* подключённый Google Apps Script Web App (лист: WB Lockers) */
  const DEFAULT_GS_URL =
    'https://script.google.com/macros/s/AKfycbxx7G-cHx3Rl5c7lq8b644NLeH-mVQZNnBtpgiGwItZXHfSKzGdHvpjaN5GP4gOAUoL/exec';

  const ROWS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const COLS = Array.from({ length: 12 }, (_, i) => i + 1);
  const LOCKERS = [1, 2];
  /* 6 ячеек по горизонтали, в каждой по 2 позиции (устройства) */
  const CELLS_PER_ROW = 6;
  const DEVICES_PER_CELL = 2;

  const KINDS = {
    td: { label: 'ТСД', prefix: 'TSD', hint: 'Терминал сбора данных' },
    scanner: { label: 'Сканер', prefix: 'SCN', hint: 'Сканер штрих-кодов' },
    phone: { label: 'Смартфон', prefix: 'PHN', hint: 'Смартфон' },
    tablet: { label: 'Планшет', prefix: 'TAB', hint: 'Планшет' },
    laptop: { label: 'Ноутбук', prefix: 'LPT', hint: 'Ноутбук' },
    radio: { label: 'Рация', prefix: 'RAD', hint: 'Рация' },
    other: { label: 'Прочее', prefix: 'DEV', hint: 'Прочее оборудование' }
  };

  const STATUS = {
    in_stock: { label: 'В шкафу', tone: 'ok' },
    issued: { label: 'На руках', tone: 'warn' },
    repair: { label: 'В ремонте', tone: 'bad' },
    seized: { label: 'Изъят', tone: 'violet' }
  };

  /* ------------------ утилиты ------------------ */
  const nowIso = () => new Date().toISOString();
  const dayMs = 86400000;

  function addDays(iso, days) {
    return new Date(new Date(iso).getTime() + days * dayMs).toISOString();
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  function fmtDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return (
      d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
      ' ' +
      d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    );
  }

  function daysLeft(iso) {
    if (!iso) return null;
    return Math.ceil((new Date(iso).getTime() - Date.now()) / dayMs);
  }

  function norm(v) {
    return String(v == null ? '' : v).trim();
  }

  /* отметка времени записи: для слияния состояний с разных ПК */
  function stamp() {
    return Date.now();
  }

  function touch(obj) {
    obj = obj || {};
    obj.updatedAt = Math.max(stamp(), Number(obj.updatedAt) || 0);
    return obj.updatedAt;
  }

  function recency(obj) {
    if (!obj) return 0;
    const v = obj.updatedAt || obj.createdAt;
    if (v === undefined || v === null || v === '') return 0;
    const n = Number(v);
    if (!isNaN(n) && String(v).trim() !== '') return n;
    const t = Date.parse(v);
    return isNaN(t) ? 0 : t;
  }

  function normUp(v) {
    return norm(v).toUpperCase();
  }

  function cellText(row, col) {
    return norm(row).toUpperCase() + '-' + col;
  }

  /* ------------------ штрихкоды ячеек ------------------ */
  /* У каждой ячейки свой код строго вида WSC + 4 цифры (WSC4821).
     Коды «случайные», но генерируются детерминированно из фиксированного
     зерна — значит, ОДИНАКОВЫЕ на всех ПК и не требуют синхронизации:
     любой компьютер сразу знает, какому коду какая ячейка соответствует. */
  const CELL_CODE_SEED = 20261218;
  let cellCodeTable = null;

  function buildCellCodeTable() {
    let s = CELL_CODE_SEED;
    const rnd = function () {
      s = (s * 1103515245 + 12345) % 2147483648;
      return s / 2147483648;
    };
    const codes = [];
    for (let i = 0; i < 10000; i++) codes.push(i);
    for (let i = codes.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = codes[i]; codes[i] = codes[j]; codes[j] = t;
    }
    const map = {};
    const index = {};
    let k = 0;
    LOCKERS.forEach(function (locker) {
      ROWS.forEach(function (row) {
        COLS.forEach(function (col) {
          const c = 'WSC' + String(codes[k++]).padStart(4, '0');
          map[cellKey(locker, row, col)] = c;
          index[c] = { locker: locker, row: row, col: col };
        });
      });
    });
    return { map: map, index: index };
  }

  function cellCodes() {
    if (!cellCodeTable) cellCodeTable = buildCellCodeTable();
    return cellCodeTable;
  }

  function cellCode(locker, row, col) {
    return cellCodes().map[cellKey(locker, row, col)] || '';
  }

  /* строго: WSC + ровно 4 цифры. Всё остальное не ячейка */
  function isCellCode(text) {
    return /^WSC\d{4}$/.test(norm(text).toUpperCase());
  }

  function parseCellCode(text) {
    const s = norm(text).toUpperCase();
    if (!/^WSC\d{4}$/.test(s)) return null;
    return cellCodes().index[s] || null; /* формат верный, но такой код ячейке не выдан */
  }

  function cellKey(locker, row, col) {
    return locker + ':' + norm(row).toUpperCase() + ':' + col;
  }

  function parseCell(text) {
    const m = normUp(text).replace(/\s+/g, '').match(/^([A-ZА-Я])[-–/]?(\d{1,2})$/);
    if (!m) return null;
    const row = m[1];
    const col = parseInt(m[2], 10);
    if (!ROWS.includes(row) || !COLS.includes(col)) return null;
    return { row: row, col: col };
  }

  /* ------------------ состояние ------------------ */
  let state = null;
  const listeners = [];

  function emit() {
    listeners.forEach(function (fn) {
      try {
        fn();
      } catch (e) {
        console.error(e);
      }
    });
  }

  const memoryStore = {};

  function persist(obj) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
      } else {
        memoryStore[STORAGE_KEY] = JSON.stringify(obj);
      }
    } catch (e) {
      memoryStore[STORAGE_KEY] = JSON.stringify(obj);
    }
  }

  function readRaw() {
    try {
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem(STORAGE_KEY);
      }
    } catch (e) { /* noop */ }
    return memoryStore[STORAGE_KEY] || null;
  }

  function save() {
    state.savedAt = nowIso();
    pruneHistory();
    persist(state);
    emit();
  }

  /* база не должна бесконечно разрастаться в браузере:
     операции старше года остаются в Google Таблице (журналы),
     в локальной копии держим только актуальное окно */
  function pruneHistory() {
    const yearMs = 365 * dayMs;
    const cutoff = Date.now() - yearMs;
    if (Array.isArray(state.sessions)) {
      const keep = state.sessions.filter(function (s) {
        return !s.in || new Date(s.in).getTime() > cutoff;
      });
      if (keep.length > 4000) keep.length = 4000;
      state.sessions = keep;
    }
    if (Array.isArray(state.logs) && state.logs.length > 800) {
      state.logs.length = 800;
    }
  }

  /* ------------------ каталог, роли и реестр доступов ------------------ */
  /* Каталог моделей — подсказки в формах (можно загружать любые другие) */
  const DEMO_MODELS = [
    { model: 'Zebra TC52', brand: 'Zebra', kind: 'td' },
    { model: 'Zebra TC22', brand: 'Zebra', kind: 'td' },
    { model: 'Honeywell CT30 XP', brand: 'Honeywell', kind: 'td' },
    { model: 'Honeywell Granit 1991i', brand: 'Honeywell', kind: 'scanner' },
    { model: 'Zebra DS2278', brand: 'Zebra', kind: 'scanner' },
    { model: 'iPhone 15 Pro', brand: 'Apple', kind: 'phone' },
    { model: 'Samsung Galaxy S24', brand: 'Samsung', kind: 'phone' },
    { model: 'Xiaomi 14', brand: 'Xiaomi', kind: 'phone' },
    { model: 'iPad 10', brand: 'Apple', kind: 'tablet' },
    { model: 'Lenovo ThinkPad X13', brand: 'Lenovo', kind: 'laptop' },
    { model: 'Motorola P185', brand: 'Motorola', kind: 'radio' }
  ];

  /* Ролевые модели:
     user      — пользователь Хаба: работает в киоске (смена), выдаёт и принимает ТСД;
     hub_admin — админ Хаба: все рабочие функции панели (устройства, ячейки,
                 сотрудники, загрузка, статистика, журнал), но не управляет доступами;
     app_admin — администратор приложения: всё то же + назначает и снимает
                 админов Хаба и управляет реестром доступов. */
  const ROLES = {
    user: { label: 'Пользователь', tone: 'info' },
    hub_admin: { label: 'Админ Хаба', tone: 'violet' },
    app_admin: { label: 'Админ приложения', tone: 'ok' }
  };

  /* Реальные пользователи и администраторы Хаба (вход по бейджу) */
  const INITIAL_USERS = [
    { id: '919576', name: 'Перфильева Анна Михайловна', role: 'hub_admin' },
    { id: '374314', name: 'Перфильева Вера Михайловна', role: 'hub_admin' },
    { id: '5565066', name: 'Ульянина Евгения Романовна', role: 'hub_admin' },
    { id: '279757', name: 'Шарафутдинова эльвина Фаридовна', role: 'hub_admin' },
    { id: '87786', name: 'Кукота Артем Андреевич', role: 'app_admin' },
    { id: '266765', name: 'Оболонин Александр Вячеславович', role: 'app_admin' },
    { id: '187236', name: 'Азатян Симон Артурович', role: 'app_admin' },
    { id: '297361', name: 'Тимофеев Михаил Денисович', role: 'app_admin' },
    { id: '3765894', name: 'Честных Егор Алексеевич', role: 'app_admin' },
    { id: '382778', name: 'Хальзов Михаил Денисович', role: 'app_admin' }
  ];

  /* Чистый запуск с нуля: все ячейки пустые, журналы пустые */
  function seed() {
    const now = nowIso();
    return {
      version: 2,
      createdAt: now,
      settings: {
        campus: 'Склад оборудования · СЦ',
        rotationDays: 30,
        autoResetSec: 3,
        gsheet: {
          url: DEFAULT_GS_URL,
          enabled: true,
          logOps: true,
          syncInventory: true,
          lastSync: null,
          lastResult: ''
        }
      },
      users: INITIAL_USERS.map(function (u) {
        return { id: u.id, name: u.name, role: u.role, createdAt: now };
      }),
      employees: [],
      devices: [],
      logs: [],
      sessions: []
    };
  }

  function migrate(st) {
    if (!st.settings) st.settings = seed().settings;
    /* авто-сброс экрана: допустимо 0–10 сек; вылезшие за диапазон приводим к 3 */
    const ars = Number(st.settings.autoResetSec);
    if (isNaN(ars) || ars < 0 || ars > 10) st.settings.autoResetSec = 3;
    if (!st.settings.gsheet) {
      st.settings.gsheet = { url: '', enabled: false, logOps: true, syncInventory: true, lastSync: null, lastResult: '' };
    }
    /* подключаем шлюз по умолчанию, если он ещё не настроен */
    if (!st.settings.gsheet.url) {
      st.settings.gsheet.url = DEFAULT_GS_URL;
      st.settings.gsheet.enabled = true;
    }
    if (!Array.isArray(st.employees)) st.employees = [];
    if (!Array.isArray(st.devices)) st.devices = [];
    if (!Array.isArray(st.logs)) st.logs = [];
    if (!Array.isArray(st.sessions)) st.sessions = [];
    /* реестр доступов; старый список «operators» переносим как админов Хаба */
    if (!Array.isArray(st.users) || !st.users.length) {
      const legacy = Array.isArray(st.operators)
        ? st.operators.map(function (o) {
            return { id: o.id, name: o.name, role: 'hub_admin', createdAt: o.createdAt || nowIso() };
          })
        : [];
      const seen = {};
      st.users = legacy
        .concat(
          INITIAL_USERS.map(function (u) {
            return { id: u.id, name: u.name, role: u.role, createdAt: nowIso() };
          })
        )
        .filter(function (u) {
          const k = 'u' + u.id;
          if (seen[k]) return false;
          seen[k] = true;
          return true;
        });
    }
    delete st.operators;
    return st;
  }

  function load() {
    const raw = readRaw();
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.devices)) {
          state = migrate(parsed);
          return;
        }
      } catch (e) { /* noop */ }
    }
    state = seed();
    save();
  }

  /* ------------------ поиск ------------------ */
  function deviceById(id) {
    const key = normUp(id);
    return (
      state.devices.find(function (d) {
        return normUp(d.id) === key;
      }) || null
    );
  }

  function employeeById(id) {
    const key = normUp(id);
    const found =
      state.employees.find(function (e) {
        return normUp(e.id) === key;
      }) || null;
    if (found) return found;
    /* бейдж пользователя Хаба тоже подходит для выдачи: карточка на лету */
    const u = userById(key);
    if (u) {
      return { id: u.id, name: u.name, role: 'Пользователь Хаба', team: 'Хаб', synthetic: true, createdAt: u.createdAt };
    }
    return null;
  }

  function deviceAt(locker, row, col) {
    /* ячейку занимает только устройство, которое физически хранится:
       изъятые устройства историческую ячейку не блокируют */
    return (
      state.devices.find(function (d) {
        return d.locker === locker && normUp(d.row) === normUp(row) && d.col === col && d.status !== 'seized';
      }) || null
    );
  }

  /* активная сессия «на руках»: незакрытая выдача устройства */
  function openSession(deviceId) {
    return (
      state.sessions.find(function (s) {
        return s.deviceId === deviceId && !s.in;
      }) || null
    );
  }

  function sessionsOf(what, kind) {
    const key = normUp(what);
    return state.sessions
      .filter(function (s) {
        if (kind === 'device') return normUp(s.deviceId) === key;
        if (kind === 'employee') return normUp(s.employeeId) === key;
        return normUp(s.deviceId) === key || normUp(s.employeeId) === key;
      })
      .slice()
      .sort(function (a, b) {
        return new Date(b.out) - new Date(a.out);
      });
  }

  /* есть ли у сотрудника устройство на руках */
  function heldDeviceOf(empId) {
    const key = normUp(empId);
    return (
      state.devices.find(function (d) {
        return normUp(d.employeeId) === key && d.status === 'issued';
      }) || null
    );
  }

  function freeCells() {
    const out = [];
    LOCKERS.forEach(function (locker) {
      ROWS.forEach(function (row) {
        COLS.forEach(function (col) {
          if (!deviceAt(locker, row, col)) out.push({ locker: locker, row: row, col: col });
        });
      });
    });
    return out;
  }

  function devicesOfEmployee(empId) {
    const key = normUp(empId);
    return state.devices.filter(function (d) {
      return normUp(d.employeeId) === key;
    });
  }

  /* ------------------ журнал ------------------ */
  /* кто проводит операцию: оператор, вошедший в смену, иначе админ */
  function actor() {
    return global.WB_OPERATOR || global.__WB_OPERATOR || '—';
  }

  function addLog(type, text, device, employee) {
    const entry = {
      id: 'log_' + Date.now() + '_' + Math.floor(Math.random() * 1e6),
      ts: nowIso(),
      type: type,
      device: device || '—',
      employee: employee || '—',
      operator: actor(),
      text: text
    };
    state.logs.unshift(entry);
    if (state.logs.length > 300) state.logs.length = 300;
    /* внешнее логирование (Google Таблицы) — если подключено */
    try {
      if (typeof global.WB_LOG_SINK === 'function') global.WB_LOG_SINK(entry);
    } catch (e) { /* внешний журнал не должен ломать работу */ }
  }

  /* ------------------ операции ------------------ */
  function requireCellFree(row, col, locker, exceptId) {
    const found = deviceAt(locker, row, col);
    return !found || found.id === exceptId;
  }

  function upsertDevice(data) {
    const errors = [];
    const id = normUp(data.id);
    if (!id) errors.push('Не указан ID (серийный номер) устройства');
    const row = normUp(data.row);
    const col = parseInt(data.col, 10);
    const locker = parseInt(data.locker, 10);
    if (!ROWS.includes(row)) errors.push('Ряд должен быть A–G');
    if (!COLS.includes(col)) errors.push('Позиция должна быть 1–12');
    if (LOCKERS.indexOf(locker) === -1) errors.push('Шкаф должен быть 1 или 2');

    const existing = deviceById(id);
    if (!errors.length && !requireCellFree(row, col, locker, id)) {
      errors.push('Ячейка ' + locker + ' / ' + cellText(row, col) + ' уже занята (' + deviceAt(locker, row, col).id + ')');
    }

    const empId = norm(data.employeeId) || null;
    if (empId && !employeeById(empId)) errors.push('Сотрудник ' + empId + ' не найден');
    /* правило одного ТСД: нельзя привязать второе устройство «на руках» */
    if (empId && data.status === 'issued') {
      const held = heldDeviceOf(empId);
      if (held && held.id !== normUp(id)) {
        errors.push('У сотрудника уже есть ТСД на руках: ' + held.id + ' — сначала примите его');
      }
    }

    if (errors.length) return { ok: false, errors: errors };

    const nowT = nowIso();
    let dev = existing;
    const prevStatus = dev ? dev.status : null;
    if (!dev) {
      dev = {
        id: id,
        status: 'in_stock',
        issuedAt: null,
        dueAt: null,
        note: '',
        createdAt: nowT
      };
      state.devices.push(dev);
    }
    dev.model = norm(data.model) || dev.model || 'Без модели';
    dev.brand = norm(data.brand) || dev.brand || '';
    dev.kind = KINDS[data.kind] ? data.kind : 'other';
    dev.locker = locker;
    dev.row = row;
    dev.col = col;
    dev.employeeId = empId;
    if (data.status && STATUS[data.status]) dev.status = data.status;
    if (data.note !== undefined) dev.note = norm(data.note);
    dev.updatedAt = nowT;

    /* статусы должны совпадать с операциями «получено / сдано» */
    const ses = openSession(dev.id);
    if (prevStatus === 'issued' && dev.status !== 'issued' && ses) {
      ses.in = nowT;
      ses.inBy = actor();
      ses.updatedAt = nowT;
    }
    if (dev.status === 'issued' && prevStatus !== 'issued' && !ses) {
      state.sessions.unshift({
        id: 'ses_' + Date.now() + '_' + Math.floor(Math.random() * 1e6),
        deviceId: dev.id,
        employeeId: dev.employeeId || '—',
        out: nowT,
        outBy: actor(),
        in: null,
        inBy: null,
        updatedAt: nowT
      });
      dev.issuedAt = nowT;
      dev.dueAt = addDays(nowT, state.settings.rotationDays || 30);
    }
    if (dev.status !== 'issued') {
      dev.issuedAt = null;
      dev.dueAt = null;
    }

    addLog(
      existing ? 'edit' : 'add',
      (existing ? 'Изменено устройство ' : 'Добавлено устройство ') + dev.model + ' (' + dev.id + ') → Шкаф ' + locker + ' / ' + cellText(row, col),
      dev.id,
      dev.employeeId
    );
    save();
    return { ok: true, device: dev };
  }

  function removeDevice(id) {
    const dev = deviceById(id);
    if (!dev) return { ok: false, errors: ['Устройство не найдено'] };
    state.devices = state.devices.filter(function (d) {
      return d !== dev;
    });
    addLog('remove', 'Удалено устройство ' + dev.model + ' (' + dev.id + ') из ячейки ' + dev.locker + ' / ' + cellText(dev.row, dev.col), dev.id, dev.employeeId);
    save();
    return { ok: true };
  }

  function moveDevice(id, locker, row, col) {
    const dev = deviceById(id);
    if (!dev) return { ok: false, errors: ['Устройство не найдено'] };
    row = normUp(row);
    col = parseInt(col, 10);
    locker = parseInt(locker, 10);
    if (!ROWS.includes(row) || !COLS.includes(col) || LOCKERS.indexOf(locker) === -1) {
      return { ok: false, errors: ['Некорректная ячейка'] };
    }
    if (!requireCellFree(row, col, locker, id)) {
      return { ok: false, errors: ['Ячейка уже занята'] };
    }
    const from = 'Шкаф ' + dev.locker + ' / ' + cellText(dev.row, dev.col);
    dev.locker = locker;
    dev.row = row;
    dev.col = col;
    dev.updatedAt = nowIso();
    addLog('move', 'Перемещено устройство ' + dev.id + ': ' + from + ' → Шкаф ' + locker + ' / ' + cellText(row, col), dev.id, dev.employeeId);
    save();
    return { ok: true, device: dev };
  }

  function bindDevice(id, empId) {
    const dev = deviceById(id);
    if (!dev) return { ok: false, errors: ['Устройство не найдено'] };
    const emp = empId ? employeeById(empId) : null;
    if (empId && !emp) return { ok: false, errors: ['Сотрудник не найден'] };
    dev.employeeId = emp ? emp.id : null;
    dev.updatedAt = nowIso();
    addLog('bind', 'Закрепление ' + dev.id + (emp ? ' за сотрудником ' + emp.id + ' · ' + emp.name : ' снято'), dev.id, dev.employeeId);
    save();
    return { ok: true, device: dev };
  }

  function issueDevice(id, empId) {
    const dev = deviceById(id);
    const emp = employeeById(empId);
    if (!dev) return { ok: false, errors: ['Устройство не найдено'] };
    if (!emp) return { ok: false, errors: ['Сотрудник не найден'] };
    if (dev.status === 'repair') return { ok: false, errors: ['Устройство в ремонте'] };
    if (dev.status === 'seized') return { ok: false, errors: ['Устройство изъято из ячейки, сначала загрузите его обратно'] };

    /* один сотрудник — одно ТСД: второй не выдаётся, пока не сдан первый */
    const held = heldDeviceOf(emp.id);
    if (held && held.id !== dev.id) {
      return {
        ok: false,
        errors: ['У сотрудника ' + emp.name + ' уже есть устройство на руках: ' + held.id + ' (' + held.model +
          '), получено ' + fmtDate(held.issuedAt) + '. Сначала сдайте его.']
      };
    }

    const rotationDays = state.settings.rotationDays || 30;
    const nowT = nowIso();
    dev.status = 'issued';
    dev.employeeId = emp.id;
    dev.issuedAt = nowT;
    dev.dueAt = addDays(dev.issuedAt, rotationDays);
    dev.updatedAt = dev.issuedAt;

    /* фиксируем операцию: кто и когда получил */
    state.sessions.unshift({
      id: 'ses_' + Date.now() + '_' + Math.floor(Math.random() * 1e6),
      deviceId: dev.id,
      employeeId: emp.id,
      out: nowT,
      outBy: actor(),
      in: null,
      inBy: null,
      updatedAt: nowT
    });

    addLog('issue', 'Выдача ' + dev.model + ' (' + dev.id + ') сотруднику ' + emp.id + ' · ' + emp.name + ' — ячейка ' + dev.locker + ' / ' + cellText(dev.row, dev.col), dev.id, emp.id);
    save();
    return { ok: true, device: dev };
  }

  function returnDevice(id) {
    const dev = deviceById(id);
    if (!dev) return { ok: false, errors: ['Устройство не найдено'] };
    if (dev.status !== 'issued') return { ok: false, errors: ['Устройство не числится на руках — сдавать нечего'] };
    const nowT = nowIso();
    dev.status = 'in_stock';
    dev.issuedAt = null;
    dev.dueAt = null;
    dev.updatedAt = nowT;

    /* закрываем сессию: кто и когда принял */
    const ses = openSession(dev.id);
    if (ses) {
      ses.in = nowT;
      ses.inBy = actor();
      ses.updatedAt = nowT;
    }

    addLog('return', 'Возврат ' + dev.model + ' (' + dev.id + ') в ячейку ' + dev.locker + ' / ' + cellText(dev.row, dev.col), dev.id, dev.employeeId);
    save();
    return { ok: true, device: dev };
  }

  /* изъять ТСД из ячейки (админ-функция) */
  function seizeDevice(id) {
    const dev = deviceById(id);
    if (!dev) return { ok: false, errors: ['Устройство не найдено'] };
    if (dev.status === 'seized') return { ok: false, errors: ['Устройство уже изъято'] };
    const nowT = nowIso();
    const from = 'Шкаф ' + dev.locker + ' / ' + cellText(dev.row, dev.col);
    const holder = dev.employeeId;

    dev.status = 'seized';
    dev.employeeId = null;
    dev.issuedAt = null;
    dev.dueAt = null;
    dev.updatedAt = nowT;

    const ses = openSession(dev.id);
    if (ses) {
      ses.in = nowT;
      ses.inBy = actor();
      ses.updatedAt = nowT;
    }

    addLog('seize', 'Изъято устройство ' + dev.model + ' (' + dev.id + ') из ячейки ' + from +
      (holder ? '; закрепление снято' : ''), dev.id, holder);
    save();
    return { ok: true, device: dev };
  }

  function setRepair(id, flag) {
    const dev = deviceById(id);
    if (!dev) return { ok: false, errors: ['Устройство не найдено'] };
    if (flag) {
      dev.status = 'repair';
      dev.issuedAt = null;
      dev.dueAt = null;
      dev.employeeId = null;
    } else {
      dev.status = 'in_stock';
    }
    dev.updatedAt = nowIso();
    addLog('repair', (flag ? 'Устройство ' : 'Устройство снято с ремонта ') + dev.id, dev.id, dev.employeeId);
    save();
    return { ok: true, device: dev };
  }

  /* ------------------ сотрудники и админы ------------------ */
  function upsertEmployee(data) {
    const errors = [];
    const id = norm(data.id);
    const name = norm(data.name);
    if (!id) errors.push('Не указан ID сотрудника');
    if (!name) errors.push('Не указано имя сотрудника');
    const existing = employeeById(id);
    if (id && userById(id)) errors.push('ID ' + id + ' уже занят пользователем Хаба');
    if (errors.length) return { ok: false, errors: errors };

    let emp = existing;
    if (!emp) {
      emp = { id: id, createdAt: nowIso() };
      state.employees.push(emp);
    }
    emp.name = name;
    emp.role = norm(data.role) || '';
    emp.team = norm(data.team) || '';
    emp.updatedAt = nowIso();
    addLog(existing ? 'edit' : 'add', (existing ? 'Изменён сотрудник ' : 'Добавлен сотрудник ') + emp.id + ' · ' + emp.name, '—', emp.id);
    save();
    return { ok: true, employee: emp };
  }

  function removeEmployee(id) {
    const emp = employeeById(id);
    if (!emp) return { ok: false, errors: ['Сотрудник не найден'] };
    /* нельзя удалять сотрудника, пока у него есть ТСД на руках */
    const held = devicesOfEmployee(id).filter(function (d) {
      return d.status === 'issued';
    });
    if (held.length) {
      return {
        ok: false,
        errors: ['Нельзя удалить: на руках ' + held.map(function (d) { return d.id; }).join(', ') +
          ' — сначала примите устройства']
      };
    }
    devicesOfEmployee(id).forEach(function (d) {
      d.employeeId = null;
      d.updatedAt = nowIso();
    });
    state.employees = state.employees.filter(function (e) {
      return e !== emp;
    });
    addLog('remove', 'Удалён сотрудник ' + emp.id + ' · ' + emp.name + ', закрепления сняты', '—', emp.id);
    save();
    return { ok: true };
  }

  function updateSettings(patch) {
    const s = state.settings;
    if (patch.campus !== undefined) s.campus = norm(patch.campus);
    if (patch.rotationDays !== undefined) {
      const n = parseInt(patch.rotationDays, 10);
      if (isNaN(n) || n < 1 || n > 365) return { ok: false, errors: ['Период ротации: 1–365 дней'] };
      s.rotationDays = n;
    }
    if (patch.autoResetSec !== undefined) {
      const n2 = parseInt(patch.autoResetSec, 10);
      if (isNaN(n2) || n2 < 0 || n2 > 10) return { ok: false, errors: ['Авто-сброс: 0–10 секунд (0 — экран успеха не показывается)'] };
      s.autoResetSec = n2;
    }
    addLog('admin', 'Обновлены настройки системы', '—', '—');
    save();
    return { ok: true };
  }

  /* ------------------ пользователи и ролевые модели ------------------ */
  function userById(id) {
    const key = normUp(id);
    return (
      state.users.find(function (u) {
        return normUp(u.id) === key;
      }) || null
    );
  }

  function roleLabel(role) {
    return (ROLES[role] || ROLES.user).label;
  }

  /* админ Хаба или администратор приложения */
  function isAdminUser(id) {
    const u = userById(id);
    return !!(u && (u.role === 'hub_admin' || u.role === 'app_admin'));
  }

  /* только администратор приложения управляет доступами */
  function canManageAccess(id) {
    const u = userById(id);
    return !!(u && u.role === 'app_admin');
  }

  function upsertUser(data) {
    const errors = [];
    const id = norm(data.id);
    const name = norm(data.name);
    if (!id) errors.push('Не указан ID бейджа');
    if (!name) errors.push('Не указано имя пользователя');
    const existing = userById(id);
    if (id && employeeById(id)) errors.push('ID ' + id + ' уже занят сотрудником склада');
    if (errors.length) return { ok: false, errors: errors };

    let u = existing;
    if (!u) {
      u = { id: id, createdAt: nowIso() };
      state.users.push(u);
    }
    u.name = name;
    u.role = ROLES[data.role] ? data.role : 'user';
    u.updatedAt = nowIso();
    addLog(existing ? 'edit' : 'add', (existing ? 'Изменён доступ ' : 'Добавлен доступ ') + u.id + ' · ' + u.name + ' — ' + roleLabel(u.role), '—', '—');
    save();
    return { ok: true, user: u };
  }

  /* назначить / снять админа Хаба (только администратор приложения) */
  function setUserRole(id, role) {
    const u = userById(id);
    if (!u) return { ok: false, errors: ['Пользователь не найден'] };
    if (!ROLES[role]) return { ok: false, errors: ['Неизвестная роль'] };
    if (u.role === role) return { ok: false, errors: ['Роль уже установлена'] };
    const from = roleLabel(u.role);
    u.role = role;
    u.updatedAt = nowIso();
    addLog('admin', 'Смена роли: ' + u.name + ' (' + u.id + ') — ' + from + ' → ' + roleLabel(role), '—', '—');
    save();
    return { ok: true, user: u };
  }

  function removeUser(id) {
    const u = userById(id);
    if (!u) return { ok: false, errors: ['Пользователь не найден'] };
    const adminsLeft = state.users.filter(function (x) {
      return x.role === 'app_admin';
    }).length;
    if (u.role === 'app_admin' && adminsLeft <= 1) {
      return { ok: false, errors: ['Должен остаться хотя бы один администратор приложения'] };
    }
    state.users = state.users.filter(function (x) {
      return x !== u;
    });
    addLog('remove', 'Удалён доступ ' + u.id + ' · ' + u.name, '—', '—');
    save();
    return { ok: true };
  }

  /* ------------------ статистика ------------------ */
  function hoursBetween(outIso, inIso) {
    return (new Date(inIso || Date.now()).getTime() - new Date(outIso).getTime()) / 3600000;
  }

  /* по шкафу: заполненность и статусы */
  function lockerStats() {
    return LOCKERS.map(function (locker) {
      const s = {
        locker: locker,
        slots: ROWS.length * COLS.length,
        occupied: 0,
        free: 0,
        in_stock: 0,
        issued: 0,
        repair: 0,
        seized: 0,
        bound: 0
      };
      ROWS.forEach(function (row) {
        COLS.forEach(function (col) {
          const d = deviceAt(locker, row, col);
          if (!d) {
            s.free += 1;
            return;
          }
          s.occupied += 1;
          if (s[d.status] !== undefined) s[d.status] += 1;
          if (d.employeeId) s.bound += 1;
        });
      });
      s.pct = Math.round((s.occupied / s.slots) * 100);
      return s;
    });
  }

  /* по устройству: операции и время на руках */
  function deviceStats(id) {
    const dev = deviceById(id);
    if (!dev) return null;
    const ops = sessionsOf(dev.id, 'device');
    let hours = 0;
    ops.forEach(function (o) {
      hours += hoursBetween(o.out, o.in);
    });
    return {
      device: dev,
      ops: ops,
      count: ops.length,
      totalHours: Math.round(hours),
      avgHours: ops.length ? Math.round(hours / ops.length) : 0,
      lastOut: ops.length ? ops[0].out : null,
      holder: dev.employeeId ? employeeById(dev.employeeId) : null
    };
  }

  /* по сотруднику: сколько получал и как долго держал */
  function employeeStats() {
    /* сотрудники + пользователи Хаба (они тоже получают ТСД) */
    const seen = {};
    const people = state.employees
      .concat(
        state.users
          .filter(function (u) {
            return !state.employees.some(function (e) {
              return normUp(e.id) === normUp(u.id);
            });
          })
          .map(function (u) {
            return { id: u.id, name: u.name, role: 'Пользователь Хаба', team: 'Хаб', synthetic: true };
          })
      )
      .filter(function (e) {
        const k = 'e' + normUp(e.id);
        if (seen[k]) return false;
        seen[k] = true;
        return true;
      });

    return people
      .map(function (e) {
        const ops = sessionsOf(e.id, 'employee');
        let hours = 0;
        ops.forEach(function (o) {
          hours += hoursBetween(o.out, o.in);
        });
        return {
          employee: e,
          count: ops.length,
          active: ops.filter(function (o) {
            return !o.in;
          }).length,
          totalHours: Math.round(hours),
          avgHours: ops.length ? Math.round(hours / ops.length) : 0,
          held: heldDeviceOf(e.id),
          lastOut: ops.length ? ops[0].out : null
        };
      })
      .sort(function (a, b) {
        return b.count - a.count;
      });
  }

  /* ------------------ подбор ТСД с учётом ротации ------------------ */
  /* когда устройство выходило в последний раз (0 — не брали никогда) */
  function lastUsedAt(id) {
    const ops = sessionsOf(id, 'device');
    return ops.length ? new Date(ops[0].out).getTime() : 0;
  }

  /* подобрать ТСД: дольше всего не использовался → получает его.
     Так устройства равномерно «расходятся» по смене (ротация). */
  function pickDeviceFor(empId, opts) {
    const model = opts && opts.model ? opts.model : null;
    const kinds = opts && opts.kind ? opts.kind : null;
    const pool = state.devices.filter(function (d) {
      if (d.status !== 'in_stock') return false;
      if (model && d.model !== model) return false;
      if (kinds && d.kind !== kinds) return false;
      return true;
    });
    if (!pool.length) return null;

    const ranked = pool
      .map(function (d) {
        return { dev: d, last: lastUsedAt(d.id), count: sessionsOf(d.id, 'device').length };
      })
      .sort(function (a, b) {
        /* 1) давность использования; 2) сколько раз брали; 3) стабильный случай */
        if (a.last !== b.last) return a.last - b.last;
        if (a.count !== b.count) return a.count - b.count;
        return a.dev.id < b.dev.id ? -1 : 1;
      });
    return ranked[0].dev;
  }
  /* ------------------ слияние состояний с других ПК ------------------ */
  /* Облако общее: кто-то добавил ТСД на другом ПК — здесь должно появиться.
     Правило: по каждой записи побеждает более свежая (updatedAt), пропавшие
     записи не удаляются (расхождения досылаются обратно при публикации). */
  function mergeById(localList, remoteList, idKey) {
    const map = {};
    localList.forEach(function (r) {
      map[r[idKey]] = r;
    });
    let added = 0;
    let updated = 0;
    (remoteList || []).forEach(function (r) {
      if (!r || !r[idKey]) return;
      const cur = map[r[idKey]];
      if (!cur) {
        map[r[idKey]] = r;
        localList.push(r);
        added += 1;
        return;
      }
      if (recency(r) > recency(cur)) {
        const idx = localList.indexOf(cur);
        if (idx > -1) localList[idx] = r;
        updated += 1;
      }
    });
    return { added: added, updated: updated };
  }

  function mergeRemote(remote) {
    if (!remote || typeof remote !== 'object') return { ok: false, added: 0, updated: 0 };
    let added = 0;
    let updated = 0;
    const r1 = mergeById(state.devices, remote.devices, 'id');
    const r2 = mergeById(state.employees, remote.employees, 'id');
    const r3 = mergeById(state.sessions, remote.sessions, 'id');
    const r4 = mergeById(state.users, remote.users, 'id');
    added = r1.added + r2.added + r3.added + r4.added;
    updated = r1.updated + r2.updated + r3.updated + r4.updated;
    /* запись только если реально что-то изменилось — без лишних сохранений */
    if (added || updated) save();
    return { ok: true, added: added, updated: updated };
  }

  /* снимок состояния для обмена между ПК */
  function serialize() {
    return JSON.parse(JSON.stringify(state));
  }

  /* восстановление из бэкапа: полностью заменяет рабочие данные снимком */
  function replaceState(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return { ok: false, errors: ['Снимок пустой или повреждён'] };
    const errors = [];
    if (!Array.isArray(snapshot.devices)) errors.push('в снимке нет устройств');
    if (errors.length) return { ok: false, errors: errors };
    state.devices = JSON.parse(JSON.stringify(snapshot.devices));
    state.employees = Array.isArray(snapshot.employees) ? JSON.parse(JSON.stringify(snapshot.employees)) : [];
    state.sessions = Array.isArray(snapshot.sessions) ? JSON.parse(JSON.stringify(snapshot.sessions)) : [];
    state.users = Array.isArray(snapshot.users) && snapshot.users.length
      ? JSON.parse(JSON.stringify(snapshot.users))
      : state.users;
    if (snapshot.settings && typeof snapshot.settings === 'object') {
      /* служебные настройки этого ПК (облако/URL) сохраняем */
      const keep = state.settings.gsheet;
      state.settings = JSON.parse(JSON.stringify(snapshot.settings));
      if (keep) state.settings.gsheet = keep;
    }
    state.logs = Array.isArray(snapshot.logs) ? JSON.parse(JSON.stringify(snapshot.logs)) : state.logs;
    save();
    return { ok: true, devices: state.devices.length, employees: state.employees.length, sessions: state.sessions.length };
  }

  /* ------------------ массовые операции ------------------ */
  /* список строк: "ID" или "ID;Модель;Тип" */
  function bulkLoad(listText, defaults) {
    const added = [];
    const skipped = [];
    const errors = [];
    const log = [];
    String(listText || '')
      .split(/[\r\n,]+/)
      .forEach(function (line) {
        const p = norm(line).split(/[;\t]/).map(function (x) {
          return norm(x);
        });
        const id = p[0];
        if (!id) return;
        const existing = deviceById(id);
        if (existing && existing.status === 'issued') {
          skipped.push(id + ' — на руках у сотрудника');
          return;
        }
        if (existing && deviceAt(existing.locker, existing.row, existing.col) === existing) {
          skipped.push(id + ' — уже в ячейке ' + cellText(existing.row, existing.col));
          return;
        }
        const free = freeCells();
        if (!free.length) {
          errors.push(id + ' — нет свободных ячеек');
          return;
        }
        const c = free[0];
        const res = upsertDevice({
          id: id,
          model: p[1] || (defaults && defaults.model) || (existing ? existing.model : '') || 'Без модели',
          kind: p[2] || (defaults && defaults.kind) || (existing ? existing.kind : 'other') || 'other',
          locker: c.locker,
          row: c.row,
          col: c.col,
          status: 'in_stock',
          employeeId: existing ? existing.employeeId : '',
          note: (existing && existing.note) || (defaults && defaults.note) || ''
        });
        if (res.ok) {
          added.push(id);
          log.push(id + ' → Шкаф ' + c.locker + ' ' + cellText(c.row, c.col));
        } else {
          errors.push(id + ' — ' + res.errors.join('; '));
        }
      });
    addLog('add', 'Массовая загрузка списком: загружено ' + added.length +
      (skipped.length ? ', пропущено ' + skipped.length : '') +
      (errors.length ? ', ошибок ' + errors.length : ''), '—', '—');
    save();
    return { added: added, skipped: skipped, errors: errors, log: log };
  }

  /* массовое изъятие списком ID */
  function bulkSeize(listText) {
    const done = [];
    const errors = [];
    String(listText || '')
      .split(/[\r\n,]+/)
      .forEach(function (line) {
        const id = norm(line);
        if (!id) return;
        const dev = deviceById(id);
        if (!dev) {
          errors.push(id + ' — не найдено');
          return;
        }
        if (dev.status === 'seized') {
          errors.push(id + ' — уже изъято');
          return;
        }
        const res = seizeDevice(id);
        if (res.ok) done.push(id);
        else errors.push(id + ' — ' + res.errors.join('; '));
      });
    addLog('seize', 'Массовое изъятие списком: изъято ' + done.length + (errors.length ? ', ошибок ' + errors.length : ''), '—', '—');
    save();
    return { done: done, errors: errors };
  }

  /* изъять всё из шкафа */
  function seizeLocker(locker) {
    const done = [];
    locker = parseInt(locker, 10);
    ROWS.forEach(function (row) {
      COLS.forEach(function (col) {
        const d = deviceAt(locker, row, col);
        if (d && d.status !== 'seized') {
          const res = seizeDevice(d.id);
          if (res.ok) done.push(d.id);
        }
      });
    });
    addLog('seize', 'Массовое изъятие: шкаф ' + locker + ' — изъято ' + done.length + ' устройств', '—', '—');
    save();
    return { done: done, errors: [] };
  }

  /* ------------------ ротация ------------------ */
  function rotate() {
    /* Ротация = перепривязка свободных устройств между сотрудниками внутри
       одной модели: устройства «кругом» переходят к следующему сотруднику.
       Физические ячейки сохраняются, а устройства «на руках» не трогаем —
       это гарантированно сохраняет правило «один ТСД у сотрудника». */
    const groups = {};
    state.devices.forEach(function (d) {
      if (!d.employeeId) return;
      if (d.status === 'issued' || d.status === 'seized') return;
      const key = d.model + '|' + d.kind;
      (groups[key] = groups[key] || []).push(d);
    });

    let changed = 0;
    const peopleTouched = {};
    Object.keys(groups).forEach(function (key) {
      const list = groups[key];
      const holders = list.map(function (d) {
        return d.employeeId;
      });
      if (holders.length < 2) return;
      const rotated = holders.slice(1).concat([holders[0]]);
      list.forEach(function (d, i) {
        const newHolder = rotated[i];
        if (newHolder !== d.employeeId) {
          const oldEmp = d.employeeId;
          d.employeeId = newHolder;
          d.updatedAt = nowIso();
          if (d.status === 'issued') d.dueAt = addDays(nowIso(), state.settings.rotationDays);
          peopleTouched[oldEmp] = true;
          peopleTouched[newHolder] = true;
          changed += 1;
        }
      });
    });

    addLog('rotate', 'Ротация закреплений выполнена: изменено ' + changed + ' привязок, затронуто сотрудников ' + Object.keys(peopleTouched).length, '—', '—');
    save();
    return { ok: true, changed: changed, people: Object.keys(peopleTouched).length };
  }

  function stats() {
    const s = {
      total: state.devices.length,
      in_stock: 0,
      issued: 0,
      repair: 0,
      seized: 0,
      bound: 0,
      freeCells: 0,
      employees: state.employees.length,
      sessions: state.sessions.length,
      openSessions: state.sessions.filter(function (x) { return !x.in; }).length
    };
    state.devices.forEach(function (d) {
      if (s[d.status] !== undefined) s[d.status] += 1;
      if (d.employeeId) s.bound += 1;
    });
    s.freeCells = freeCells().length;
    return s;
  }

  /* ------------------ экспорт / импорт ------------------ */
  function exportJSON() {
    return JSON.stringify(state, null, 2);
  }

  function importJSON(text) {
    try {
      const parsed = JSON.parse(text);
      if (!parsed || !Array.isArray(parsed.devices)) {
        return { ok: false, errors: ['Неверный формат бэкапа: нет массива devices'] };
      }
      state = migrate(parsed);
      addLog('admin', 'Импортирован бэкап: устройств ' + state.devices.length + ', сотрудников ' + state.employees.length, '—', '—');
      save();
      return { ok: true };
    } catch (e) {
      return { ok: false, errors: ['Ошибка разбора JSON: ' + e.message] };
    }
  }

  function resetDemo() {
    state = seed();
    save();
    return { ok: true };
  }

  load();

  global.WB = {
    ROWS: ROWS,
    COLS: COLS,
    DEFAULT_GS_URL: DEFAULT_GS_URL,
    LOCKERS: LOCKERS,
    CELLS_PER_ROW: CELLS_PER_ROW,
    DEVICES_PER_CELL: DEVICES_PER_CELL,
    KINDS: KINDS,
    STATUS: STATUS,
    DEMO_MODELS: DEMO_MODELS,
    get state() {
      return state;
    },
    settings: function () {
      return state.settings;
    },
    subscribe: function (fn) {
      listeners.push(fn);
      return function () {
        const i = listeners.indexOf(fn);
        if (i > -1) listeners.splice(i, 1);
      };
    },
    save: save,
    resetDemo: resetDemo,
    fmtDate: fmtDate,
    fmtDateTime: fmtDateTime,
    daysLeft: daysLeft,
    cellText: cellText,
    cellCode: cellCode,
    isCellCode: isCellCode,
    parseCellCode: parseCellCode,
    cellKey: cellKey,
    parseCell: parseCell,
    addDays: addDays,
    nowIso: nowIso,
    deviceById: deviceById,
    employeeById: employeeById,
    deviceAt: deviceAt,
    openSession: openSession,
    sessionsOf: sessionsOf,
    heldDeviceOf: heldDeviceOf,
    freeCells: freeCells,
    devicesOfEmployee: devicesOfEmployee,
    upsertDevice: upsertDevice,
    removeDevice: removeDevice,
    moveDevice: moveDevice,
    bindDevice: bindDevice,
    issueDevice: issueDevice,
    returnDevice: returnDevice,
    seizeDevice: seizeDevice,
    setRepair: setRepair,
    upsertEmployee: upsertEmployee,
    removeEmployee: removeEmployee,
    actor: actor,
    ROLES: ROLES,
    userById: userById,
    upsertUser: upsertUser,
    removeUser: removeUser,
    setUserRole: setUserRole,
    roleLabel: roleLabel,
    isAdminUser: isAdminUser,
    canManageAccess: canManageAccess,
    lockerStats: lockerStats,
    deviceStats: deviceStats,
    employeeStats: employeeStats,
    bulkLoad: bulkLoad,
    bulkSeize: bulkSeize,
    seizeLocker: seizeLocker,
    lastUsedAt: lastUsedAt,
    pickDeviceFor: pickDeviceFor,
    mergeRemote: mergeRemote,
    serialize: serialize,
    replaceState: replaceState,
    isAdmin: isAdminUser,
    updateSettings: updateSettings,
    rotate: rotate,
    stats: stats,
    addLog: addLog,
    exportJSON: exportJSON,
    importJSON: importJSON
  };
})(typeof window !== 'undefined' ? window : globalThis);
