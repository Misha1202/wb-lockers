/* ============================================================
   WB LOCKERS — админ-панель: вход по админскому ID,
   управление устройствами и сотрудниками, загрузка (bulk),
   ротация, журнал, настройки.
   ============================================================ */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (v) =>
    String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const TABS = [
    { id: 'overview', label: 'Обзор', icon: 'chart' },
    { id: 'devices', label: 'Устройства', icon: 'box' },
    { id: 'employees', label: 'Сотрудники', icon: 'users' },
    { id: 'import', label: 'Загрузка', icon: 'upload' },
    { id: 'rotation', label: 'Ротация', icon: 'rotate' },
    { id: 'gsheet', label: 'Google Таблицы', icon: 'sheet' },
    { id: 'logs', label: 'Журнал', icon: 'history' },
    { id: 'settings', label: 'Настройки', icon: 'gear' }
  ];

  let adminId = null;
  let tab = 'overview';
  const filters = { deviceSearch: '', deviceLocker: '', deviceStatus: '', deviceModel: '', logType: '' };

  /* ------------------ вход / выход ------------------ */
  function openAdmin() {
    $('adminSection').hidden = false;
    document.body.style.overflow = 'hidden';
    $('loginIcon').innerHTML = ICONS.get('lock', 30);
    $('adminIdIcon').innerHTML = ICONS.get('key', 20);
    $('adminBadgeIcon').innerHTML = ICONS.get('shield', 22);
    $('btnAdminHome').innerHTML = ICONS.get('grid', 19) + ' Главный экран';
    $('btnLogout').innerHTML = ICONS.get('logout', 19) + ' Выйти';

    const saved = sessionStorage.getItem('wb_lockers_admin');
    if (saved && WB.isAdmin(saved)) {
      adminId = saved;
      showShell();
    } else {
      $('adminLogin').hidden = false;
      $('adminShell').hidden = true;
      setTimeout(() => $('adminIdInput').focus(), 80);
    }
  }

  function closeAdmin() {
    $('adminSection').hidden = true;
    document.body.style.overflow = '';
  }

  function showShell() {
    $('adminLogin').hidden = true;
    $('adminShell').hidden = false;
    $('adminBadgeId').textContent = 'ID: ' + adminId;
    window.__WB_OPERATOR = 'админ ' + adminId;
    renderNav();
    renderTab();
  }

  function renderNav() {
    const counts = {
      devices: WB.state.devices.length,
      employees: WB.state.employees.length,
      logs: WB.state.logs.length
    };
    $('adminNav').innerHTML = TABS.map(
      (t) => '<button class="nav-btn' + (t.id === tab ? ' is-active' : '') + '" type="button" data-tab="' + t.id + '">' +
        ICONS.get(t.icon, 19) + ' ' + t.label +
        (counts[t.id] !== undefined ? '<span class="nav-count">' + counts[t.id] + '</span>' : '') +
        '</button>'
    ).join('');
    $('adminNav').querySelectorAll('.nav-btn').forEach((btn) =>
      btn.addEventListener('click', () => {
        tab = btn.dataset.tab;
        renderNav();
        renderTab();
      })
    );
  }

  /* ------------------ рендер вкладок ------------------ */
  function renderTab() {
    const main = $('adminMain');
    if (tab === 'overview') main.innerHTML = tabOverview();
    else if (tab === 'devices') main.innerHTML = tabDevices();
    else if (tab === 'employees') main.innerHTML = tabEmployees();
    else if (tab === 'import') main.innerHTML = tabImport();
    else if (tab === 'rotation') main.innerHTML = tabRotation();
    else if (tab === 'gsheet') main.innerHTML = tabGSheet();
    else if (tab === 'logs') main.innerHTML = tabLogs();
    else if (tab === 'settings') main.innerHTML = tabSettings();
    bindTab();
  }

  function head(title, sub, actionsHtml) {
    return (
      '<div class="admin-head"><div><h1 class="admin-title">' + title + '</h1>' +
      '<p class="admin-sub">' + sub + '</p></div><div class="grow"></div>' +
      (actionsHtml || '') + '</div>'
    );
  }

  /* ----- Обзор ----- */
  function tabOverview() {
    const s = WB.stats();
    const byModel = {};
    WB.state.devices.forEach((d) => (byModel[d.model] = (byModel[d.model] || 0) + 1));
    const models = Object.keys(byModel).sort((a, b) => byModel[b] - byModel[a]);
    const max = models.length ? byModel[models[0]] : 1;

    return (
      head('Обзор', 'Состояние оборудования в шкафах на ' + WB.fmtDateTime(WB.nowIso()) +
        '<br><span style="opacity:.7">Вы вошли как администратор ' + esc(adminId) + '</span>',
        '<button class="btn btn--primary" data-act="add-device">' + ICONS.get('plus', 17) + ' Добавить устройство</button>') +
      '<div class="stat-cards">' +
      statCard('Всего устройств', s.total, 'занято ячеек ' + (168 - s.freeCells) + ' из 168', 'info') +
      statCard('В шкафу', s.in_stock, 'готовы к выдаче', 'ok') +
      statCard('На руках', s.issued, 'у сотрудников', 'warn') +
      statCard('В ремонте', s.repair, 'недоступны', 'bad') +
      statCard('Сотрудников', s.employees, 'закреплено устройств: ' + s.bound, 'violet') +
      '</div>' +
      '<div class="split">' +
      '<div class="card"><h3 class="card-title">' + ICONS.get('chart', 18) + ' Модели оборудования</h3><div class="bar-list">' +
      (models.length
        ? models.slice(0, 9).map((m) => {
            const pct = Math.round((byModel[m] / max) * 100);
            return '<div class="bar-item"><span>' + esc(m) + '</span><div class="bar-track"><div class="bar-fill" style="width:' + pct + '%"></div></div><span class="bar-num">' + byModel[m] + '</span></div>';
          }).join('')
        : '<div class="empty">Устройства не загружены</div>') +
      '</div></div>' +
      '<div class="card"><h3 class="card-title">' + ICONS.get('history', 18) + ' Последние операции</h3><div class="log-list">' +
      (WB.state.logs.length
        ? WB.state.logs.slice(0, 7).map(logItemHtml).join('')
        : '<div class="empty">Журнал пуст</div>') +
      '</div></div>' +
      '</div>'
    );
  }

  function statCard(label, value, foot, tone) {
    const glow = { info: 'rgba(46,230,255,0.24)', ok: 'rgba(61,255,176,0.22)', warn: 'rgba(255,194,77,0.22)', bad: 'rgba(255,77,109,0.22)', violet: 'rgba(124,92,255,0.24)' }[tone] || 'rgba(46,230,255,0.2)';
    return (
      '<div class="stat-card" style="--stat-glow:' + glow + '">' +
      '<div class="stat-label">' + label + '</div>' +
      '<div class="stat-value">' + value + '</div>' +
      '<div class="stat-foot">' + foot + '</div></div>'
    );
  }

  function logItemHtml(l) {
    return (
      '<div class="log-item"><span class="log-dot log-dot--' + esc(l.type) + '"></span>' +
      '<div><div>' + esc(l.text) + '</div>' +
      '<div class="log-time">' + WB.fmtDateTime(l.ts) + (l.device && l.device !== '—' ? ' · ' + esc(l.device) : '') + '</div></div></div>'
    );
  }

  /* ----- Устройства ----- */
  function tabDevices() {
    const models = Array.from(new Set(WB.state.devices.map((d) => d.model))).sort();
    const list = WB.state.devices.filter((d) => {
      const q = filters.deviceSearch.trim().toLowerCase();
      if (q && !(d.id.toLowerCase().includes(q) || d.model.toLowerCase().includes(q) || (d.note || '').toLowerCase().includes(q))) return false;
      if (filters.deviceLocker && String(d.locker) !== filters.deviceLocker) return false;
      if (filters.deviceStatus && d.status !== filters.deviceStatus) return false;
      if (filters.deviceModel && d.model !== filters.deviceModel) return false;
      return true;
    });

    return (
      head('Устройства', 'Всего ' + WB.state.devices.length + ' · показано ' + list.length,
        '<button class="btn btn--primary" data-act="add-device">' + ICONS.get('plus', 17) + ' Добавить</button>' +
        '<button class="btn btn--ghost" data-act="export">' + ICONS.get('download', 17) + ' Экспорт</button>') +
      '<div class="filters">' +
      '<div class="input-wrap">' + ICONS.get('search', 18) + '<input id="flDeviceSearch" placeholder="Поиск по ID, модели, заметке" value="' + esc(filters.deviceSearch) + '"></div>' +
      '<select class="select" id="flLocker" style="width:auto"><option value="">Все шкафы</option>' +
      WB.LOCKERS.map((l) => '<option value="' + l + '"' + (filters.deviceLocker === String(l) ? ' selected' : '') + '>Шкаф ' + l + '</option>').join('') + '</select>' +
      '<select class="select" id="flStatus" style="width:auto"><option value="">Все статусы</option>' +
      Object.keys(WB.STATUS).map((k) => '<option value="' + k + '"' + (filters.deviceStatus === k ? ' selected' : '') + '>' + WB.STATUS[k].label + '</option>').join('') + '</select>' +
      '<select class="select" id="flModel" style="width:auto"><option value="">Все модели</option>' +
      models.map((m) => '<option value="' + esc(m) + '"' + (filters.deviceModel === m ? ' selected' : '') + '>' + esc(m) + '</option>').join('') + '</select>' +
      '</div>' +
      (list.length
        ? '<div class="table-wrap"><table class="table"><thead><tr>' +
          '<th>ID устройства</th><th>Модель</th><th>Ячейка</th><th>Статус</th><th>Сотрудник</th><th>Ротация</th><th></th>' +
          '</tr></thead><tbody>' +
          list
            .slice(0, 300)
            .map((d) => {
              const emp = d.employeeId ? WB.employeeById(d.employeeId) : null;
              const rot = WB.daysLeft(d.dueAt);
              return (
                '<tr><td class="mono">' + esc(d.id) + '</td>' +
                '<td>' + ICONS.forKind(d.kind, 16) + ' ' + esc(d.model) + '</td>' +
                '<td class="mono">Ш' + d.locker + ' · ' + WB.cellText(d.row, d.col) + '</td>' +
                '<td><span class="badge badge--' + WB.STATUS[d.status].tone + '">' + WB.STATUS[d.status].label + '</span></td>' +
                '<td>' + (emp ? esc(emp.name) + ' <span class="mono" style="opacity:.6">(' + esc(emp.id) + ')</span>' : '<span style="opacity:.5">—</span>') + '</td>' +
                '<td>' + (d.dueAt ? (rot < 0 ? '<span class="badge badge--warn">просрочена</span>' : 'через ' + rot + ' дн.') : '—') + '</td>' +
                '<td><div class="table-actions">' +
                '<button class="btn btn--ghost btn--sm" data-act="edit-device" data-id="' + esc(d.id) + '">' + ICONS.get('edit', 15) + '</button>' +
                '<button class="btn btn--danger btn--sm" data-act="del-device" data-id="' + esc(d.id) + '">' + ICONS.get('trash', 15) + '</button>' +
                '</div></td></tr>'
              );
            })
            .join('') +
          '</tbody></table></div>'
        : '<div class="empty">Ничего не найдено. Измените фильтры или добавьте устройство.</div>')
    );
  }

  /* ----- Сотрудники ----- */
  function tabEmployees() {
    return (
      head('Сотрудники', 'База сотрудников и закреплённое оборудование',
        '<button class="btn btn--primary" data-act="add-employee">' + ICONS.get('plus', 17) + ' Добавить</button>') +
      '<div class="table-wrap"><table class="table"><thead><tr>' +
      '<th>ID</th><th>ФИО</th><th>Должность / команда</th><th>Закреплено</th><th>На руках</th><th></th>' +
      '</tr></thead><tbody>' +
      WB.state.employees.map((e) => {
        const devs = WB.devicesOfEmployee(e.id);
        const issued = devs.filter((d) => d.status === 'issued').length;
        return (
          '<tr><td class="mono">' + esc(e.id) + '</td>' +
          '<td>' + esc(e.name) + '</td>' +
          '<td style="opacity:.75">' + esc([e.role, e.team].filter(Boolean).join(' · ') || '—') + '</td>' +
          '<td>' + (devs.length ? devs.map((d) => '<span class="badge badge--info" style="margin:2px">' + esc(d.id) + '</span>').join('') : '<span style="opacity:.5">нет</span>') + '</td>' +
          '<td class="mono">' + issued + '</td>' +
          '<td><div class="table-actions">' +
          '<button class="btn btn--ghost btn--sm" data-act="edit-employee" data-id="' + esc(e.id) + '">' + ICONS.get('edit', 15) + '</button>' +
          '<button class="btn btn--danger btn--sm" data-act="del-employee" data-id="' + esc(e.id) + '">' + ICONS.get('trash', 15) + '</button>' +
          '</div></td></tr>'
        );
      }).join('') +
      '</tbody></table></div>'
    );
  }

  /* ----- Загрузка / импорт ----- */
  function tabImport() {
    return (
      head('Загрузка оборудования', 'Массовое добавление устройств в шкафы через CSV или файл') +
      '<div class="split">' +
      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('upload', 18) + ' Массовая загрузка (CSV)</h3>' +
      '<div class="hint-box" style="margin-bottom:12px">Формат строки: <code>ID;Модель;Тип;Шкаф;Ячейка;Сотрудник;Примечание</code><br>' +
      'Тип: <code>td | scanner | phone | tablet | laptop | radio | other</code>. Шкаф и ячейку можно не указывать — система займёт первую свободную. Пример:<br>' +
      '<code>TSD-9001;Zebra TC52;td;1;A-3;100001;смена 1</code></div>' +
      '<textarea class="textarea" id="bulkText" placeholder="TSD-9001;Zebra TC52;td;1;A-3;;&#10;SCN-9002;Zebra DS2278;scanner;2;C-7;100002;"></textarea>' +
      '<div class="form-row" style="margin-top:12px">' +
      '<button class="btn btn--primary" data-act="bulk-add">' + ICONS.get('upload', 17) + ' Загрузить устройства</button>' +
      '<label class="btn btn--ghost">' + ICONS.get('upload', 17) + ' Файл CSV<input type="file" id="bulkFile" accept=".csv,.txt" style="display:none"></label>' +
      '</div>' +
      '<div id="bulkReport" style="margin-top:12px"></div>' +
      '</div>' +
      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('save', 18) + ' Резервная копия</h3>' +
      '<p class="admin-sub" style="margin-top:0">Все данные хранятся в браузере. Сохраните бэкап, чтобы перенести базу на другой компьютер или не потерять её.</p>' +
      '<div class="form-row">' +
      '<button class="btn btn--primary" data-act="export">' + ICONS.get('download', 17) + ' Скачать JSON</button>' +
      '<label class="btn btn--ghost">' + ICONS.get('upload', 17) + ' Загрузить JSON<input type="file" id="jsonFile" accept=".json,application/json" style="display:none"></label>' +
      '</div>' +
      '<div class="hint-box hint-box--warn" style="margin-top:16px">' + ICONS.get('warn', 16) + ' Возврат к демо-данным удалит текущую базу.' +
      '<div style="margin-top:10px"><button class="btn btn--danger btn--sm" data-act="reset-demo">Сбросить к демо-данным</button></div></div>' +
      '</div>' +
      '</div>'
    );
  }

  /* ----- Ротация ----- */
  function tabRotation() {
    const st = WB.state;
    const overdue = st.devices.filter((d) => d.dueAt && WB.daysLeft(d.dueAt) < 0).length;
    const soon = st.devices.filter((d) => d.dueAt && WB.daysLeft(d.dueAt) >= 0 && WB.daysLeft(d.dueAt) <= 7).length;
    return (
      head('Ротация оборудования', 'Плановая перепривязка устройств между сотрудниками') +
      '<div class="split">' +
      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('rotate', 18) + ' Как работает ротация</h3>' +
      '<p class="admin-sub" style="margin-top:0">Каждое устройство привязано к своей ячейке — при ротации ячейки не меняются. ' +
      'Меняется только закрепление: устройства одной модели «кругом» переходят к следующим сотрудникам. ' +
      'Так оборудование не приживается у одного человека и равномерно изнашивается.</p>' +
      '<div class="stat-cards" style="margin:16px 0">' +
      statCard('Просрочена', overdue, 'ротация просрочена', 'bad') +
      statCard('Ближайшая неделя', soon, 'подойдут в срок', 'warn') +
      statCard('Период', st.settings.rotationDays + ' дн.', 'между ротациями', 'info') +
      '</div>' +
      '<form id="rotationForm" class="form-row" style="align-items:flex-end">' +
      '<div class="field" style="max-width:220px"><label class="field-label" for="setRotDays">Период ротации, дней</label>' +
      '<input class="input" id="setRotDays" type="number" min="1" max="365" value="' + st.settings.rotationDays + '"></div>' +
      '<button class="btn btn--ghost" type="submit">' + ICONS.get('save', 17) + ' Сохранить период</button>' +
      '<button class="btn btn--primary" type="button" data-act="run-rotation">' + ICONS.get('zap', 17) + ' Запустить ротацию сейчас</button>' +
      '</form>' +
      '</div>' +
      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('info', 18) + ' Статус</h3>' +
      '<div class="hint-box">Закреплено устройств: <b>' + WB.stats().bound + '</b><br>На руках: <b>' + WB.stats().issued + '</b><br>' +
      'Сотрудников в базе: <b>' + st.employees.length + '</b></div>' +
      '<div class="log-list" style="margin-top:14px">' +
      st.logs.filter((l) => l.type === 'rotate').slice(0, 5).map(logItemHtml).join('') +
      '</div></div>' +
      '</div>'
    );
  }

  /* ----- Журнал ----- */
  function tabLogs() {
    const types = [
      ['', 'Все операции'], ['issue', 'Выдачи'], ['return', 'Возвраты'], ['rotate', 'Ротации'],
      ['add', 'Добавления'], ['edit', 'Изменения'], ['remove', 'Удаления'], ['repair', 'Ремонт'], ['admin', 'Администрирование']
    ];
    const list = WB.state.logs.filter((l) => !filters.logType || l.type === filters.logType);
    return (
      head('Журнал операций', 'Всего записей: ' + WB.state.logs.length,
        '<button class="btn btn--danger" data-act="clear-logs">' + ICONS.get('trash', 17) + ' Очистить журнал</button>') +
      '<div class="filters">' +
      '<select class="select" id="flLogType" style="width:auto">' +
      types.map((t) => '<option value="' + t[0] + '"' + (filters.logType === t[0] ? ' selected' : '') + '>' + t[1] + '</option>').join('') +
      '</select></div>' +
      (list.length ? '<div class="log-list">' + list.slice(0, 200).map(logItemHtml).join('') + '</div>' : '<div class="empty">Записей нет</div>')
    );
  }

  /* ----- Настройки ----- */
  function tabSettings() {
    const s = WB.settings();
    return (
      head('Настройки', 'Параметры системы и доступы') +
      '<div class="split">' +
      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('gear', 18) + ' Общие параметры</h3>' +
      '<form id="settingsForm" class="form-grid">' +
      '<div class="field"><label class="field-label" for="setCampus">Название площадки</label>' +
      '<input class="input" id="setCampus" value="' + esc(s.campus) + '"></div>' +
      '<div class="field"><label class="field-label" for="setReset">Автосброс экрана, сек</label>' +
      '<input class="input" id="setReset" type="number" min="3" max="120" value="' + s.autoResetSec + '"></div>' +
      '<div class="field"><label class="field-label" for="setRotDays2">Период ротации, дней</label>' +
      '<input class="input" id="setRotDays2" type="number" min="1" max="365" value="' + s.rotationDays + '"></div>' +
      '<div class="field" style="justify-content:flex-end"><button class="btn btn--primary" type="submit">' + ICONS.get('save', 17) + ' Сохранить</button></div>' +
      '</form></div>' +
      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('key', 18) + ' Админские ID</h3>' +
      '<div class="form-row" style="margin-bottom:12px">' +
      '<input class="input" id="newAdminId" placeholder="Новый админский ID" style="flex:1">' +
      '<button class="btn btn--primary" data-act="add-admin">' + ICONS.get('plus', 17) + ' Добавить</button>' +
      '</div>' +
      s.adminIds.map((a) =>
        '<div class="log-item" style="align-items:center">' + ICONS.get('shield', 17) +
        '<b class="mono" style="flex:1">' + esc(a) + '</b>' +
        '<button class="btn btn--danger btn--sm" data-act="del-admin" data-id="' + esc(a) + '">' + ICONS.get('trash', 15) + '</button></div>'
      ).join('') +
      '<div class="hint-box" style="margin-top:14px">Вход в админ-панель — только по этим ID. Изменение через главный экран невозможно.</div>' +
      '</div></div>'
    );
  }

  /* ------------------ формы: устройство и сотрудник ------------------ */
  function deviceModal(existingId) {
    const d = existingId ? WB.deviceById(existingId) : null;
    const free = WB.freeCells();
    const cellOptions = (selectedLocker, selectedRow, selectedCol) => {
      return (
        '<div class="field"><label class="field-label">Шкаф</label><select class="select" id="devLocker">' +
        WB.LOCKERS.map((l) => '<option value="' + l + '"' + (selectedLocker === l ? ' selected' : '') + '>Шкаф ' + l + '</option>').join('') +
        '</select></div>' +
        '<div class="field"><label class="field-label">Ряд</label><select class="select" id="devRow">' +
        WB.ROWS.map((r) => '<option value="' + r + '"' + (selectedRow === r ? ' selected' : '') + '>Ряд ' + r + '</option>').join('') +
        '</select></div>' +
        '<div class="field"><label class="field-label">Позиция (1–12)</label><select class="select" id="devCol">' +
        WB.COLS.map((c) => '<option value="' + c + '"' + (selectedCol === c ? ' selected' : '') + '>' + c + '</option>').join('') +
        '</select></div>'
      );
    };

    UI.openModal(
      d ? 'Устройство ' + d.id : 'Новое устройство',
      d ? 'Изменение карточки оборудования' : 'Доступно свободных ячеек: ' + free.length,
      '<form id="deviceForm"><div class="form-grid">' +
      '<div class="field"><label class="field-label" for="devId">ID (серийный номер)</label>' +
      '<input class="input" id="devId" value="' + esc(d ? d.id : '') + '" placeholder="TSD-9001"></div>' +
      '<div class="field"><label class="field-label" for="devModel">Модель</label>' +
      '<input class="input" id="devModel" list="modelList" value="' + esc(d ? d.model : '') + '" placeholder="Zebra TC52">' +
      '<datalist id="modelList">' + WB.DEMO_MODELS.map((m) => '<option value="' + esc(m.model) + '">').join('') + '</datalist></div>' +
      '<div class="field"><label class="field-label" for="devKind">Тип</label><select class="select" id="devKind">' +
      Object.keys(WB.KINDS).map((k) => '<option value="' + k + '"' + (d && d.kind === k ? ' selected' : '') + '>' + WB.KINDS[k].label + '</option>').join('') +
      '</select></div>' +
      cellOptions(d ? d.locker : 1, d ? d.row : 'A', d ? d.col : 1) +
      '<div class="field"><label class="field-label" for="devEmp">Закрепить за сотрудником</label><select class="select" id="devEmp">' +
      '<option value="">— не закреплен —</option>' +
      WB.state.employees.map((e) => '<option value="' + esc(e.id) + '"' + (d && d.employeeId === e.id ? ' selected' : '') + '>' + esc(e.name) + ' (' + esc(e.id) + ')</option>').join('') +
      '</select></div>' +
      '<div class="field"><label class="field-label" for="devStatus">Статус</label><select class="select" id="devStatus">' +
      Object.keys(WB.STATUS).map((k) => '<option value="' + k + '"' + (d && d.status === k ? ' selected' : '') + '>' + WB.STATUS[k].label + '</option>').join('') +
      '</select></div>' +
      '</div>' +
      '<div class="field" style="margin-top:12px"><label class="field-label" for="devNote">Примечание</label>' +
      '<input class="input" id="devNote" value="' + esc(d ? d.note : '') + '"></div>' +
      '<div class="modal-actions" style="margin-top:16px">' +
      '<button class="btn btn--ghost" type="button" data-act="auto-cell">Подобрать свободную ячейку</button>' +
      '<button class="btn btn--ghost" type="button" id="modalCancel">Отмена</button>' +
      '<button class="btn btn--primary" type="submit">' + ICONS.get('save', 17) + ' Сохранить</button>' +
      '</div></form>'
    );

    $('deviceForm').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const res = WB.upsertDevice({
        id: $('devId').value,
        model: $('devModel').value,
        kind: $('devKind').value,
        locker: $('devLocker').value,
        row: $('devRow').value,
        col: $('devCol').value,
        employeeId: $('devEmp').value,
        status: $('devStatus').value,
        note: $('devNote').value
      });
      if (!res.ok) {
        UI.toast('Не удалось сохранить', res.errors.join('. '), true);
        return;
      }
      UI.closeModal();
      UI.toast('Сохранено', 'Устройство ' + res.device.id + ' · Шкаф ' + res.device.locker + ' / ' + WB.cellText(res.device.row, res.device.col));
      renderTab();
    });

    $('deviceForm').querySelector('[data-act="auto-cell"]').addEventListener('click', () => {
      const f = WB.freeCells();
      if (!f.length) {
        UI.toast('Нет свободных ячеек', 'Все 168 слотов заняты', true);
        return;
      }
      const c = f[Math.floor(Math.random() * f.length)];
      $('devLocker').value = c.locker;
      $('devRow').value = c.row;
      $('devCol').value = c.col;
    });

    $('modalCancel').addEventListener('click', () => UI.closeModal());
  }

  function employeeModal(existingId) {
    const e = existingId ? WB.employeeById(existingId) : null;
    UI.openModal(
      e ? 'Сотрудник ' + e.id : 'Новый сотрудник',
      e ? 'Карточка сотрудника' : 'Сотрудник сможет получать закреплённое оборудование',
      '<form id="empForm"><div class="form-grid">' +
      '<div class="field"><label class="field-label" for="empId">ID сотрудника (на бейдже)</label>' +
      '<input class="input" id="empId" value="' + esc(e ? e.id : '') + '" placeholder="100001"></div>' +
      '<div class="field"><label class="field-label" for="empName">ФИО</label>' +
      '<input class="input" id="empName" value="' + esc(e ? e.name : '') + '" placeholder="Иванов Иван Иванович"></div>' +
      '<div class="field"><label class="field-label" for="empRole">Должность</label>' +
      '<input class="input" id="empRole" value="' + esc(e ? e.role : '') + '"></div>' +
      '<div class="field"><label class="field-label" for="empTeam">Команда / участок</label>' +
      '<input class="input" id="empTeam" value="' + esc(e ? e.team : '') + '"></div>' +
      '</div><div class="modal-actions" style="margin-top:16px">' +
      '<button class="btn btn--ghost" type="button" id="modalCancel">Отмена</button>' +
      '<button class="btn btn--primary" type="submit">' + ICONS.get('save', 17) + ' Сохранить</button>' +
      '</div></form>'
    );

    $('empForm').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const res = WB.upsertEmployee({
        id: $('empId').value,
        name: $('empName').value,
        role: $('empRole').value,
        team: $('empTeam').value
      });
      if (!res.ok) {
        UI.toast('Не удалось сохранить', res.errors.join('. '), true);
        return;
      }
      UI.closeModal();
      UI.toast('Сохранено', res.employee.name + ' (' + res.employee.id + ')');
      renderTab();
    });

    $('modalCancel').addEventListener('click', () => UI.closeModal());
  }

  /* ------------------ bulk-загрузка ------------------ */
  function bulkAdd() {
    const text = $('bulkText').value.trim();
    if (!text) {
      UI.toast('Пустой список', 'Вставьте строки CSV', true);
      return;
    }
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let added = 0;
    const errors = [];

    lines.forEach((line, i) => {
      if (i === 0 && /(\bID\b|серий)/i.test(line) && /(модел|model)/i.test(line)) return; /* шапка */
      const p = line.split(/[;,\t]/).map((x) => x.trim());
      const id = p[0];
      const model = p[1] || 'Без модели';
      const kind = p[2] || 'other';
      let locker = parseInt(p[3], 10);
      const cell = WB.parseCell(p[4] || '');
      const empId = p[5] || '';
      const note = p[6] || '';

      let row, col;
      if (cell) {
        row = cell.row;
        col = cell.col;
      } else {
        const free = WB.freeCells();
        if (!free.length) {
          errors.push('Строка ' + (i + 1) + ': нет свободных ячеек для ' + id);
          return;
        }
        if (!WB.LOCKERS.includes(locker)) locker = 1;
        const cellFree = free.filter((c) => c.locker === locker);
        const pick = (cellFree.length ? cellFree : free)[0];
        locker = pick.locker;
        row = pick.row;
        col = pick.col;
      }
      if (!WB.LOCKERS.includes(locker)) locker = 1;

      const res = WB.upsertDevice({ id: id, model: model, kind: kind, locker: locker, row: row, col: col, employeeId: empId, note: note, status: 'in_stock' });
      if (res.ok) added += 1;
      else errors.push('Строка ' + (i + 1) + ': ' + res.errors.join('; '));
    });

    $('bulkReport').innerHTML =
      '<div class="hint-box' + (errors.length ? ' hint-box--warn' : '') + '">Добавлено: <b>' + added + '</b>' +
      (errors.length ? '<br>Ошибок: <b>' + errors.length + '</b><br>' + errors.slice(0, 8).map(esc).join('<br>') : '') + '</div>';
    UI.toast('Загрузка завершена', 'Добавлено ' + added + ' устройств' + (errors.length ? ', ошибок ' + errors.length : ''), !!errors.length);
  }

  /* ----- Google Таблицы ----- */
  const APPS_SCRIPT_SNIPPET =
    'function doPost(e) {\n' +
    '  try {\n' +
    '    const data = JSON.parse((e && e.postData && e.postData.contents) || "{}");\n' +
    '    const ss = SpreadsheetApp.getActiveSpreadsheet();\n' +
    '\n' +
    '    if (data.action === "log") {\n' +
    '      const sh = ss.getSheetByName("Журнал") || ss.insertSheet("Журнал");\n' +
    '      if (sh.getLastRow() === 0) {\n' +
    '        sh.appendRow(["Дата","Операция","Устройство","Модель","Шкаф","Ячейка",\n' +
    '          "Сотрудник","ID сотрудника","Оператор","Комментарий"]);\n' +
    '        sh.setFrozenRows(1);\n' +
    '      }\n' +
    '      (data.rows || []).forEach(function (r) { sh.appendRow(r); });\n' +
    '    } else if (data.action === "sync") {\n' +
    '      const dev = ss.getSheetByName("Устройства") || ss.insertSheet("Устройства");\n' +
    '      dev.clear();\n' +
    '      (data.devices || []).forEach(function (r) { dev.appendRow(r); });\n' +
    '      dev.setFrozenRows(1);\n' +
    '      const emp = ss.getSheetByName("Сотрудники") || ss.insertSheet("Сотрудники");\n' +
    '      emp.clear();\n' +
    '      (data.employees || []).forEach(function (r) { emp.appendRow(r); });\n' +
    '      emp.setFrozenRows(1);\n' +
    '    }\n' +
    '    return ContentService.createTextOutput(JSON.stringify({ ok: true }))\n' +
    '      .setMimeType(ContentService.MimeType.JSON);\n' +
    '  } catch (err) {\n' +
    '    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))\n' +
    '      .setMimeType(ContentService.MimeType.JSON);\n' +
    '  }\n' +
    '}';

  function tabGSheet() {
    const c = GS.cfg();
    const status = c.lastResult
      ? 'Последняя операция: <b>' + esc(c.lastResult) + '</b>' + (c.lastSync ? ' · ' + WB.fmtDateTime(c.lastSync) : '')
      : 'Отправка ещё не выполнялась';
    return (
      head('Google Таблицы', 'Журнал операций и справочник «где что и у кого» — в вашей Google Таблице') +
      '<div class="split">' +
      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('sheet', 18) + ' Подключение</h3>' +
      '<form id="gsForm" class="form-grid">' +
      '<div class="field" style="grid-column:1/-1"><label class="field-label" for="gsUrl">URL Google Apps Script Web App</label>' +
      '<input class="input" id="gsUrl" value="' + esc(c.url) + '" placeholder="https://script.google.com/macros/s/AKfy.../exec"></div>' +
      '<div class="field"><label class="field-label" for="gsEnabled">Интеграция</label>' +
      '<select class="select" id="gsEnabled"><option value="0"' + (!c.enabled ? ' selected' : '') + '>Выключена</option>' +
      '<option value="1"' + (c.enabled ? ' selected' : '') + '>Включена</option></select></div>' +
      '<div class="field"><label class="field-label" for="gsLogOps">Писать операции в «Журнал»</label>' +
      '<select class="select" id="gsLogOps"><option value="1"' + (c.logOps ? ' selected' : '') + '>Да</option>' +
      '<option value="0"' + (!c.logOps ? ' selected' : '') + '>Нет</option></select></div>' +
      '<div class="field"><label class="field-label" for="gsSyncInv">Синхронизировать справочник</label>' +
      '<select class="select" id="gsSyncInv"><option value="1"' + (c.syncInventory ? ' selected' : '') + '>Да</option>' +
      '<option value="0"' + (!c.syncInventory ? ' selected' : '') + '>Нет</option></select></div>' +
      '<div class="field" style="justify-content:flex-end"><button class="btn btn--primary" type="submit">' + ICONS.get('save', 17) + ' Сохранить</button></div>' +
      '</form>' +
      '<div class="form-row" style="margin-top:14px">' +
      '<button class="btn btn--ghost" data-act="gs-ping">' + ICONS.get('zap', 17) + ' Проверить связь</button>' +
      '<button class="btn btn--primary" data-act="gs-sync">' + ICONS.get('refresh', 17) + ' Синхронизировать справочник</button>' +
      '</div>' +
      '<div class="hint-box" style="margin-top:14px">' + ICONS.get('info', 15) + ' В очереди на отправку: <b>' + GS.pending() + '</b><br>' + status + '</div>' +
      '</div>' +
      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('info', 18) + ' Настройка за 5 минут</h3>' +
      '<ol class="admin-sub" style="margin:0; padding-left:20px; line-height:2">' +
      '<li>Создайте Google Таблицу (можно назвать «WB Lockers»).</li>' +
      '<li>В меню таблицы: <b>Расширения → Apps Script</b>.</li>' +
      '<li>Удалите шаблонный код и вставьте код ниже (кнопка «Копировать»).</li>' +
      '<li><b>Deploy → New deployment → Web app</b>: Execute as — <b>Me</b>, Who has access — <b>Anyone</b>.</li>' +
      '<li>Скопируйте URL вида <code>https://script.google.com/macros/s/…/exec</code> в поле слева.</li>' +
      '<li>Включите интеграцию, нажмите «Проверить связь» и «Синхронизировать справочник».</li>' +
      '</ol>' +
      '<div class="form-row" style="margin:12px 0">' +
      '<button class="btn btn--primary" data-act="gs-copy">' + ICONS.get('save', 17) + ' Копировать код</button>' +
      '<a class="btn btn--ghost" href="google-sheets/apps-script.js" download>' + ICONS.get('download', 17) + ' Скачать файл</a>' +
      '</div>' +
      '<details style="margin-top:6px"><summary style="cursor:pointer; color:var(--muted)">Показать код Apps Script</summary>' +
      '<pre class="hint-box" style="margin-top:10px; overflow:auto; max-height:340px; font-size:11px; line-height:1.6">' + esc(APPS_SCRIPT_SNIPPET) + '</pre>' +
      '</details>' +
      '</div></div>'
    );
  }

  /* ------------------ делегирование действий ------------------ */
  function bindTab() {
    const main = $('adminMain');

    main.querySelectorAll('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.act;
        const id = btn.dataset.id;

        if (act === 'add-device') deviceModal(null);
        else if (act === 'edit-device') deviceModal(id);
        else if (act === 'del-device') {
          if (confirm('Удалить устройство ' + id + '?')) {
            WB.removeDevice(id);
            UI.toast('Удалено', 'Устройство ' + id + ' удалено из базы');
            renderTab();
          }
        } else if (act === 'add-employee') employeeModal(null);
        else if (act === 'edit-employee') employeeModal(id);
        else if (act === 'del-employee') {
          if (confirm('Удалить сотрудника ' + id + '? Все закрепления будут сняты.')) {
            WB.removeEmployee(id);
            UI.toast('Удалён', 'Сотрудник ' + id + ' удалён');
            renderTab();
          }
        } else if (act === 'bulk-add') bulkAdd();
        else if (act === 'export') exportJson();
        else if (act === 'reset-demo') {
          if (confirm('Сбросить базу к демо-данным? Текущие данные будут удалены.')) {
            WB.resetDemo();
            UI.toast('Готово', 'База пересоздана заново');
            renderTab();
          }
        } else if (act === 'run-rotation') {
          if (confirm('Запустить ротацию закреплений прямо сейчас?')) {
            const res = WB.rotate();
            UI.toast('Ротация выполнена', 'Изменено привязок: ' + res.changed + ', затронуто сотрудников: ' + res.people);
            renderTab();
          }
        } else if (act === 'clear-logs') {
          if (confirm('Очистить журнал операций?')) {
            WB.state.logs.length = 0;
            WB.save();
            UI.toast('Журнал очищен', '');
            renderTab();
          }
        } else if (act === 'add-admin') {
          const val = $('newAdminId').value;
          const res = WB.addAdminId(val);
          if (!res.ok) UI.toast('Ошибка', res.errors.join('. '), true);
          else {
            UI.toast('Добавлено', 'Админский ID ' + val.toUpperCase() + ' добавлен');
            renderTab();
          }
        } else if (act === 'del-admin') {
          const res = WB.removeAdminId(id);
          if (!res.ok) UI.toast('Ошибка', res.errors.join('. '), true);
          else {
            UI.toast('Удалено', 'Админский ID ' + id + ' удалён');
            renderTab();
          }
        } else if (act === 'gs-ping') {
          if (!GS.cfg().url) {
            UI.toast('URL не задан', 'Вставьте URL Google Apps Script Web App', true);
            return;
          }
          GS.test()
            .then(() => {
              UI.toast('Связь работает', 'Таблица отвечает, данные уходят');
              renderTab();
            })
            .catch((err) => {
              UI.toast('Ошибка связи', err.message, true);
              renderTab();
            });
        } else if (act === 'gs-sync') {
          if (!GS.cfg().url) {
            UI.toast('URL не задан', 'Вставьте URL Google Apps Script Web App', true);
            return;
          }
          UI.toast('Синхронизация...', 'Отправляем устройство и сотрудников в таблицу');
          GS.syncInventory()
            .then(() => {
              UI.toast('Справочник синхронизирован', 'Листы «Устройства» и «Сотрудники» обновлены');
              renderTab();
            })
            .catch((err) => {
              UI.toast('Ошибка синхронизации', err.message, true);
              renderTab();
            });
        } else if (act === 'gs-copy') {
          const done = () => UI.toast('Код скопирован', 'Вставьте его в Apps Script вашей таблицы');
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(APPS_SCRIPT_SNIPPET).then(done, done);
          } else {
            done();
          }
        }
      });
    });

    /* фильтры */
    const flSearch = $('flDeviceSearch');
    if (flSearch) {
      flSearch.addEventListener('input', () => {
        filters.deviceSearch = flSearch.value;
        const pos = flSearch.selectionStart;
        renderTab();
        const again = $('flDeviceSearch');
        again.focus();
        again.setSelectionRange(pos, pos);
      });
    }
    const flLocker = $('flLocker');
    if (flLocker) flLocker.addEventListener('change', () => { filters.deviceLocker = flLocker.value; renderTab(); });
    const flStatus = $('flStatus');
    if (flStatus) flStatus.addEventListener('change', () => { filters.deviceStatus = flStatus.value; renderTab(); });
    const flModel = $('flModel');
    if (flModel) flModel.addEventListener('change', () => { filters.deviceModel = flModel.value; renderTab(); });
    const flLogType = $('flLogType');
    if (flLogType) flLogType.addEventListener('change', () => { filters.logType = flLogType.value; renderTab(); });

    /* формы настроек и ротации */
    const settingsForm = $('settingsForm');
    if (settingsForm) {
      settingsForm.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const res = WB.updateSettings({
          campus: $('setCampus').value,
          autoResetSec: $('setReset').value,
          rotationDays: $('setRotDays2').value
        });
        if (!res.ok) UI.toast('Ошибка', res.errors.join('. '), true);
        else {
          $('brandSub').textContent = WB.settings().campus;
          UI.toast('Настройки сохранены', '');
          renderTab();
        }
      });
    }

    const rotationForm = $('rotationForm');
    if (rotationForm) {
      rotationForm.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const res = WB.updateSettings({ rotationDays: $('setRotDays').value });
        if (!res.ok) UI.toast('Ошибка', res.errors.join('. '), true);
        else {
          UI.toast('Период обновлён', 'Ротация каждые ' + WB.settings().rotationDays + ' дн.');
          renderTab();
        }
      });
    }

    const gsForm = $('gsForm');
    if (gsForm) {
      gsForm.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const c = GS.cfg();
        c.url = $('gsUrl').value.trim();
        c.enabled = $('gsEnabled').value === '1';
        c.logOps = $('gsLogOps').value === '1';
        c.syncInventory = $('gsSyncInv').value === '1';
        WB.save();
        UI.toast('Настройки сохранены', c.enabled ? 'Интеграция с Google Таблицами включена' : 'Интеграция выключена');
        renderTab();
      });
    }

    /* файлы */
    const bulkFile = $('bulkFile');
    if (bulkFile) {
      bulkFile.addEventListener('change', () => {
        const f = bulkFile.files[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
          $('bulkText').value = String(reader.result || '');
          UI.toast('Файл загружен', f.name + ' — проверьте данные и нажмите «Загрузить устройства»');
        };
        reader.readAsText(f);
      });
    }

    const jsonFile = $('jsonFile');
    if (jsonFile) {
      jsonFile.addEventListener('change', () => {
        const f = jsonFile.files[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
          const res = WB.importJSON(String(reader.result || ''));
          if (!res.ok) UI.toast('Ошибка импорта', res.errors.join('. '), true);
          else {
            UI.toast('Бэкап загружен', 'База восстановлена');
            renderTab();
          }
        };
        reader.readAsText(f);
      });
    }
  }

  function exportJson() {
    const blob = new Blob([WB.exportJSON()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'wb-lockers-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    UI.toast('Экспорт готов', 'Файл бэкапа сохранён');
  }

  /* ------------------ глобальные обработчики ------------------ */
  document.addEventListener('DOMContentLoaded', () => {
    $('btnAdmin').addEventListener('click', openAdmin);
    $('btnAdminHome').addEventListener('click', closeAdmin);
    $('adminBackBtn').addEventListener('click', closeAdmin);

    $('btnLogout').addEventListener('click', () => {
      adminId = null;
      window.__WB_OPERATOR = 'киоск';
      sessionStorage.removeItem('wb_lockers_admin');
      $('adminShell').hidden = true;
      $('adminLogin').hidden = false;
      setTimeout(() => $('adminIdInput').focus(), 60);
    });

    $('adminLoginForm').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const val = $('adminIdInput').value.trim();
      if (!val) return;
      if (WB.isAdmin(val)) {
        adminId = val.toUpperCase();
        sessionStorage.setItem('wb_lockers_admin', adminId);
        $('adminIdInput').value = '';
        UI.toast('Доступ разрешён', 'Добро пожаловать, ' + adminId);
        showShell();
      } else {
        $('adminIdInput').value = '';
        const wrap = $('adminIdWrap');
        wrap.classList.remove('shake');
        void wrap.offsetWidth;
        wrap.classList.add('shake');
        UI.toast('Доступ запрещён', 'ID ' + val + ' не является админским', true);
      }
    });
  });
})();

