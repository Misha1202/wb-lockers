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

  const STORAGE_KEY = 'wb_lockers_v1';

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

  function normUp(v) {
    return norm(v).toUpperCase();
  }

  function cellText(row, col) {
    return norm(row).toUpperCase() + '-' + col;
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
    persist(state);
    emit();
  }

  /* ------------------ демо-данные ------------------ */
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

  const DEMO_OPERATORS = [
    { id: '200001', name: 'Ковалёв Андрей Николаевич', role: 'Оператор выдачи' },
    { id: '200002', name: 'Гусева Ирина Павловна', role: 'Оператор выдачи' },
    { id: '200003', name: 'Соловьёв Максим Игоревич', role: 'Старший смены' },
    { id: '200004', name: 'Мельникова Ольга Викторовна', role: 'Оператор приёмки' }
  ];

  const DEMO_EMPLOYEES = [
    { id: '100001', name: 'Иванов Иван Иванович', role: 'Комплектатор', team: 'Отгрузка' },
    { id: '100002', name: 'Петрова Мария Сергеевна', role: 'Старший смены', team: 'Приёмка' },
    { id: '100003', name: 'Сидоров Алексей Петрович', role: 'Оператор ТСД', team: 'Приёмка' },
    { id: '100004', name: 'Кузнецова Елена Владимировна', role: 'Контролёр ОКК', team: 'Контроль' },
    { id: '100005', name: 'Смирнов Дмитрий Олегович', role: 'Водитель погрузчика', team: 'Хранение' },
    { id: '100006', name: 'Волкова Анна Андреевна', role: 'Упаковщик', team: 'Отгрузка' },
    { id: '100007', name: 'Николаев Сергей Игоревич', role: 'Логист', team: 'Логистика' },
    { id: '100008', name: 'Фёдорова Ольга Дмитриевна', role: 'Оператор WMS', team: 'Логистика' },
    { id: '100009', name: 'Морозов Артём Романович', role: 'Комплектатор', team: 'Отгрузка' },
    { id: '100010', name: 'Лебедева Наталья Павловна', role: 'Старший смены', team: 'Хранение' },
    { id: '100011', name: 'Павлов Кирилл Андреевич', role: 'Оператор ТСД', team: 'Приёмка' },
    { id: '100012', name: 'Козлова Виктория Сергеевна', role: 'Упаковщик', team: 'Упаковка' },
    { id: '100013', name: 'Новиков Максим Денисович', role: 'Комплектатор', team: 'Упаковка' },
    { id: '100014', name: 'Романова Софья Ильинична', role: 'Контролёр ОКК', team: 'Контроль' },
    { id: '100015', name: 'Егоров Вадим Олегович', role: 'Водитель погрузчика', team: 'Хранение' },
    { id: '100016', name: 'Тихонова Ксения Юрьевна', role: 'Оператор WMS', team: 'Логистика' }
  ];

  /* детерминированный ГПСЧ, чтобы демо-раскладка была стабильной */
  function makeRnd(seed) {    let s = seed || 20261212;
    return function () {
      s = (s * 1103515245 + 12345) % 2147483648;
      return s / 2147483648;
    };
  }

  function seed() {
    const rnd = makeRnd(20261212);
    const now = nowIso();
    const rotationDays = 30;
    const st = {
      version: 1,
      createdAt: now,
      settings: {
        campus: 'Склад оборудования · СЦ',
        adminIds: ['ADMIN-001', '909090'],
        rotationDays: rotationDays,
        autoResetSec: 10,
        gsheet: {
          url: DEFAULT_GS_URL,
          enabled: true,
          logOps: true,
          syncInventory: true,
          lastSync: null,
          lastResult: ''
        }
      },
      employees: DEMO_EMPLOYEES.map(function (e) {
        return { id: e.id, name: e.name, role: e.role, team: e.team, createdAt: now };
      }),
      operators: DEMO_OPERATORS.map(function (o) {
        return { id: o.id, name: o.name, role: o.role, createdAt: now };
      }),
      devices: [],
      logs: []
    };

    const counters = {};
    const loadPerEmployee = {};
    const caps = {};
    const issuedSeen = {};
    DEMO_EMPLOYEES.forEach(function (e) {
      caps[e.id] = 2 + Math.floor(rnd() * 3); /* 2–4 устройства на сотрудника */
      loadPerEmployee[e.id] = 0;
    });
    st.sessions = [];

    LOCKERS.forEach(function (locker) {
      ROWS.forEach(function (row) {
        COLS.forEach(function (col) {
          const r = rnd();
          if (r < 0.16) return; /* свободная ячейка */
          const m = DEMO_MODELS[Math.floor(rnd() * DEMO_MODELS.length)];
          const prefix = (KINDS[m.kind] || KINDS.other).prefix;
          counters[prefix] = (counters[prefix] || 0) + 1;
          const id = prefix + '-' + String(counters[prefix]).padStart(4, '0');

          const dev = {
            id: id,
            model: m.model,
            brand: m.brand,
            kind: m.kind,
            locker: locker,
            row: row,
            col: col,
            status: 'in_stock',
            employeeId: null,
            issuedAt: null,
            dueAt: null,
            note: '',
            updatedAt: now
          };

          /* ~62% устройств закреплено за сотрудниками */
          if (rnd() < 0.62) {
            for (let attempt = 0; attempt < 6; attempt++) {
              const emp = DEMO_EMPLOYEES[Math.floor(rnd() * DEMO_EMPLOYEES.length)];
              if (loadPerEmployee[emp.id] < caps[emp.id]) {
                dev.employeeId = emp.id;
                loadPerEmployee[emp.id] += 1;
                break;
              }
            }
          }

          /* часть закреплённых устройств уже "на руках" — но не больше одного на сотрудника */
          if (dev.employeeId && !issuedSeen[dev.employeeId] && rnd() < 0.5) {
            issuedSeen[dev.employeeId] = true;
            dev.status = 'issued';
            const issuedDaysAgo = Math.floor(rnd() * rotationDays);
            dev.issuedAt = addDays(now, -issuedDaysAgo);
            dev.dueAt = addDays(dev.issuedAt, rotationDays);
            st.sessions.push({
              id: 'ses_' + dev.id,
              deviceId: dev.id,
              employeeId: dev.employeeId,
              out: dev.issuedAt,
              outBy: DEMO_OPERATORS[Math.floor(rnd() * DEMO_OPERATORS.length)].name,
              in: null,
              inBy: null
            });
          } else if (!dev.employeeId && rnd() < 0.05) {
            dev.status = 'repair';
          }

          st.devices.push(dev);
        });
      });
    });

    /* завершённые операции «кто когда получил и когда сдал» */
    for (let i = 0; i < 24; i++) {
      const d = st.devices[Math.floor(rnd() * st.devices.length)];
      const e = st.employees[Math.floor(rnd() * st.employees.length)];
      const outDaysAgo = 3 + Math.floor(rnd() * 40);
      const durHours = 2 + Math.floor(rnd() * 26);
      const out = addDays(now, -outDaysAgo);
      st.sessions.push({
        id: 'ses_h' + i,
        deviceId: d.id,
        employeeId: e.id,
        out: out,
        outBy: DEMO_OPERATORS[Math.floor(rnd() * DEMO_OPERATORS.length)].name,
        in: new Date(new Date(out).getTime() + durHours * 3600000).toISOString(),
        inBy: DEMO_OPERATORS[Math.floor(rnd() * DEMO_OPERATORS.length)].name
      });
    }

    /* короткий журнал операций */
    const sampleLogs = [
      { type: 'issue', text: 'Выдача {dev} сотруднику {emp}' },
      { type: 'return', text: 'Возврат {dev} в ячейку' },
      { type: 'issue', text: 'Выдача {dev} сотруднику {emp}' },
      { type: 'rotate', text: 'Плановая ротация закреплений выполнена' }
    ];
    sampleLogs.forEach(function (l, i) {
      const d = st.devices[Math.floor(rnd() * st.devices.length)];
      const e = st.employees[Math.floor(rnd() * st.employees.length)];
      st.logs.push({
        id: 'log' + i + '_' + Math.floor(rnd() * 1e6),
        ts: addDays(now, -(i + 1) * 0.6),
        type: l.type,
        device: d ? d.id : '—',
        employee: e ? e.id : '—',
        text: l.text.replace('{dev}', d ? d.id : '—').replace('{emp}', e ? e.id + ' · ' + e.name : '—')
      });
    });

    return st;
  }

  function migrate(st) {
    if (!st.settings) st.settings = seed().settings;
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
    if (!Array.isArray(st.operators)) st.operators = seed().operators;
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
    return (
      state.employees.find(function (e) {
        return normUp(e.id) === key;
      }) || null
    );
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

  function sessionsOf(what) {
    const key = normUp(what);
    return state.sessions
      .filter(function (s) {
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
    if (!existing && deviceById(id)) errors.push('Устройство ' + id + ' уже существует');
    if (!errors.length && !requireCellFree(row, col, locker, id)) {
      errors.push('Ячейка ' + locker + ' / ' + cellText(row, col) + ' уже занята (' + deviceAt(locker, row, col).id + ')');
    }

    const empId = norm(data.employeeId) || null;
    if (empId && !employeeById(empId)) errors.push('Сотрудник ' + empId + ' не найден');

    if (errors.length) return { ok: false, errors: errors };

    const nowT = nowIso();
    let dev = existing;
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
      inBy: null
    });

    addLog('issue', 'Выдача ' + dev.model + ' (' + dev.id + ') сотруднику ' + emp.id + ' · ' + emp.name + ' — ячейка ' + dev.locker + ' / ' + cellText(dev.row, dev.col), dev.id, emp.id);
    save();
    return { ok: true, device: dev };
  }

  function returnDevice(id) {
    const dev = deviceById(id);
    if (!dev) return { ok: false, errors: ['Устройство не найдено'] };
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
    if (!existing && id && employeeById(id)) errors.push('Сотрудник с ID ' + id + ' уже существует');
    if (!existing && state.settings.adminIds.some(function (a) { return normUp(a) === normUp(id); })) {
      errors.push('ID ' + id + ' зарезервирован для администратора');
    }
    if (errors.length) return { ok: false, errors: errors };

    let emp = existing;
    if (!emp) {
      emp = { id: id, createdAt: nowIso() };
      state.employees.push(emp);
    }
    emp.name = name;
    emp.role = norm(data.role) || '';
    emp.team = norm(data.team) || '';
    addLog(existing ? 'edit' : 'add', (existing ? 'Изменён сотрудник ' : 'Добавлен сотрудник ') + emp.id + ' · ' + emp.name, '—', emp.id);
    save();
    return { ok: true, employee: emp };
  }

  function removeEmployee(id) {
    const emp = employeeById(id);
    if (!emp) return { ok: false, errors: ['Сотрудник не найден'] };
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

  function isAdmin(id) {
    const key = normUp(id);
    return state.settings.adminIds.some(function (a) {
      return normUp(a) === key;
    });
  }

  function addAdminId(id) {
    const v = normUp(id);
    if (!v) return { ok: false, errors: ['Введите ID администратора'] };
    if (isAdmin(v)) return { ok: false, errors: ['Такой админский ID уже добавлен'] };
    if (employeeById(v)) return { ok: false, errors: ['ID занят сотрудником'] };
    state.settings.adminIds.push(v);
    addLog('admin', 'Добавлен админский ID ' + v, '—', v);
    save();
    return { ok: true };
  }

  function removeAdminId(id) {
    const v = normUp(id);
    if (state.settings.adminIds.length <= 1) return { ok: false, errors: ['Должен остаться хотя бы один админский ID'] };
    state.settings.adminIds = state.settings.adminIds.filter(function (a) {
      return normUp(a) !== v;
    });
    addLog('admin', 'Удалён админский ID ' + v, '—', v);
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
      if (isNaN(n2) || n2 < 3 || n2 > 120) return { ok: false, errors: ['Авто-сброс: 3–120 секунд'] };
      s.autoResetSec = n2;
    }
    addLog('admin', 'Обновлены настройки системы', '—', '—');
    save();
    return { ok: true };
  }

  /* ------------------ операторы смены ------------------ */
  function operatorById(id) {
    const key = normUp(id);
    return (
      state.operators.find(function (o) {
        return normUp(o.id) === key;
      }) || null
    );
  }

  function upsertOperator(data) {
    const errors = [];
    const id = norm(data.id);
    const name = norm(data.name);
    if (!id) errors.push('Не указан ID бейджа оператора');
    if (!name) errors.push('Не указано имя оператора');
    const existing = operatorById(id);
    if (!existing && id && operatorById(id)) errors.push('Оператор с ID ' + id + ' уже есть');
    if (id && employeeById(id)) errors.push('ID ' + id + ' уже занят сотрудником склада');
    if (errors.length) return { ok: false, errors: errors };

    let op = existing;
    if (!op) {
      op = { id: id, createdAt: nowIso() };
      state.operators.push(op);
    }
    op.name = name;
    op.role = norm(data.role) || 'Оператор';
    addLog(existing ? 'edit' : 'add', (existing ? 'Изменён оператор ' : 'Добавлен оператор ') + op.id + ' · ' + op.name, '—', '—');
    save();
    return { ok: true, operator: op };
  }

  function removeOperator(id) {
    const op = operatorById(id);
    if (!op) return { ok: false, errors: ['Оператор не найден'] };
    if (state.operators.length <= 1) return { ok: false, errors: ['Должен остаться хотя бы один оператор'] };
    state.operators = state.operators.filter(function (o) {
      return o !== op;
    });
    addLog('remove', 'Удалён оператор ' + op.id + ' · ' + op.name, '—', '—');
    save();
    return { ok: true };
  }

  /* ------------------ ротация ------------------ */
  function rotate() {
    /* Ротация = перепривязка устройств между сотрудниками внутри одной
       модели: устройства «кругом» переходят к следующему сотруднику.
       Физические ячейки за устройствами сохраняются. */
    const groups = {};
    state.devices.forEach(function (d) {
      if (!d.employeeId) return;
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
    operatorById: operatorById,
    upsertOperator: upsertOperator,
    removeOperator: removeOperator,
    isAdmin: isAdmin,
    addAdminId: addAdminId,
    removeAdminId: removeAdminId,
    updateSettings: updateSettings,
    rotate: rotate,
    stats: stats,
    addLog: addLog,
    exportJSON: exportJSON,
    importJSON: importJSON
  };
})(typeof window !== 'undefined' ? window : globalThis);
