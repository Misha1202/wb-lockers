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
    { id: 'overview', label: 'Обзор', icon: 'layers' },
    { id: 'stats', label: 'Статистика', icon: 'chart' },
    { id: 'devices', label: 'Устройства', icon: 'box' },
    { id: 'cells', label: 'Ячейки', icon: 'grid' },
    { id: 'audit', label: 'Сверка', icon: 'filter' },
    { id: 'shift', label: 'Смена', icon: 'user' },
    { id: 'employees', label: 'Сотрудники', icon: 'users' },
    { id: 'import', label: 'Загрузка', icon: 'upload' },
    { id: 'rotation', label: 'Ротация', icon: 'rotate' },
    { id: 'gsheet', label: 'Google Таблицы', icon: 'sheet' },
    { id: 'logs', label: 'Журнал', icon: 'history' },
    { id: 'settings', label: 'Настройки', icon: 'gear' },
    { id: 'access', label: 'Доступы', icon: 'key' }
  ];

  let adminUser = null; /* текущий администратор (вошёл по бейджу) */
  let tab = 'overview';
  const filters = { deviceSearch: '', deviceLocker: '', deviceStatus: '', deviceModel: '', logType: '', sesSearch: '', statsSearch: '' };

  /* ------------------ единый вход: роль берётся из текущей смены ------------------ */
  function openAdmin() {
    const cur = window.WBShift ? window.WBShift.current() : null;
    if (!cur) {
      UI.toast('Сначала войдите в смену', 'Отсканируйте свой бейдж — права определятся автоматически', true);
      if ($('shiftInput') && !$('shiftGate').hidden) $('shiftInput').focus();
      return;
    }
    const u = WB.userById(cur.id);
    if (!u || !WB.isAdminUser(u.id)) {
      UI.toast('Нет прав администратора', cur.name + ' — роль «' + WB.roleLabel(u ? u.role : 'user') +
        '». Панель доступна админам Хаба и администраторам приложения', true);
      return;
    }
    adminUser = u;
    $('adminSection').hidden = false;
    document.body.style.overflow = 'hidden';
    $('adminBadgeIcon').innerHTML = ICONS.get('shield', 22);
    $('btnAdminHome').innerHTML = ICONS.get('grid', 19) + ' Главный экран';
    $('btnLogout').innerHTML = ICONS.get('logout', 19) + ' Завершить смену';
    if (tab === 'access' && !canManage()) tab = 'overview';
    showShell();
    UI.toast('Панель открыта', adminUser.name + ' · ' + WB.roleLabel(adminUser.role));
  }

  function closeAdmin() {
    $('adminSection').hidden = true;
    document.body.style.overflow = '';
  }

  function showShell() {
    if (!adminUser) return;
    if (tab === 'access' && !canManage()) tab = 'overview';
    $('adminSection').hidden = false;
    $('adminShell').hidden = false;
    $('adminBadgeId').textContent = adminUser.name + ' · ' + WB.roleLabel(adminUser.role) + ' · бейдж ' + adminUser.id;
    renderNav();
    renderTab();
  }

  /* права текущего администратора */
  function canManage() {
    return !!(adminUser && WB.canManageAccess(adminUser.id));
  }

  function renderNav() {
    const counts = {
      devices: WB.state.devices.length,
      employees: WB.state.users.length ? WB.state.employees.length : WB.state.employees.length,
      logs: WB.state.sessions.length,
      access: WB.state.users.length
    };
    const visible = TABS.filter((t) => t.id !== 'access' || canManage());
    $('adminNav').innerHTML = visible.map(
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
    else if (tab === 'stats') main.innerHTML = tabStats();
    else if (tab === 'access') main.innerHTML = tabAccess();
    else if (tab === 'devices') main.innerHTML = tabDevices();
    else if (tab === 'cells') main.innerHTML = tabCells();
    else if (tab === 'audit') main.innerHTML = tabAudit();
    else if (tab === 'shift') main.innerHTML = tabShift();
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

  /* карточка «Требуют внимания»: просроченные возвраты, ротации, ремонт */
  function alertsBlock() {
    const items = [];
    WB.state.sessions.filter((s) => !s.in).forEach((s) => {
      const d = WB.deviceById(s.deviceId);
      if (d && d.dueAt && WB.daysLeft(d.dueAt) < 0) {
        const emp = WB.employeeById(s.employeeId);
        items.push({
          tone: 'issue',
          text: 'Просрочен возврат: ' + d.id + ' (' + d.model + ') у ' + (emp ? emp.name : s.employeeId) +
            ' — выдан ' + WB.fmtDate(s.out) + ', просрочка ' + Math.abs(WB.daysLeft(d.dueAt)) + ' дн.'
        });
      }
    });
    WB.state.devices.forEach((d) => {
      if (d.status === 'repair') {
        const age = Math.round((Date.now() - new Date(d.updatedAt || Date.now())) / 86400000);
        if (age > 7) {
          items.push({ tone: 'remove', text: 'В ремонте уже ' + age + ' дн.: ' + d.id + ' (' + d.model + ') — решите, возвращать в шкаф или списывать' });
        }
      }
      if (d.status === 'in_stock' && d.dueAt && WB.daysLeft(d.dueAt) < 0) {
        items.push({ tone: 'rotate', text: 'Ротация просрочена: ' + d.id + ' (' + d.model + ') — ячейка ' + WB.cellText(d.row, d.col) });
      }
    });
    const body = items.length
      ? items.slice(0, 6).map((it) =>
          '<div class="log-item"><span class="log-dot log-dot--' + it.tone + '"></span><div>' + esc(it.text) + '</div></div>'
        ).join('')
      : '<div class="empty">Всё в порядке: просроченных возвратов и замечаний нет</div>';
    return (
      '<div class="card" style="margin-bottom:18px">' +
      '<h3 class="card-title">' + ICONS.get('warn', 18) + ' Требуют внимания' +
      (items.length ? ' <span class="badge badge--warn">' + items.length + '</span>' : '') + '</h3>' +
      '<div class="log-list">' + body + '</div></div>'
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
        '<br><span style="opacity:.7">Вы вошли как ' + esc(adminUser ? adminUser.name + ' · ' + WB.roleLabel(adminUser.role) : 'гость') + '</span>',
        '<button class="btn btn--primary" data-act="add-device">' + ICONS.get('plus', 17) + ' Добавить устройство</button>') +
      '<div class="stat-cards">' +
      statCard('Всего устройств', s.total, 'занято ячеек ' + (168 - s.freeCells) + ' из 168', 'info') +
      statCard('В шкафу', s.in_stock, 'готовы к выдаче', 'ok') +
      statCard('На руках', s.issued, 'у сотрудников', 'warn') +
      statCard('В ремонте', s.repair, 'недоступны', 'bad') +
      statCard('Сотрудников', s.employees, 'закреплено устройств: ' + s.bound, 'violet') +
      '</div>' +
      alertsBlock() +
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
      '<div class="log-time">' + WB.fmtDateTime(l.ts) +
      (l.operator && l.operator !== '—' ? ' · ' + esc(l.operator) : '') +
      (l.device && l.device !== '—' ? ' · ' + esc(l.device) : '') + '</div></div></div>'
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
  function durText(outIso, inIso) {
    const ms = new Date(inIso || Date.now()).getTime() - new Date(outIso).getTime();
    const h = Math.round(ms / 3600000);
    return h < 48 ? h + ' ч' : Math.round(h / 24) + ' дн';
  }

  function tabLogs() {
    const types = [
      ['', 'Все события'], ['issue', 'Выдачи'], ['return', 'Сдачи'], ['rotate', 'Ротации'],
      ['add', 'Добавления'], ['edit', 'Изменения'], ['remove', 'Удаления'], ['repair', 'Ремонт'],
      ['seize', 'Изъятия'], ['admin', 'Администрирование']
    ];
    const q = (filters.sesSearch || '').trim().toLowerCase();
    const sessions = WB.state.sessions
      .slice()
      .sort((a, b) => new Date(b.out) - new Date(a.out))
      .filter((s) => {
        if (!q) return true;
        const dev = WB.deviceById(s.deviceId);
        const emp = WB.employeeById(s.employeeId);
        return (
          s.deviceId.toLowerCase().includes(q) ||
          s.employeeId.toLowerCase().includes(q) ||
          ((dev ? dev.model : '') + ' ' + (emp ? emp.name : '')).toLowerCase().includes(q)
        );
      });
    const list = WB.state.logs.filter((l) => !filters.logType || l.type === filters.logType);

    return (
      head('Журнал', 'Кто и какое устройство получил, когда сдал: ' + WB.state.sessions.length + ' операций',
        '<button class="btn btn--danger" data-act="clear-logs">' + ICONS.get('trash', 17) + ' Очистить события</button>') +

      '<div class="card" style="margin-bottom:18px">' +
      '<h3 class="card-title">' + ICONS.get('history', 18) + ' Операции: получено / сдано</h3>' +
      '<div class="filters">' +
      '<div class="input-wrap">' + ICONS.get('search', 18) + '<input id="flSesSearch" placeholder="Поиск: устройство, модель, сотрудник" value="' + esc(filters.sesSearch || '') + '"></div>' +
      '</div>' +
      (sessions.length
        ? '<div class="table-wrap"><table class="table"><thead><tr>' +
          '<th>Устройство</th><th>Модель</th><th>Сотрудник</th><th>Получено</th><th>Выдал</th><th>Сдано</th><th>Принял</th><th>На руках</th><th>Статус</th>' +
          '</tr></thead><tbody>' +
          sessions.slice(0, 120).map((s) => {
            const dev = WB.deviceById(s.deviceId);
            const emp = WB.employeeById(s.employeeId);
            return (
              '<tr><td class="mono">' + esc(s.deviceId) + '</td>' +
              '<td>' + (dev ? ICONS.forKind(dev.kind, 16) + ' ' + esc(dev.model) : '—') + '</td>' +
              '<td>' + (emp ? esc(emp.name) + ' <span class="mono" style="opacity:.6">(' + esc(emp.id) + ')</span>' : esc(s.employeeId)) + '</td>' +
              '<td class="mono">' + WB.fmtDateTime(s.out) + '</td>' +
              '<td>' + esc(s.outBy || '—') + '</td>' +
              '<td class="mono">' + (s.in ? WB.fmtDateTime(s.in) : '—') + '</td>' +
              '<td>' + esc(s.inBy || '—') + '</td>' +
              '<td class="mono">' + durText(s.out, s.in) + '</td>' +
              '<td>' + (s.in ? '<span class="badge badge--ok">сдано</span>' : '<span class="badge badge--warn">на руках</span>') + '</td></tr>'
            );
          }).join('') +
          '</tbody></table></div>'
        : '<div class="empty">Операций пока нет</div>') +
      '</div>' +

      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('zap', 18) + ' События системы</h3>' +
      '<div class="filters"><select class="select" id="flLogType" style="width:auto">' +
      types.map((t) => '<option value="' + t[0] + '"' + (filters.logType === t[0] ? ' selected' : '') + '>' + t[1] + '</option>').join('') +
      '</select></div>' +
      (list.length ? '<div class="log-list">' + list.slice(0, 150).map(logItemHtml).join('') + '</div>' : '<div class="empty">Записей нет</div>') +
      '</div>'
    );
  }

  /* ----- Настройки ----- */
  function tabSettings() {
    const s = WB.settings();
    const SHEETS_CONNECTED_HINT = s.gsheet && s.gsheet.enabled && s.gsheet.url
      ? 'шлюз подключён · последняя отправка: ' + (s.gsheet.lastSync ? WB.fmtDateTime(s.gsheet.lastSync) : 'ещё не было')
      : 'интеграция выключена';
    return (
      head('Настройки', 'Параметры системы и доступы') +
      '<div class="split">' +
      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('gear', 18) + ' Общие параметры</h3>' +
      '<form id="settingsForm" class="form-grid">' +
      '<div class="field"><label class="field-label" for="setCampus">Название площадки</label>' +
      '<input class="input" id="setCampus" value="' + esc(s.campus) + '"></div>' +
      '<div class="field"><label class="field-label" for="setReset">Автосброс экрана, сек (0 — экран успеха не показывать)</label>' +
      '<input class="input" id="setReset" type="number" min="0" max="10" value="' + s.autoResetSec + '"></div>' +
      '<div class="field"><label class="field-label" for="setRotDays2">Период ротации, дней</label>' +
      '<input class="input" id="setRotDays2" type="number" min="1" max="365" value="' + s.rotationDays + '"></div>' +
      '<div class="field" style="justify-content:flex-end"><button class="btn btn--primary" type="submit">' + ICONS.get('save', 17) + ' Сохранить</button></div>' +
      '</form></div>' +
      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('shield', 18) + ' Полезные функции</h3>' +
      '<div class="log-list">' +
      '<div class="log-item" style="align-items:center">' + ICONS.get('download', 17) +
      '<div style="flex:1"><b>Резервная копия базы</b><div class="log-time">устройства, сотрудники, операции, доступы</div></div>' +
      '<button class="btn btn--ghost btn--sm" data-act="export">Скачать JSON</button></div>' +
      '<div class="log-item" style="align-items:center; flex-wrap:wrap">' + ICONS.get('sheet', 17) +
      '<div style="flex:1; min-width:140px"><b>Выгрузка CSV для Excel</b><div class="log-time">разделитель «;», кодировка UTF-8</div></div>' +
      '<button class="btn btn--ghost btn--sm" data-act="export-csv" data-id="devices">Устройства</button>' +
      '<button class="btn btn--ghost btn--sm" data-act="export-csv" data-id="sessions">Операции</button>' +
      '<button class="btn btn--ghost btn--sm" data-act="export-csv" data-id="employees">Сотрудники</button></div>' +
      '<div class="log-item" style="align-items:center">' + ICONS.get('sheet', 17) +
      '<div style="flex:1"><b>Google Таблицы</b><div class="log-time">' +
      (SHEETS_CONNECTED_HINT) + '</div></div>' +
      '<button class="btn btn--ghost btn--sm" data-act="go-gsheet">Открыть</button></div>' +
      '</div>' +
      '<div class="hint-box hint-box--warn" style="margin-top:14px">' + ICONS.get('warn', 16) +
      ' «Сбросить к чистому старту» удалит устройства, сотрудников и операции. Реестр доступов сохранится.' +
      '<div style="margin-top:10px"><button class="btn btn--danger btn--sm" data-act="reset-demo"' +
      (canManage() ? '' : ' disabled') + '>Сбросить к чистому старту</button></div></div>' +
      '<details style="margin-top:14px"><summary style="cursor:pointer; color:var(--muted)">' +
      '<b>Закрыть доступ к сайту (рекомендуется)</b></summary>' +
      '<div class="hint-box" style="margin-top:10px">' + ICONS.get('shield', 15) +
      ' Сайт публичный — по адресу может зайти любой. Чтобы бейджи и ТСД не были видны посторонним:' +
      '<ol style="margin:8px 0 0 18px; padding:0; line-height:1.9">' +
      '<li><b>Cloudflare Access</b> (бесплатно): добавьте домен <code>misha1202.github.io</code> в Zero Trust → ' +
      'Applications → Add → Self-hosted, укажите список доступа по e-mail/группе. Все входящие будут проходить проверку.' +
      '<li>Либо открывайте киоск только через <b>VPN/внутреннюю сеть</b> офиса и закрепите URL за рабочими ПК.' +
      '<li>Регулярно проверяйте лист «Журнал» — неудачные попытки входа и блокировки пишутся туда.</li>' +
      '</ol></div></details>' +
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

  /* ----- Статистика: по шкафу, по устройству, по сотруднику ----- */
  function deviceHistoryModal(id) {
    const st = WB.deviceStats(id);
    if (!st) return;
    const d = st.device;
    UI.openModal(
      'Устройство ' + d.id,
      d.model + ' · Шкаф ' + d.locker + ' · ячейка ' + WB.cellText(d.row, d.col),
      '<div class="stat-cards" style="grid-template-columns:repeat(3,1fr)">' +
      statCard('Операций', st.count, 'выдач за всё время', 'info') +
      statCard('На руках', st.totalHours + ' ч', 'суммарно', 'warn') +
      statCard('Средний срок', st.avgHours + ' ч', 'на одну выдачу', 'violet') +
      '</div>' +
      (st.ops.length
        ? '<div class="table-wrap"><table class="table" style="min-width:520px"><thead><tr>' +
          '<th>Сотрудник</th><th>Получено</th><th>Выдал</th><th>Сдано</th><th>Принял</th></tr></thead><tbody>' +
          st.ops.map((s) => {
            const emp = WB.employeeById(s.employeeId);
            return (
              '<tr><td>' + (emp ? esc(emp.name) : esc(s.employeeId)) + '</td>' +
              '<td class="mono">' + WB.fmtDateTime(s.out) + '</td><td>' + esc(s.outBy || '—') + '</td>' +
              '<td class="mono">' + (s.in ? WB.fmtDateTime(s.in) : '—') + '</td><td>' + esc(s.inBy || '—') + '</td></tr>'
            );
          }).join('') +
          '</tbody></table></div>'
        : '<div class="empty">Операций с этим устройством пока не было</div>')
    );
  }

  function tabStats() {
    /* --- по шкафу --- */
    const lockerCards = WB.lockerStats().map((L) =>
      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('layers', 18) + ' Шкаф ' + L.locker + '</h3>' +
      '<div class="bar-item" style="grid-template-columns:120px 1fr 52px"><span>заполненность</span>' +
      '<div class="bar-track"><div class="bar-fill" style="width:' + L.pct + '%"></div></div><span class="bar-num">' + L.pct + '%</span></div>' +
      '<div class="stat-cards" style="grid-template-columns:repeat(3,1fr); margin:14px 0 0">' +
      statCard('Слотов', L.slots, 'занято ' + L.occupied + ' · свободно ' + L.free, 'info') +
      statCard('В шкафу', L.in_stock, 'на руках ' + L.issued, 'ok') +
      statCard('Ремонт/изъято', L.repair + ' / ' + L.seized, 'закреплено ' + L.bound, 'warn') +
      '</div></div>'
    ).join('');

    /* --- по устройству --- */
    const q = (filters.statsSearch || '').trim().toLowerCase();
    const devRows = WB.state.devices
      .map((d) => ({ d: d, st: WB.deviceStats(d.id) }))
      .filter((r) => !q || r.d.id.toLowerCase().includes(q) || r.d.model.toLowerCase().includes(q))
      .sort((a, b) => b.st.count - a.st.count);

    const devTable = devRows.length
      ? '<div class="table-wrap"><table class="table"><thead><tr>' +
        '<th>Устройство</th><th>Модель</th><th>Ячейка</th><th>Статус</th><th>Операций</th><th>На руках</th><th>Средний</th><th>Последняя выдача</th><th></th>' +
        '</tr></thead><tbody>' +
        devRows.slice(0, 60).map((r) => {
          const emp = r.d.employeeId ? WB.employeeById(r.d.employeeId) : null;
          return (
            '<tr><td class="mono">' + esc(r.d.id) + '</td>' +
            '<td>' + ICONS.forKind(r.d.kind, 16) + ' ' + esc(r.d.model) + '</td>' +
            '<td class="mono">Ш' + r.d.locker + ' · ' + WB.cellText(r.d.row, r.d.col) + '</td>' +
            '<td><span class="badge badge--' + WB.STATUS[r.d.status].tone + '">' + WB.STATUS[r.d.status].label + '</span>' +
            (emp ? ' <span class="badge badge--info">' + esc(emp.name.split(' ')[0]) + '</span>' : '') + '</td>' +
            '<td class="mono">' + r.st.count + '</td>' +
            '<td class="mono">' + r.st.totalHours + ' ч</td>' +
            '<td class="mono">' + r.st.avgHours + ' ч</td>' +
            '<td class="mono">' + (r.st.lastOut ? WB.fmtDateTime(r.st.lastOut) : '—') + '</td>' +
            '<td><button class="btn btn--ghost btn--sm" data-act="dev-history" data-id="' + esc(r.d.id) + '">История</button></td></tr>'
          );
        }).join('') +
        '</tbody></table></div>'
      : '<div class="empty">' + (WB.state.devices.length ? 'Ничего не найдено по запросу' : 'Устройства ещё не загружены — начните с вкладки «Ячейки» или «Загрузка»') + '</div>';

    /* --- по сотруднику --- */
    const empRows = WB.employeeStats();
    const empTable = empRows.length
      ? '<div class="table-wrap"><table class="table"><thead><tr>' +
        '<th>Сотрудник</th><th>ID</th><th>Операций</th><th>Сейчас на руках</th><th>Всего на руках</th><th>Средний срок</th><th>Последняя выдача</th>' +
        '</tr></thead><tbody>' +
        empRows.map((r) =>
          '<tr><td>' + esc(r.employee.name) + '</td>' +
          '<td class="mono">' + esc(r.employee.id) + '</td>' +
          '<td class="mono">' + r.count + '</td>' +
          '<td>' + (r.held ? '<span class="badge badge--warn">' + esc(r.held.id) + '</span>' : '<span class="badge badge--ok">нет</span>') + '</td>' +
          '<td class="mono">' + r.totalHours + ' ч</td>' +
          '<td class="mono">' + r.avgHours + ' ч</td>' +
          '<td class="mono">' + (r.lastOut ? WB.fmtDateTime(r.lastOut) : '—') + '</td></tr>'
        ).join('') +
        '</tbody></table></div>'
      : '<div class="empty">Сотрудники ещё не добавлены</div>';

    return (
      head('Статистика', 'По шкафу · по устройству · по сотруднику') +
      '<div class="split" style="grid-template-columns:1fr 1fr; margin-bottom:18px">' + lockerCards + '</div>' +
      '<div class="card" style="margin-bottom:18px">' +
      '<h3 class="card-title">' + ICONS.get('box', 18) + ' По устройству</h3>' +
      '<div class="filters"><div class="input-wrap">' + ICONS.get('search', 18) +
      '<input id="flStatsSearch" placeholder="Поиск: ID или модель" value="' + esc(filters.statsSearch) + '"></div></div>' +
      devTable +
      '</div>' +
      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('users', 18) + ' По сотруднику</h3>' +
      empTable +
      '</div>'
    );
  }

  /* ----- Доступы (только администратор приложения) ----- */
  function tabAccess() {
    if (!canManage()) {
      return head('Доступы', '') +
        '<div class="empty">Управлять доступами (назначать и снимать админов Хаба) может только администратор приложения</div>';
    }
    const counts = {
      user: WB.state.users.filter((u) => u.role === 'user').length,
      hub_admin: WB.state.users.filter((u) => u.role === 'hub_admin').length,
      app_admin: WB.state.users.filter((u) => u.role === 'app_admin').length
    };
    return (
      head('Доступы', 'Роли: Пользователь (смена и киоск) · Админ Хаба (все рабочие функции) · Администратор приложения (всё + управление доступами)',
        '<button class="btn btn--primary" data-act="add-operator">' + ICONS.get('plus', 17) + ' Добавить пользователя</button>') +
      '<div class="stat-cards">' +
      statCard('Всего пользователей', WB.state.users.length, 'вход по бейджу', 'info') +
      statCard('Пользователи Хаба', counts.user, 'работают в киоске', 'info') +
      statCard('Админы Хаба', counts.hub_admin, 'все рабочие функции панели', 'violet') +
      statCard('Администраторы приложения', counts.app_admin, 'управляют доступами', 'ok') +
      '</div>' +
      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('key', 18) + ' Реестр доступов</h3>' +
      '<div class="table-wrap"><table class="table"><thead><tr>' +
      '<th>Бейдж</th><th>ФИО</th><th>Роль</th><th>Добавлен</th><th></th></tr></thead><tbody>' +
      WB.state.users.map((u) => {
        const roleBtns =
          u.role === 'user'
            ? '<button class="btn btn--ghost btn--sm" data-act="role-hub" data-id="' + esc(u.id) + '">Назначить админом Хаба</button>'
            : u.role === 'hub_admin'
            ? '<button class="btn btn--danger btn--sm" data-act="role-user" data-id="' + esc(u.id) + '">Снять админа Хаба</button>'
            : '<span class="badge badge--ok">максимальная роль</span>';
        return (
          '<tr><td class="mono">' + esc(u.id) + '</td>' +
          '<td>' + esc(u.name) + '</td>' +
          '<td><span class="badge badge--' + (WB.ROLES[u.role] || WB.ROLES.user).tone + '">' + esc(WB.roleLabel(u.role)) + '</span></td>' +
          '<td class="mono">' + WB.fmtDate(u.createdAt) + '</td>' +
          '<td><div class="table-actions">' + roleBtns +
          '<button class="btn btn--ghost btn--sm" data-act="edit-operator" data-id="' + esc(u.id) + '">' + ICONS.get('edit', 15) + '</button>' +
          '<button class="btn btn--danger btn--sm" data-act="del-operator" data-id="' + esc(u.id) + '">' + ICONS.get('trash', 15) + '</button>' +
          '</div></td></tr>'
        );
      }).join('') +
      '</tbody></table></div>' +
      '<div class="hint-box" style="margin-top:14px">' + ICONS.get('info', 15) +
      ' Назначать и снимать админов Хаба может только <b>администратор приложения</b>. ' +
      'Админ Хаба работает со всеми рабочими функциями: устройства, ячейки, смена, сотрудники, загрузка, статистика, журнал.</div>' +
      '</div>'
    );
  }

  /* ----- Сверка (инвентаризация) ----- */
  const audit = { active: false, startedAt: null, rows: [] };

  const AUDIT_MARKS = {
    ok: { label: 'На месте', tone: 'ok' },
    mismatch: { label: 'Расхождение', tone: 'warn' },
    extra: { label: 'Лишнее', tone: 'bad' }
  };

  function auditResults() {
    const scanned = {};
    audit.rows.forEach((r) => {
      scanned[String(r.id).toUpperCase()] = true;
    });
    const missing = WB.state.devices.filter(
      (d) => (d.status === 'in_stock' || d.status === 'repair') && !scanned[String(d.id).toUpperCase()]
    );
    return {
      ok: audit.rows.filter((r) => r.mark === 'ok').length,
      mismatch: audit.rows.filter((r) => r.mark === 'mismatch').length,
      extra: audit.rows.filter((r) => r.mark === 'extra').length,
      missing: missing
    };
  }

  function auditScan(value) {
    const key = String(value || '').trim();
    if (!key) return;
    const dev = WB.deviceById(key);
    const mark = !dev ? 'extra' : dev.status === 'issued' || dev.status === 'seized' ? 'mismatch' : 'ok';
    audit.rows.unshift({
      id: key,
      model: dev ? dev.model : 'нет в базе',
      expected: dev ? 'Шкаф ' + dev.locker + ' · ' + WB.cellText(dev.row, dev.col) : '—',
      actualStatus: dev ? WB.STATUS[dev.status].label : '—',
      mark: mark,
      ts: WB.fmtDateTime(WB.nowIso())
    });
    renderTab();
    const input = $('auditScan');
    if (input) input.focus();
  }

  function auditReportHtml() {
    const r = auditResults();
    return (
      '<div class="stat-cards" style="grid-template-columns:repeat(4,1fr); margin:12px 0">' +
      statCard('Сверено', audit.rows.length, 'просканировано ТСД', 'info') +
      statCard('На месте', r.ok, 'всё сходится', 'ok') +
      statCard('Расхождений / лишних', r.mismatch + ' / ' + r.extra, 'статус не сходится / нет в базе', 'warn') +
      statCard('Недостача', r.missing.length, 'в базе есть, не просканировано', r.missing.length ? 'bad' : 'info') +
      '</div>' +
      (r.missing.length
        ? '<div class="hint-box hint-box--warn"><b>Не найдены при сверке:</b><br>' +
          r.missing.slice(0, 10).map((d) => esc(d.id) + ' · ' + esc(d.model) + ' · ' + WB.cellText(d.row, d.col)).join('<br>') +
          (r.missing.length > 10 ? '<br>… и ещё ' + (r.missing.length - 10) : '') + '</div>'
        : '')
    );
  }

  function tabAudit() {
    if (!audit.active) {
      return (
        head('Сверка', 'Инвентаризация оборудования в шкафах') +
        '<div class="card">' +
        '<h3 class="card-title">' + ICONS.get('filter', 18) + ' Как проводить сверку</h3>' +
        '<div class="hint-box">1. Нажмите <b>«Начать сверку»</b>.<br>2. Обойдите шкафы и сканируйте каждый ТСД в поле ввода.' +
        '<br>3. Нажмите <b>«Завершить сверку»</b> — получите отчёт: что на месте, что с расхождениями, лишние ТСД и недостачу.<br>' +
        'Расхождение — ТСД найден в шкафу, но по базе числится «на руках» или «изъят».</div>' +
        (audit.rows.length ? auditReportHtml() +
          '<div class="form-row" style="margin-top:12px">' +
          '<button class="btn btn--ghost" data-act="export-csv" data-id="devices">' + ICONS.get('download', 17) + ' Выгрузить базу в CSV</button>' +
          '</div>' +
          '<div class="table-wrap" style="margin-top:14px"><table class="table" style="min-width:560px"><thead><tr>' +
          '<th>ТСД</th><th>Модель</th><th>Ячейка (по базе)</th><th>Статус базы</th><th>Результат</th><th>Время</th></tr></thead><tbody>' +
          audit.rows.slice(0, 60).map((row) =>
            '<tr><td class="mono">' + esc(row.id) + '</td><td>' + esc(row.model) + '</td>' +
            '<td class="mono">' + esc(row.expected) + '</td><td>' + esc(row.actualStatus) + '</td>' +
            '<td><span class="badge badge--' + AUDIT_MARKS[row.mark].tone + '">' + AUDIT_MARKS[row.mark].label + '</span></td>' +
            '<td class="mono">' + esc(row.ts) + '</td></tr>'
          ).join('') +
          '</tbody></table></div>'
          : '') +
        '<div class="form-row" style="margin-top:16px">' +
        '<button class="btn btn--primary" data-act="audit-start">' + ICONS.get('zap', 17) + ' Начать сверку</button>' +
        (audit.rows.length ? '<button class="btn btn--danger" data-act="audit-clear">Очистить прошлый отчёт</button>' : '') +
        '</div></div>'
      );
    }

    return (
      head('Сверка идёт', 'Начата ' + WB.fmtDateTime(audit.startedAt),
        '<button class="btn btn--primary" data-act="audit-finish">' + ICONS.get('check', 17) + ' Завершить сверку</button>' +
        '<button class="btn btn--ghost" data-act="audit-cancel">Отмена</button>') +
      '<div class="card">' +
      '<form class="scan-form" id="auditForm" style="width:100%" autocomplete="off">' +
      '<div class="input-wrap" id="wrapAudit">' + ICONS.get('scan', 20) +
      '<input class="scan-input" id="auditScan" placeholder="Сканируйте ID ТСД" spellcheck="false"></div>' +
      '<button class="btn btn--primary" type="submit">Зафиксировать</button>' +
      '</form>' +
      auditReportHtml() +
      (audit.rows.length
        ? '<div class="table-wrap"><table class="table" style="min-width:560px"><thead><tr>' +
          '<th>ТСД</th><th>Модель</th><th>Ячейка (по базе)</th><th>Статус базы</th><th>Результат</th><th>Время</th></tr></thead><tbody>' +
          audit.rows.slice(0, 60).map((row) =>
            '<tr><td class="mono">' + esc(row.id) + '</td><td>' + esc(row.model) + '</td>' +
            '<td class="mono">' + esc(row.expected) + '</td><td>' + esc(row.actualStatus) + '</td>' +
            '<td><span class="badge badge--' + AUDIT_MARKS[row.mark].tone + '">' + AUDIT_MARKS[row.mark].label + '</span></td>' +
            '<td class="mono">' + esc(row.ts) + '</td></tr>'
          ).join('') +
          '</tbody></table></div>'
        : '<div class="empty">Ещё ничего не просканировано</div>') +
      '</div>'
    );
  }

  /* ----- CSV-выгрузки ----- */
  function csvContent(kind) {
    const delim = ';';
    const rows = [];
    if (kind === 'devices') {
      rows.push(['ID', 'Модель', 'Тип', 'Шкаф', 'Ячейка', 'Статус', 'Сотрудник', 'ID сотрудника', 'Выдано', 'Ротация до', 'Примечание']);
      WB.state.devices.forEach((d) => {
        const emp = d.employeeId ? WB.employeeById(d.employeeId) : null;
        rows.push([d.id, d.model, (WB.KINDS[d.kind] || WB.KINDS.other).label, d.locker, WB.cellText(d.row, d.col),
          WB.STATUS[d.status].label, emp ? emp.name : '—', d.employeeId || '—',
          d.issuedAt ? WB.fmtDateTime(d.issuedAt) : '—', d.dueAt ? WB.fmtDate(d.dueAt) : '—', d.note || '']);
      });
    } else if (kind === 'sessions') {
      rows.push(['Устройство', 'Модель', 'Сотрудник', 'ID сотрудника', 'Получено', 'Выдал', 'Сдано', 'Принял', 'На руках', 'Статус']);
      WB.state.sessions.slice().sort((a, b) => new Date(b.out) - new Date(a.out)).forEach((s) => {
        const dev = WB.deviceById(s.deviceId);
        const emp = WB.employeeById(s.employeeId);
        const ms = new Date(s.in || Date.now()).getTime() - new Date(s.out).getTime();
        const h = Math.round(ms / 3600000);
        rows.push([s.deviceId, dev ? dev.model : '—', emp ? emp.name : '—', s.employeeId,
          WB.fmtDateTime(s.out), s.outBy || '—', s.in ? WB.fmtDateTime(s.in) : '—', s.inBy || '—',
          h < 48 ? h + ' ч' : Math.round(h / 24) + ' дн', s.in ? 'Сдано' : 'На руках']);
      });
    } else {
      rows.push(['ID', 'ФИО', 'Должность', 'Команда', 'Операций', 'Сейчас на руках', 'Всего часов']);
      WB.employeeStats().forEach((r) => {
        rows.push([r.employee.id, r.employee.name, r.employee.role || '—', r.employee.team || '—',
          r.count, r.held ? r.held.id : '—', r.totalHours]);
      });
    }
    const text = '\ufeff' + rows
      .map((r) => r.map((c) => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(delim))
      .join('\r\n');
    return { name: 'wb-lockers-' + kind + '.csv', text: text, rows: Math.max(0, rows.length - 1) };
  }

  function downloadCsv(kind) {
    const c = csvContent(kind);
    const blob = new Blob([c.text], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = c.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    UI.toast('CSV выгружен', c.name + ' · строк: ' + c.rows);
  }

  window.__WB_csvContent = csvContent;
  window.__WB_shiftReportRows = shiftReportRows;

  /* ----- Ячейки: загрузка и изъятие ТСД ----- */
  const cellOps = {
    mode: 'load', /* load | seize */
    cell: { locker: 1, row: 'A', col: 1 },
    loaded: [],
    pendingModel: null, /* шаг 2: выбранная модель перед сканом устройства */
    lastBound: null /* последний сканированный ТСД «ждёт» код ячейки */
  };

  function cellsMapHtml() {
    return WB.LOCKERS.map((locker) => {
      const head =
        '<div class="corner"></div>' +
        WB.COLS.map((c) => '<div class="col-head' + (c % 2 === 1 ? ' is-pair-start' : '') + '">' + c + '</div>').join('');
      let body = '';
      WB.ROWS.forEach((row) => {
        body += '<div class="row-head">' + row + '</div>';
        WB.COLS.forEach((col) => {
          const dev = WB.deviceAt(locker, row, col);
          let cls = 'cell';
          if (col % 2 === 1) cls += ' is-pair-start';
          if (dev) {
            cls += dev.status === 'issued' ? ' is-issued' : dev.status === 'repair' ? ' is-repair' : ' is-occupied';
          }
          const sel = cellOps.cell && cellOps.cell.locker === locker && cellOps.cell.row === row && cellOps.cell.col === col;
          if (sel) cls += ' is-target';
          const tag = dev ? dev.id : 'свободно';
          body +=
            '<div class="' + cls + '" data-locker="' + locker + '" data-row="' + row + '" data-col="' + col + '" title="' + esc(tag) + '">' +
            '<span class="cell-dot"></span><span class="cell-tag">' + row + col + '</span></div>';
        });
      });
      return (
        '<div class="locker panel" style="margin-bottom:14px">' +
        '<div class="locker-head"><div class="locker-title">' + ICONS.get('layers', 18) + ' ШКАФ ' + locker + '</div>' +
        '<div class="locker-meta"><span class="locker-pill">клик по ячейке = ' + (cellOps.mode === 'load' ? 'выбор' : 'изъятие') + '</span></div></div>' +
        '<div class="grid-wrap"><div class="grid">' + head + body + '</div></div></div>'
      );
    }).join('');
  }

  function tabCells() {
    const sel = cellOps.cell;
    const selDev = sel ? WB.deviceAt(sel.locker, sel.row, sel.col) : null;

    const loadPanel =
      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('upload', 18) + ' Загрузить ТСД в ячейку</h3>' +
      '<div class="hint-box" style="margin-bottom:12px"><b>Привязка — три шага:</b> ' +
      'сканируйте <b>код ячейки (WSC####)</b> → <b>выберите модель</b> → сканируйте <b>устройство</b> — готово. ' +
      'Для серийной загрузки можно по-старому: выбрать ячейку карте/кнопкой и сканировать ТСДы подряд — ячейка сама переходит на следующую свободную.</div>' +
      '<div class="form-grid">' +
      '<div class="field"><label class="field-label" for="loadModel">Модель (для нового ТСД)</label>' +
      '<input class="input" id="loadModel" list="modelList2" placeholder="Zebra TC52">' +
      '<datalist id="modelList2">' + WB.DEMO_MODELS.map((m) => '<option value="' + esc(m.model) + '">').join('') + '</datalist></div>' +
      '<div class="field"><label class="field-label" for="loadKind">Тип</label><select class="select" id="loadKind">' +
      Object.keys(WB.KINDS).map((k) => '<option value="' + k + '"' + (k === 'td' ? ' selected' : '') + '>' + WB.KINDS[k].label + '</option>').join('') +
      '</select></div>' +
      '<div class="field"><label class="field-label" for="loadNote">Примечание</label>' +
      '<input class="input" id="loadNote" placeholder="смена / участок / серия"></div>' +
      '</div>' +
      '<div class="target-box" style="margin:14px 0; padding:14px 16px">' +
      '<div class="target-label">Выбранная ячейка</div>' +
      '<div style="font-family:var(--font-display); font-size:22px; letter-spacing:0.06em">' +
      'ШКАФ ' + sel.locker + ' · ' + WB.cellText(sel.row, sel.col) +
      (selDev ? ' <span class="badge badge--warn">занята: ' + esc(selDev.id) + '</span>' : ' <span class="badge badge--ok">свободна</span>') +
      '</div></div>' +
      '<form class="scan-form" id="loadForm" autocomplete="off" style="width:100%">' +
      '<div class="input-wrap" id="wrapLoad">' + ICONS.get('scan', 20) +
      '<input class="scan-input" id="loadScan" placeholder="ID ТСД или код ячейки (WSC4821)" spellcheck="false"></div>' +
      '<button class="btn btn--primary" type="submit">Закрепить</button>' +
      '</form>' +
      (cellOps.loaded.length
        ? '<div class="log-list" style="margin-top:14px">' + cellOps.loaded.slice(0, 6).map((l) =>
            '<div class="log-item"><span class="log-dot log-dot--return"></span><div><div><b>' + esc(l.id) + '</b> · ' + esc(l.model) + '</div>' +
            '<div class="log-time">ячейка ' + esc(l.cell) + ' · ' + esc(l.ts) + '</div></div></div>').join('') + '</div>'
        : '<div class="hint-box" style="margin-top:12px">В этой сессии ещё ничего не загружено</div>') +
      '</div>';

    const seizePanel =
      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('warn', 18) + ' Изъять ТСД из ячейки</h3>' +
      '<div class="hint-box" style="margin-bottom:12px">Выберите занятую ячейку на карте — появится окно с <b>моделью и номером</b> ТСД, ' +
      'которое нужно изъять. Кнопка «Изъять» убирает устройство из ячейки и снимает закрепление.</div>' +
      (selDev
        ? '<div class="target-box" style="padding:14px 16px"><div class="target-label">Ячейка ' + WB.cellText(sel.row, sel.col) + ' (Шкаф ' + sel.locker + ')</div>' +
          '<div class="target-device" style="font-size:15px">' + ICONS.forKind(selDev.kind, 19) + '<b>' + esc(selDev.model) + '</b> · ' + esc(selDev.id) + '</div></div>' +
          '<div class="modal-actions" style="margin-top:12px">' +
          '<button class="btn btn--ghost" data-act="mode-load">Отмена</button>' +
          '<button class="btn btn--danger" data-act="seize-run" data-id="' + esc(selDev.id) + '">' + ICONS.get('warn', 17) + ' Изъять ТСД</button></div>'
        : '<div class="empty">Выберите занятую ячейку на карте</div>') +
      '</div>';

    return (
      head('Ячейки', 'Загрузка ТСД в ячейки и изъятие: сканируйте или кликайте по карте',
        '<button class="btn btn--ghost" data-act="print-cells">' + ICONS.get('sheet', 17) + ' Печать кодов ячеек</button>') +
      '<div class="form-row" style="margin-bottom:16px">' +
      '<button class="btn ' + (cellOps.mode === 'load' ? 'btn--primary' : 'btn--ghost') + '" data-act="mode-load">' + ICONS.get('upload', 17) + ' Загрузить в ячейку</button>' +
      '<button class="btn ' + (cellOps.mode === 'seize' ? 'btn--primary' : 'btn--ghost') + '" data-act="mode-seize">' + ICONS.get('warn', 17) + ' Изъять ТСД</button>' +
      '<button class="btn btn--ghost" data-act="next-free">' + ICONS.get('refresh', 17) + ' Следующая свободная ячейка</button>' +
      '</div>' +
      '<div class="split">' +
      '<div>' +
      (cellOps.mode === 'load' ? loadPanel : seizePanel) +
      '<div class="card" style="margin-top:16px">' +
      '<h3 class="card-title">' + ICONS.get('zap', 18) + ' Массовые операции</h3>' +
      '<div class="hint-box" style="margin-bottom:12px">Список ТСД: по одному ID в строке или через запятую, ' +
      'можно сразу с моделью — <code>ID;Модель;Тип</code>. Загрузка раскладывает по свободным ячейкам, изъятие освобождает их.</div>' +
      '<textarea class="textarea" id="bulkList" placeholder="TSD-0001&#10;TSD-0002;Zebra TC52;td&#10;TSD-0003"></textarea>' +
      '<div class="form-row" style="margin-top:12px">' +
      '<button class="btn btn--primary" data-act="bulk-load">' + ICONS.get('upload', 17) + ' Загрузить списком</button>' +
      '<button class="btn btn--danger" data-act="bulk-seize">' + ICONS.get('warn', 17) + ' Изъять списком</button>' +
      '</div>' +
      '<div class="form-row" style="margin-top:10px">' +
      '<button class="btn btn--ghost" data-act="seize-locker" data-id="1">Изъять всё из Шкафа 1</button>' +
      '<button class="btn btn--ghost" data-act="seize-locker" data-id="2">Изъять всё из Шкафа 2</button>' +
      '</div>' +
      '<div id="bulkReport" style="margin-top:12px"></div>' +
      '</div>' +
      '</div>' +
      '<div id="cellsMap">' + cellsMapHtml() + '</div>' +
      '</div>'
    );
  }

  /* изъятие: окно подтверждения с моделью и номером */
  function seizeModal(devId) {
    const dev = WB.deviceById(devId);
    if (!dev) {
      UI.toast('Не найдено', 'Устройство ' + devId + ' отсутствует', true);
      return;
    }
    const emp = dev.employeeId ? WB.employeeById(dev.employeeId) : null;
    UI.openModal(
      'Изъять ТСД из ячейки?',
      'Шкаф ' + dev.locker + ' · ряд ' + dev.row + ' · позиция ' + dev.col,
      '<div class="target-box" style="padding:18px">' +
      '<div class="target-label">Устройство в ячейке</div>' +
      '<div class="target-device" style="font-size:18px">' + ICONS.forKind(dev.kind, 22) + '<b>' + esc(dev.model) + '</b> · ' + esc(dev.id) + '</div>' +
      '<div class="target-meta">' +
      '<span class="chip">' + ICONS.get('grid', 14) + ' ячейка ' + WB.cellText(dev.row, dev.col) + '</span>' +
      '<span class="chip">' + ICONS.get('box', 14) + ' статус: ' + esc(WB.STATUS[dev.status].label) + '</span>' +
      (emp ? '<span class="chip">' + ICONS.get('user', 14) + ' закреплён: <b>' + esc(emp.name) + '</b></span>' : '') +
      '</div>' +
      '<div class="target-note">Устройство будет изъято из ячейки, ячейка освободится, закрепление снимется</div>' +
      '</div>' +
      '<div class="modal-actions">' +
      '<button class="btn btn--ghost" id="seizeCancel" type="button">Отмена</button>' +
      '<button class="btn btn--danger" id="seizeConfirm" type="button">' + ICONS.get('warn', 17) + ' Изъять</button>' +
      '</div>'
    );
    $('seizeCancel').addEventListener('click', () => UI.closeModal());
    $('seizeConfirm').addEventListener('click', () => {
      const res = WB.seizeDevice(dev.id);
      UI.closeModal();
      if (!res.ok) UI.toast('Ошибка', res.errors.join('. '), true);
      else {
        UI.toast('ТСД изъят', dev.model + ' · ' + dev.id + ' — ячейка ' + WB.cellText(dev.row, dev.col) + ' освобождена');
        renderTab();
      }
    });
  }

  /* шаг 2 привязки: выбор модели после скана ячейки */
  function openModelChooser(code) {
    const models = [];
    const push = (m) => { if (m && models.indexOf(m) === -1) models.push(m); };
    WB.state.devices.forEach((d) => push(d.model));
    WB.DEMO_MODELS.forEach((dm) => push(dm.model));

    const cards = models.map((m) => {
      const count = WB.state.devices.filter((d) => d.model === m).length;
      return (
        '<button class="model-card" type="button" data-model="' + esc(m) + '">' +
        '<div class="model-card-icon">' + ICONS.get('td', 22) + '</div>' +
        '<div class="model-card-name">' + esc(m) + '</div>' +
        '<div class="model-card-meta">' + (count ? 'в базе: ' + count + ' шт.' : 'новая модель') + '</div>' +
        '</button>'
      );
    }).join('');

    UI.openModal(
      'Выберите модель устройства',
      'Шаг 2 из 3 · ячейка ' + code + ' · дальше отсканируйте устройство',
      '<div class="model-grid">' + cards + '</div>' +
      '<div class="form-row" style="margin-top:14px">' +
      '<input class="input" id="pickModelCustom" placeholder="Или своя модель" style="flex:1">' +
      '<button class="btn btn--ghost" id="pickModelCustomBtn">' + ICONS.get('plus', 17) + ' Своя модель</button>' +
      '</div>'
    );

    const choose = (model) => {
      cellOps.pendingModel = model;
      const f = $('loadModel');
      if (f) f.value = model;
      UI.closeModal();
      UI.toast('Модель выбрана', model + ' · шаг 3: отсканируйте устройство для ячейки ' + code);
      const again = $('loadScan');
      if (again) again.focus();
    };

    $('modalBody').querySelectorAll('.model-card').forEach((btn) => {
      btn.addEventListener('click', () => choose(btn.dataset.model));
    });
    $('pickModelCustomBtn').addEventListener('click', () => {
      const v = ($('pickModelCustom').value || '').trim();
      if (!v) {
        UI.toast('Введите модель', 'Название модели — и можно сканировать устройство', true);
        return;
      }
      choose(v);
    });
  }

  function loadSubmit() {
    const input = $('loadScan');
    const id = input.value.trim();
    if (!id) return;

    /* --- быстрая привязка по коду ячейки (WSC####) --- */
    if (WB.isCellCode(id)) {
      input.value = '';
      const cellTarget = WB.parseCellCode(id);
      if (!cellTarget) {
        UI.toast('Код ячейки не найден', String(id).toUpperCase() + ' — такой ячейки нет в системе, проверьте этикетку', true);
        return;
      }
      const code = WB.cellCode(cellTarget.locker, cellTarget.row, cellTarget.col);

      /* недавно сканированное ТСД «ждёт» ячейку: скан ТСД → скан кода */
      const last = cellOps.lastBound;
      if (last && Date.now() - last.ts < 20000) {
        const dev = WB.deviceById(last.id);
        const clash = WB.deviceAt(cellTarget.locker, cellTarget.row, cellTarget.col);
        if (dev && clash && clash.id !== dev.id) {
          UI.toast('Ячейка занята', 'В ячейке ' + code + ' уже лежит ' + clash.id + ' — освободите её', true);
          return;
        }
        if (dev && (dev.locker !== cellTarget.locker || dev.row !== cellTarget.row || dev.col !== cellTarget.col)) {
          WB.moveDevice(dev.id, cellTarget.locker, cellTarget.row, cellTarget.col);
          cellOps.loaded.unshift({
            id: dev.id, model: dev.model,
            cell: 'Шкаф ' + cellTarget.locker + ' · ' + WB.cellText(cellTarget.row, cellTarget.col),
            ts: WB.fmtDateTime(WB.nowIso())
          });
          cellOps.lastBound = { id: dev.id, ts: Date.now() };
          const free = WB.freeCells();
          const next = free.find((c) => c.locker === cellTarget.locker) || free[0];
          if (next) cellOps.cell = next;
          UI.toast('ТСД закреплён', dev.id + ' → ячейка ' + code + ' (Шкаф ' + cellTarget.locker + ' · ' + WB.cellText(cellTarget.row, cellTarget.col) + ')');
          renderTab();
          const again = $('loadScan');
          if (again) again.focus();
          return;
        }
      }

      /* просто выбрали ячейку целью: скан кода → выбор модели → скан ТСД */
      cellOps.cell = { locker: cellTarget.locker, row: cellTarget.row, col: cellTarget.col };
      renderTab();
      openModelChooser(code);
      const again2 = $('loadScan');
      if (again2) again2.focus();
      return;
    }

    const cell = cellOps.cell;
    if (!cell) {
      UI.toast('Ячейка не выбрана', 'Отсканируйте код ячейки (WSC####) или кликните по карте', true);
      return;
    }
    if (!/^[\w\-.]{2,24}$/.test(id)) {
      input.value = '';
      UI.toast('Ошибка сканирования', '«' + id + '» — не ID ТСД и не код ячейки (WSC + 4 цифры)', true);
      return;
    }
    const existing = WB.deviceById(id);
    if (existing && existing.status === 'issued') {
      input.value = '';
      UI.toast('Нельзя загрузить', 'Устройство ' + id + ' находится на руках у сотрудника — сначала сдайте его', true);
      return;
    }
    const clash = WB.deviceAt(cell.locker, cell.row, cell.col);
    if (clash && clash.id !== id) {
      input.value = '';
      UI.toast('Ячейка занята', 'В ячейке ' + WB.cellText(cell.row, cell.col) + ' уже лежит ' + clash.id + ' — изымите его или выберите другую ячейку', true);
      return;
    }

    const res = WB.upsertDevice({
      id: id,
      model: $('loadModel').value || (existing ? existing.model : '') || 'Без модели',
      kind: $('loadKind').value,
      note: $('loadNote').value,
      locker: cell.locker,
      row: cell.row,
      col: cell.col,
      status: 'in_stock',
      employeeId: existing ? existing.employeeId : ''
    });

    if (!res.ok) {
      input.value = '';
      UI.toast('Не удалось загрузить', res.errors.join('. '), true);
      return;
    }

    cellOps.loaded.unshift({
      id: res.device.id,
      model: res.device.model,
      cell: 'Шкаф ' + res.device.locker + ' · ' + WB.cellText(res.device.row, res.device.col),
      ts: WB.fmtDateTime(WB.nowIso())
    });
    cellOps.lastBound = { id: res.device.id, ts: Date.now() };
    input.value = '';

    /* авто-переход на следующую свободную ячейку */
    const free = WB.freeCells();
    const next = free.find((c) => c.locker === cell.locker) || free[0];
    if (next) cellOps.cell = next;

    UI.toast('ТСД загружен', res.device.id + ' → Шкаф ' + cell.locker + ' · ' + WB.cellText(cell.row, cell.col));
    renderTab();
    const again = $('loadScan');
    if (again) again.focus();
  }

  function onCellOpClick(locker, row, col) {
    const dev = WB.deviceAt(locker, row, col);
    if (cellOps.mode === 'load') {
      if (dev) {
        UI.toast('Ячейка занята', 'В ней ' + dev.id + ' (' + dev.model + '). Освободите её кнопкой «Изъять ТСД»', true);
        return;
      }
      cellOps.cell = { locker: locker, row: row, col: col };
      renderTab();
      const again = $('loadScan');
      if (again) again.focus();
    } else {
      if (!dev) {
        UI.toast('Ячейка свободна', 'В ней нет устройства', true);
        return;
      }
      cellOps.cell = { locker: locker, row: row, col: col };
      renderTab();
      seizeModal(dev.id);
    }
  }

  /* ----- Смена: вход по бейджу и атрибуция ----- */
  function tabShift() {
    const cur = window.WBShift ? window.WBShift.current() : null;
    const started = window.WBShift ? window.WBShift.startedAt() : null;
    const s = WB.stats();
    const shiftLogs = WB.state.logs.filter((l) => l.type === 'shift');
    const attributed = WB.state.sessions.filter((x) => x.outBy && x.outBy !== '—').length;

    return (
      head('Смена', 'Рабочее место общее: база ТСД и операций одна для всех смен · вход по бейджу фиксирует, кто выдал и кто принял',
        '<button class="btn btn--ghost" data-act="shift-report">' + ICONS.get('sheet', 17) + ' Отчёт за смену</button>' +
        (canManage()
          ? '<button class="btn btn--primary" data-act="add-operator">' + ICONS.get('plus', 17) + ' Добавить пользователя</button>'
          : '')) +
      '<div class="stat-cards">' +
      statCard('Пользователей', WB.state.users.length, 'вход по бейджу', 'info') +
      statCard('Смена', cur ? 'открыта' : 'закрыта', cur ? esc(cur.name) : 'оператор не вошёл', cur ? 'ok' : 'warn') +
      statCard('Выдач на руках', s.openSessions + ' / ' + s.sessions, 'текущих / всего операций', 'violet') +
      statCard('Атрибуция', attributed, 'операций с указанием, кто выдал/принял', 'ok') +
      '</div>' +
      '<div class="split">' +
      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('user', 18) + ' Текущая смена</h3>' +
      (cur
        ? '<div class="emp-card"><div class="emp-avatar">' + esc(cur.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()) + '</div>' +
          '<div class="emp-meta"><div class="emp-name">' + esc(cur.name) + '</div>' +
          '<div class="emp-role">бейдж ' + esc(cur.id) + ' · вход ' + WB.fmtDateTime(started) + '</div></div>' +
          '<button class="btn btn--danger btn--sm" data-act="shift-out">Завершить смену</button></div>'
        : '<div class="empty">Смена не открыта. Пользователи входят по бейджу на главном экране.</div>') +
      '<h3 class="card-title" style="margin-top:18px">' + ICONS.get('shield', 18) + ' Кто может работать (' + WB.state.users.length + ')</h3>' +
      '<div class="table-wrap"><table class="table" style="min-width:560px"><thead><tr>' +
      '<th>Бейдж</th><th>ФИО</th><th>Роль</th><th>Смена</th></tr></thead><tbody>' +
      WB.state.users.map((u) =>
        '<tr><td class="mono">' + esc(u.id) + '</td>' +
        '<td>' + esc(u.name) + '</td>' +
        '<td><span class="badge badge--' + (WB.ROLES[u.role] || WB.ROLES.user).tone + '">' + esc(WB.roleLabel(u.role)) + '</span></td>' +
        '<td>' + (cur && cur.id === u.id ? '<span class="badge badge--ok">в смене</span>' : '<span style="opacity:.5">—</span>') + '</td></tr>'
      ).join('') +
      '</tbody></table></div>' +
      (canManage() ? '' : '<div class="hint-box" style="margin-top:12px">Составом пользователей и ролями управляет администратор приложения (вкладка «Доступы»)</div>') +
      '</div>' +
      '<div class="card">' +
      '<h3 class="card-title">' + ICONS.get('history', 18) + ' Входы и выходы</h3>' +
      (shiftLogs.length
        ? '<div class="log-list">' + shiftLogs.slice(0, 14).map(logItemHtml).join('') + '</div>'
        : '<div class="empty">Смены пока не открывались</div>') +
      '</div></div>'
    );
  }

  /* ------------------ отчёт за смену ------------------ */
  /* Показывает: кто работал, что выдал/принял за смену, что на руках
     и где просрочка. Выгрузка в CSV и печать — для приёма-передачи. */
  function shiftReportData() {
    const cur = window.WBShift ? window.WBShift.current() : null;
    const started = window.WBShift ? window.WBShift.startedAt() : null;
    const periodStart = started ? new Date(started).getTime() : Date.now() - 24 * 3600000;
    const label = cur
      ? 'Смена: ' + cur.name + ' (бейдж ' + cur.id + ') · вход ' + WB.fmtDateTime(started)
      : 'Период: последние 24 часа (смена сейчас не открыта)';
    const inPeriod = (iso) => !!iso && new Date(iso).getTime() >= periodStart;

    const ops = WB.state.sessions
      .filter((s) => inPeriod(s.out) || inPeriod(s.in))
      .slice()
      .sort((a, b) => new Date(b.out) - new Date(a.out));
    const issued = ops.filter((s) => inPeriod(s.out));
    const returned = ops.filter((s) => inPeriod(s.in));

    const shiftLogs = WB.state.logs.filter((l) => l.type === 'shift' && inPeriod(l.ts));

    const now = Date.now();
    const held = WB.state.sessions
      .filter((s) => !s.in)
      .slice()
      .sort((a, b) => new Date(a.out) - new Date(b.out));
    const overdue = held.filter((s) => {
      const dev = WB.deviceById(s.deviceId);
      return !!(dev && dev.dueAt && new Date(dev.dueAt).getTime() < now);
    });

    return { cur: cur, started: started, label: label, periodStart: periodStart, ops: ops, issued: issued, returned: returned, shiftLogs: shiftLogs, held: held, overdue: overdue };
  }

  function shiftReportRows() {
    const r = shiftReportData();
    const rows = [];
    rows.push(['ОТЧЁТ ЗА СМЕНУ']);
    rows.push(['Период', r.label]);
    rows.push(['Сформирован', WB.fmtDateTime(WB.nowIso())]);
    rows.push([]);
    rows.push(['Сводка']);
    rows.push(['Выдано', r.issued.length]);
    rows.push(['Принято (сдано)', r.returned.length]);
    rows.push(['На руках сейчас', r.held.length]);
    rows.push(['Из них просрочено', r.overdue.length]);
    rows.push([]);
    rows.push(['Кто работал за период']);
    rows.push(['Когда', 'Событие']);
    r.shiftLogs.forEach((l) => rows.push([WB.fmtDateTime(l.ts), l.text]));
    if (!r.shiftLogs.length) rows.push(['—', 'входов/выходов за период не было']);
    rows.push([]);
    rows.push(['Операции за период']);
    rows.push(['Устройство', 'Модель', 'Сотрудник', 'Получено', 'Выдал', 'Сдано', 'Принял']);
    r.ops.forEach((s) => {
      const dev = WB.deviceById(s.deviceId);
      const emp = WB.employeeById(s.employeeId);
      rows.push([s.deviceId, dev ? dev.model : '—', emp ? emp.name : (s.employeeId || '—'),
        WB.fmtDateTime(s.out), s.outBy || '—', s.in ? WB.fmtDateTime(s.in) : '—', s.inBy || '—']);
    });
    if (!r.ops.length) rows.push(['—', '—', '—', '—', '—', '—', '—']);
    rows.push([]);
    rows.push(['На руках сейчас']);
    rows.push(['Устройство', 'Модель', 'Сотрудник', 'Получено', 'Срок ротации', 'Статус']);
    r.held.forEach((s) => {
      const dev = WB.deviceById(s.deviceId);
      const emp = WB.employeeById(s.employeeId);
      const isOverdue = r.overdue.indexOf(s) > -1;
      rows.push([s.deviceId, dev ? dev.model : '—', emp ? emp.name : (s.employeeId || '—'),
        WB.fmtDateTime(s.out), dev && dev.dueAt ? WB.fmtDate(dev.dueAt) : '—', isOverdue ? 'ПРОСРОЧЕН' : 'в норме']);
    });
    if (!r.held.length) rows.push(['—', '—', '—', '—', '—', 'всё сдано']);
    return rows;
  }

  function shiftReportCsv() {
    const rows = shiftReportRows();
    const text = '\ufeff' + rows
      .map((r) => r.map((c) => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(';'))
      .join('\r\n');
    return { name: 'wb-lockers-otchet-za-smenu.csv', text: text };
  }

  /* ------------------ этикетки ячеек: код + штрихкод (Code39) ------------------ */
  /* Каждая ячейка получает свой код L{шкаф}{ряд}{колонка} (L1A03) — это её
     «имя» в работе: выдача и сдача подтверждаются сканом этой этикетки. */
  const CODE39 = {
    '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw',
    '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
    A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn', F: 'nnwnwwnnn',
    G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn', K: 'wnnnnnnww', L: 'nnwnnnnww',
    M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn', P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn',
    S: 'nnwnnnwwn', T: 'nnnnwnwwn', U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw',
    Y: 'wwnnwnnnn', Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn',
    '*': 'nwnnwnwnn', $: 'nwnwnwnnn', '/': 'nwnwnnnwn', '+': 'nwnnnwnwn', '%': 'nnnwnwnwn'
  };

  /* SVG-штрихкод Code39 для кода ячейки (печатается на этикетку) */
  function cellCode39Svg(code) {
    const chars = ('*' + String(code).toUpperCase() + '*').split('');
    let x = 0;
    let bars = '';
    chars.forEach((ch) => {
      const pat = CODE39[ch];
      if (!pat) return;
      for (let i = 0; i < 9; i++) {
        const w = pat[i] === 'w' ? 2 : 1;
        if (i % 2 === 0) bars += '<rect x="' + x + '" y="0" width="' + w + '" height="1"/>';
        x += w;
      }
      x += 1; /* межсимвольный интервал */
    });
    return '<svg viewBox="0 0 ' + x + ' 1" preserveAspectRatio="none" ' +
      'style="width:34mm; height:11mm" shape-rendering="crispEdges" fill="#000">' + bars + '</svg>';
  }

  function printCellLabels() {
    const pages = WB.LOCKERS.map((locker) => {
      const labels = [];
      WB.ROWS.forEach((row) => {
        WB.COLS.forEach((col) => {
          const code = WB.cellCode(locker, row, col);
          labels.push(
            '<div class="cell-label">' +
            '<div class="cell-label-code">' + esc(code) + '</div>' +
            '<div class="cell-label-sub">Шкаф ' + locker + ' · ' + WB.cellText(row, col) + '</div>' +
            cellCode39Svg(code) +
            '</div>'
          );
        });
      });
      return '<h2>Шкаф ' + locker + '</h2><div class="cell-label-grid">' + labels.join('') + '</div>';
    }).join('<div style="page-break-before:always"></div>');

    printHtml('Коды ячеек WB Lockers',
      '<h1>Этикетки ячеек</h1>' +
      '<p>Распечатайте и наклейте на ячейки. Скан этикетки — это действие с ячейкой (выдача или сдача).</p>' +
      '<style>' +
      '.cell-label-grid{display:grid; grid-template-columns:repeat(4,1fr); gap:6px; margin:10px 0}' +
      '.cell-label{border:1px dashed #999; padding:6px 8px; text-align:center; page-break-inside:avoid}' +
      '.cell-label-code{font:700 22px/1.1 Arial; letter-spacing:1px}' +
      '.cell-label-sub{font:11px Arial; color:#555; margin:2px 0 4px}' +
      'h2{page-break-after:avoid; font-size:15px}' +
      '</style>' + pages);
    UI.toast('Этикетки готовы', 'В окне печати выберите «Сохранить как PDF» или печать');
  }

  function printHtml(title, bodyHtml) {
    const w = window.open('', '_blank');
    if (!w) {
      UI.toast('Печать недоступна', 'Разрешите всплывающие окна для печати', true);
      return;
    }
    w.document.write(
      '<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>' + esc(title) + '</title>' +
      '<style>body{font-family:Arial,sans-serif; color:#111; padding:24px; font-size:13px}' +
      'table{border-collapse:collapse; width:100%; margin:10px 0}th,td{border:1px solid #999; padding:6px 8px; text-align:left}' +
      'th{background:#eee}h1{font-size:18px}h2{font-size:14px; margin:18px 0 6px}.bad{color:#c00; font-weight:bold}p{margin:4px 0}</style>' +
      '</head><body>' + bodyHtml + '</body></html>'
    );
    w.document.close();
    setTimeout(() => { try { w.focus(); w.print(); } catch (e) { /* noop */ } }, 300);
  }

  function openShiftReport() {
    const r = shiftReportData();
    const body =
      '<div class="stat-cards" style="grid-template-columns:repeat(4,1fr)">' +
      '<div class="stat-card"><div class="stat-label">Выдано</div><div class="stat-value">' + r.issued.length + '</div></div>' +
      '<div class="stat-card"><div class="stat-label">Принято</div><div class="stat-value">' + r.returned.length + '</div></div>' +
      '<div class="stat-card"><div class="stat-label">На руках</div><div class="stat-value">' + r.held.length + '</div></div>' +
      '<div class="stat-card"><div class="stat-label">Просрочено</div><div class="stat-value"' +
      (r.overdue.length ? ' style="color:#ff5c7a"' : '') + '>' + r.overdue.length + '</div></div>' +
      '</div>' +
      '<h3 class="card-title" style="margin-top:16px">' + ICONS.get('users', 18) + ' Кто работал за период</h3>' +
      (r.shiftLogs.length
        ? '<div class="log-list">' + r.shiftLogs.slice(0, 10).map(logItemHtml).join('') + '</div>'
        : '<div class="empty">Входов и выходов за период не было</div>') +
      '<h3 class="card-title" style="margin-top:16px">' + ICONS.get('history', 18) + ' Операции за период (' + r.ops.length + ')</h3>' +
      (r.ops.length
        ? '<div class="table-wrap"><table class="table" style="min-width:640px"><thead><tr>' +
          '<th>Устройство</th><th>Модель</th><th>Сотрудник</th><th>Получено</th><th>Выдал</th><th>Сдано</th><th>Принял</th>' +
          '</tr></thead><tbody>' +
          r.ops.slice(0, 25).map((s) => {
            const dev = WB.deviceById(s.deviceId);
            const emp = WB.employeeById(s.employeeId);
            return '<tr><td class="mono">' + esc(s.deviceId) + '</td><td>' + esc(dev ? dev.model : '—') + '</td>' +
              '<td>' + esc(emp ? emp.name : (s.employeeId || '—')) + '</td>' +
              '<td>' + esc(WB.fmtDateTime(s.out)) + '</td><td>' + esc(s.outBy || '—') + '</td>' +
              '<td>' + (s.in ? esc(WB.fmtDateTime(s.in)) : '<span class="badge badge--warn">на руках</span>') + '</td>' +
              '<td>' + esc(s.inBy || '—') + '</td></tr>';
          }).join('') +
          '</tbody></table></div>'
        : '<div class="empty">Операций за период не было</div>') +
      '<h3 class="card-title" style="margin-top:16px">' + ICONS.get('box', 18) + ' На руках сейчас (' + r.held.length + ')</h3>' +
      (r.held.length
        ? '<div class="table-wrap"><table class="table" style="min-width:640px"><thead><tr>' +
          '<th>Устройство</th><th>Сотрудник</th><th>Получено</th><th>Срок</th><th>Статус</th></tr></thead><tbody>' +
          r.held.map((s) => {
            const dev = WB.deviceById(s.deviceId);
            const emp = WB.employeeById(s.employeeId);
            const isOverdue = r.overdue.indexOf(s) > -1;
            return '<tr><td class="mono">' + esc(s.deviceId) + '</td>' +
              '<td>' + esc(emp ? emp.name : (s.employeeId || '—')) + '</td>' +
              '<td>' + esc(WB.fmtDateTime(s.out)) + '</td>' +
              '<td>' + esc(dev && dev.dueAt ? WB.fmtDate(dev.dueAt) : '—') + '</td>' +
              '<td>' + (isOverdue ? '<span class="badge badge--bad">просрочен</span>' : '<span class="badge badge--ok">в норме</span>') + '</td></tr>';
          }).join('') +
          '</tbody></table></div>'
        : '<div class="empty">Все устройства сданы — на руках пусто</div>') +
      '<div class="modal-actions" style="margin-top:18px">' +
      '<button class="btn btn--ghost" id="reportClose">Закрыть</button>' +
      '<button class="btn btn--ghost" id="reportPrint">' + ICONS.get('sheet', 17) + ' Печать</button>' +
      '<button class="btn btn--primary" id="reportCsv">' + ICONS.get('download', 17) + ' Скачать CSV</button>' +
      '</div>';

    UI.openModal('Отчёт за смену', r.label, body);

    $('reportClose').addEventListener('click', () => UI.closeModal());
    $('reportCsv').addEventListener('click', () => {
      const c = shiftReportCsv();
      const blob = new Blob([c.text], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = c.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      UI.toast('CSV выгружен', c.name);
    });
    $('reportPrint').addEventListener('click', () => {
      const rows = shiftReportRows();
      const styled = rows.map((line) => {
        if (!line.length) return '<tr style="height:10px"><td colspan="7"></td></tr>';
        if (line.length === 1) return '<tr><td colspan="7"><b>' + esc(line[0]) + '</b></td></tr>';
        return '<tr>' + line.map((c) => '<td>' + esc(c) + '</td>').join('') + '</tr>';
      }).join('');
      printHtml('Отчёт за смену',
        '<h1>Отчёт за смену</h1><p>' + esc(r.label) + '</p>' +
        '<p>Сформирован: ' + esc(WB.fmtDateTime(WB.nowIso())) + '</p>' +
        '<table>' + styled + '</table>');
    });
  }

  /* ------------------ резервные копии: список и восстановление ------------------ */
  function restoreFromBackup(id, tsLabel) {
    UI.openModal(
      'Восстановление из бэкапа',
      'Снимок от ' + tsLabel,
      '<div class="hint-box hint-box--warn">' + ICONS.get('warn', 16) +
      ' <b>Внимание!</b> Текущие данные будут полностью заменены снимком от <b>' + esc(tsLabel) + '</b>. ' +
      'Все изменения, сделанные после этого времени, будут потеряны.</div>' +
      '<div class="modal-actions" style="margin-top:16px">' +
      '<button class="btn btn--ghost" id="restoreCancel">Отмена</button>' +
      '<button class="btn btn--danger" id="restoreConfirm">' + ICONS.get('history', 17) + ' Восстановить</button>' +
      '</div>'
    );
    $('restoreCancel').addEventListener('click', () => UI.closeModal());
    $('restoreConfirm').addEventListener('click', () => {
      UI.closeModal();
      UI.toast('Восстановление...', 'Загружаем снимок из Google Таблицы');
      GS.restoreBackup(id)
        .then((st) => {
          const res = WB.replaceState(st);
          if (!res.ok) throw new Error((res.errors || []).join('. ') || 'Снимок повреждён');
          WB.addLog('admin', 'База восстановлена из бэкапа от ' + tsLabel +
            ': устройств ' + res.devices + ', сотрудников ' + res.employees + ', операций ' + res.sessions, '—', '—');
          UI.toast('База восстановлена', 'Устройств: ' + res.devices + ', сотрудников: ' + res.employees + ', операций: ' + res.sessions);
          renderTab();
        })
        .catch((err) => {
          UI.toast('Ошибка восстановления', err.message, true);
        });
    });
  }

  function openBackupsModal() {
    const open = (body) => UI.openModal('Резервные копии', 'Лист «Бэкапы» вашей Google Таблицы · хранятся последние 10 снимков', body);
    open('<div class="empty">Загружаем список бэкапов…</div>');
    GS.listBackups()
      .then((list) => {
        const body = list.length
          ? '<div class="table-wrap"><table class="table" style="min-width:520px"><thead><tr>' +
            '<th>Когда</th><th>Размер</th><th></th></tr></thead><tbody>' +
            list.map((b) =>
              '<tr><td>' + esc(WB.fmtDateTime(b.ts)) + '</td>' +
              '<td>' + Math.round((Number(b.size) || 0) / 1024) + ' КБ · ' + (Number(b.parts) || 1) + ' ч.</td>' +
              '<td style="text-align:right"><button class="btn btn--danger btn--sm" data-restore="' + esc(b.id) + '" data-ts="' + esc(WB.fmtDateTime(b.ts)) + '">Восстановить</button></td></tr>'
            ).join('') +
            '</tbody></table></div>'
          : '<div class="empty">Бэкапов пока нет. Нажмите «Бэкап базы сейчас» или дождитесь ежедневного авто-бэкапа.</div>';
        open(body);
        $('modalBody').querySelectorAll('[data-restore]').forEach((btn) => {
          btn.addEventListener('click', () => restoreFromBackup(btn.dataset.restore, btn.dataset.ts));
        });
      })
      .catch((err) => {
        open('<div class="empty">Не удалось загрузить список: ' + esc(err.message) + '</div>');
      });
  }

  /* добавление/изменение пользователя (доступы) */
  function userModal(existingId) {
    const u = existingId ? WB.userById(existingId) : null;
    const roleOptions = Object.keys(WB.ROLES)
      .map((r) => '<option value="' + r + '"' + (u && u.role === r ? ' selected' : (!u && r === 'user' ? ' selected' : '')) + '>' + esc(WB.ROLES[r].label) + '</option>')
      .join('');
    UI.openModal(
      u ? 'Пользователь ' + u.id : 'Новый пользователь',
      'Доступ по бейджу' + (canManage() ? '' : ' · роль назначает администратор приложения'),
      '<form id="opForm"><div class="form-grid">' +
      '<div class="field"><label class="field-label" for="opId">ID бейджа</label>' +
      '<input class="input" id="opId" value="' + esc(u ? u.id : '') + '" placeholder="919576"></div>' +
      '<div class="field"><label class="field-label" for="opName">ФИО</label>' +
      '<input class="input" id="opName" value="' + esc(u ? u.name : '') + '" placeholder="Иванов Иван Иванович"></div>' +
      '<div class="field"><label class="field-label" for="opRole">Роль</label>' +
      '<select class="select" id="opRole"' + (canManage() ? '' : ' disabled') + '>' + roleOptions + '</select></div>' +
      '</div><div class="modal-actions" style="margin-top:16px">' +
      '<button class="btn btn--ghost" type="button" id="modalCancel">Отмена</button>' +
      '<button class="btn btn--primary" type="submit">' + ICONS.get('save', 17) + ' Сохранить</button>' +
      '</div></form>'
    );
    $('opForm').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const res = WB.upsertUser({
        id: $('opId').value,
        name: $('opName').value,
        role: canManage() ? $('opRole').value : u ? u.role : 'user'
      });
      if (!res.ok) {
        UI.toast('Не удалось сохранить', res.errors.join('. '), true);
        return;
      }
      UI.closeModal();
      UI.toast('Сохранено', res.user.name + ' (бейдж ' + res.user.id + ') · ' + WB.roleLabel(res.user.role));
      renderTab();
    });
    $('modalCancel').addEventListener('click', () => UI.closeModal());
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
    '      if (data.sessions) {\n' +
    '        const ops = ss.getSheetByName("Операции") || ss.insertSheet("Операции");\n' +
    '        ops.clear();\n' +
    '        data.sessions.forEach(function (r) { ops.appendRow(r); });\n' +
    '        ops.setFrozenRows(1);\n' +
    '      }\n' +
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
      '<div class="form-row" style="margin-top:10px">' +
      '<button class="btn btn--ghost" data-act="gs-ping">' + ICONS.get('zap', 17) + ' Проверить связь</button>' +
      '<button class="btn btn--primary" data-act="gs-sync">' + ICONS.get('refresh', 17) + ' Синхронизировать справочник</button>' +
      '</div>' +
      '<div class="form-row" style="margin-top:10px">' +
      '<button class="btn btn--primary" data-act="gs-publish">' + ICONS.get('upload', 17) + ' Опубликовать в облако</button>' +
      '<button class="btn btn--ghost" data-act="gs-pull">' + ICONS.get('download', 17) + ' Загрузить с других ПК</button>' +
      '</div>' +
      '<div class="form-row" style="margin-top:10px">' +
      '<button class="btn btn--ghost" data-act="gs-backup">' + ICONS.get('save', 17) + ' Бэкап базы сейчас</button>' +
      '<button class="btn btn--ghost" data-act="gs-backups">' + ICONS.get('history', 17) + ' Мои бэкапы и восстановление</button>' +
      '</div>' +
      '<div class="hint-box" style="margin-top:14px">' + ICONS.get('info', 15) +
      ' <b>База общая между ПК — работает всегда.</b> Изменения с других ПК подтягиваются автоматически каждые 30 секунд ' +
      'и мгновенно при любом действии: 2–3 компьютера работают как одно рабочее место, ждать и обновлять страницу не нужно. ' +
      'Запись идёт только при реальных изменениях. В очереди на отправку: <b>' + GS.pending() + '</b><br>' + status + '</div>' +
      '<div class="hint-box" style="margin-top:10px">' + ICONS.get('shield', 15) +
      ' <b>Авто-бэкап.</b> Раз в сутки снимок базы автоматически сохраняется в лист «Бэкапы» вашей таблицы ' +
      '(последние 10 снимков, старые удаляются сами). Последний: <b>' +
      (GS.cfg().lastBackup ? esc(WB.fmtDateTime(GS.cfg().lastBackup)) : 'ещё не делался') + '</b>. ' +
      'Восстановление из бэкапа полностью заменяет текущие данные снимком — используйте при потере или порче базы.</div>' +
      '<div class="hint-box hint-box--warn" style="margin-top:10px">' + ICONS.get('warn', 15) +
      ' Лист <b>«Состояние»</b> — служебный (снимок базы для обмена между ПК, длинные данные режутся на ячейки B1, B2…). ' +
      'Полностью нормально, что там видно код. Руками этот лист править не нужно.</div>' +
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

  /* отчёт массовых операций */
  function renderBulkReport(title, summary, lines) {
    const el = $('bulkReport');
    if (!el) return;
    el.innerHTML =
      '<div class="hint-box"><b>' + esc(title) + '</b> — ' + esc(summary) +
      (lines && lines.length
        ? '<br>' + lines.slice(0, 10).map(esc).join('<br>') + (lines.length > 10 ? '<br>… ещё ' + (lines.length - 10) : '')
        : '') +
      '</div>';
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
          if (confirm('Очистить события журнала? Таблица операций (получено/сдано) сохранится.')) {
            WB.state.logs.length = 0;
            WB.save();
            UI.toast('События очищены', 'Операции «получено / сдано» не затронуты');
            renderTab();
          }
        } else if (act === 'dev-history') {
          deviceHistoryModal(id);
        } else if (act === 'audit-start') {
          audit.rows = [];
          audit.active = true;
          audit.startedAt = WB.nowIso();
          renderTab();
          UI.toast('Сверка начата', 'Обходите шкафы и сканируйте ТСД по порядку');
          const ai = $('auditScan');
          if (ai) ai.focus();
        } else if (act === 'audit-finish') {
          audit.active = false;
          const r = auditResults();
          WB.addLog('admin', 'Сверка завершена: сверено ' + audit.rows.length + ', на месте ' + r.ok +
            ', расхождений ' + r.mismatch + ', лишних ' + r.extra + ', недостача ' + r.missing.length, '—', '—');
          renderTab();
          UI.toast('Сверка завершена', 'Сверено ' + audit.rows.length + ' · недостача ' + r.missing.length + ' · лишних ' + r.extra);
        } else if (act === 'audit-cancel') {
          if (confirm('Отменить сверку? Текущие результаты будут потеряны.')) {
            audit.active = false;
            audit.rows = [];
            audit.startedAt = null;
            renderTab();
          }
        } else if (act === 'audit-clear') {
          audit.rows = [];
          audit.startedAt = null;
          renderTab();
        } else if (act === 'export-csv') {
          downloadCsv(id || 'devices');
        } else if (act === 'go-gsheet') {
          tab = 'gsheet';
          renderNav();
          renderTab();
        } else if (act === 'bulk-load') {
          const text = $('bulkList') ? $('bulkList').value : '';
          if (!text.trim()) {
            UI.toast('Список пуст', 'Вставьте ID ТСД — по одному в строке', true);
            return;
          }
          const res = WB.bulkLoad(text, {
            model: $('loadModel') ? $('loadModel').value : '',
            kind: $('loadKind') ? $('loadKind').value : 'other',
            note: $('loadNote') ? $('loadNote').value : ''
          });
          renderTab();
          renderBulkReport('Загрузка списком', 'загружено ' + res.added.length +
            (res.skipped.length ? ', пропущено ' + res.skipped.length : '') +
            (res.errors.length ? ', ошибок ' + res.errors.length : ''), res.log.concat(res.skipped, res.errors));
          UI.toast('Массовая загрузка', 'Загружено ' + res.added.length + (res.errors.length ? ', ошибок ' + res.errors.length : ''), !!res.errors.length);
        } else if (act === 'bulk-seize') {
          const text = $('bulkList') ? $('bulkList').value : '';
          if (!text.trim()) {
            UI.toast('Список пуст', 'Вставьте ID ТСД для изъятия', true);
            return;
          }
          if (confirm('Изъять устройства из списка? Ячейки освободятся.')) {
            const res = WB.bulkSeize(text);
            renderTab();
            renderBulkReport('Изъятие списком', 'изъято ' + res.done.length + (res.errors.length ? ', ошибок ' + res.errors.length : ''), res.errors);
            UI.toast('Массовое изъятие', 'Изъято ' + res.done.length + (res.errors.length ? ', ошибок ' + res.errors.length : ''), !!res.errors.length);
          }
        } else if (act === 'seize-locker') {
          const n = parseInt(id, 10);
          const occupied = WB.lockerStats()[n - 1].occupied;
          if (!occupied) {
            UI.toast('Пусто', 'В шкафу ' + n + ' нет устройств', true);
            return;
          }
          if (confirm('Изъять ВСЕ устройства из Шкафа ' + n + '? Количество: ' + occupied + '. Ячейки освободятся.')) {
            const res = WB.seizeLocker(n);
            UI.toast('Шкаф ' + n + ' очищен', 'Изъято устройств: ' + res.done.length);
            renderTab();
          }
        } else if (act === 'print-cells') {
          printCellLabels();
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
        } else if (act === 'gs-pull') {
          GS.pull()
            .then((remote) => {
              if (!remote) {
                UI.toast('В облаке пока нет данных', 'Сначала опубликуйте базу хотя бы с одного ПК', true);
                renderTab();
                return;
              }
              const m = WB.mergeRemote(remote);
              UI.toast('Загружено с других ПК', 'Новых записей: ' + m.added + ', обновлено: ' + m.updated);
              renderTab();
            })
            .catch((err) => {
              UI.toast('Ошибка загрузки', err.message, true);
            });
        } else if (act === 'gs-publish') {
          UI.toast('Публикация...', 'Сверяем данные между ПК и выгружаем в таблицу');
          GS.publish()
            .then((m) => {
              UI.toast('Опубликовано', m && (m.added || m.updated)
                ? 'Заодно подтянули изменений: ' + (m.added + m.updated) + ' — теперь база одинаковая'
                : 'Данные видны на других ПК');
              renderTab();
            })
            .catch((err) => {
              UI.toast('Ошибка публикации', err.message, true);
              renderTab();
            });
        } else if (act === 'shift-report') {
          openShiftReport();
        } else if (act === 'gs-backup') {
          UI.toast('Бэкап...', 'Сохраняем снимок базы в Google Таблицу');
          GS.backupNow()
            .then(() => {
              UI.toast('Бэкап готов', 'Снимок сохранён в лист «Бэкапы»');
              renderTab();
            })
            .catch((err) => {
              UI.toast('Ошибка бэкапа', err.message, true);
              renderTab();
            });
        } else if (act === 'gs-backups') {
          openBackupsModal();
        } else if (act === 'gs-copy') {
          const done = () => UI.toast('Код скопирован', 'Вставьте его в Apps Script вашей таблицы');
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(APPS_SCRIPT_SNIPPET).then(done, done);
          } else {
            done();
          }
        } else if (act === 'mode-load') {
          cellOps.mode = 'load';
          renderTab();
        } else if (act === 'mode-seize') {
          cellOps.mode = 'seize';
          renderTab();
        } else if (act === 'next-free') {
          const free = WB.freeCells();
          if (!free.length) {
            UI.toast('Нет свободных ячеек', 'Все слоты заняты', true);
          } else {
            cellOps.cell = free[0];
            cellOps.mode = 'load';
            UI.toast('Ячейка выбрана', 'Шкаф ' + free[0].locker + ' · ' + WB.cellText(free[0].row, free[0].col));
            renderTab();
          }
        } else if (act === 'seize-run') {
          seizeModal(id);
        } else if (act === 'add-operator') {
          if (!canManage()) {
            UI.toast('Нет прав', 'Пользователями и ролями управляет администратор приложения', true);
            return;
          }
          userModal(null);
        } else if (act === 'edit-operator') {
          if (!canManage()) {
            UI.toast('Нет прав', 'Пользователями и ролями управляет администратор приложения', true);
            return;
          }
          userModal(id);
        } else if (act === 'del-operator') {
          if (!canManage()) {
            UI.toast('Нет прав', 'Пользователями и ролями управляет администратор приложения', true);
            return;
          }
          if (confirm('Удалить доступ ' + id + '? Пользователь больше не сможет войти по бейджу.')) {
            const res = WB.removeUser(id);
            if (!res.ok) UI.toast('Ошибка', res.errors.join('. '), true);
            else {
              UI.toast('Удалён', 'Доступ ' + id + ' отозван');
              renderTab();
            }
          }
        } else if (act === 'role-hub') {
          if (!canManage()) {
            UI.toast('Нет прав', 'Назначать админов Хаба может только администратор приложения', true);
            return;
          }
          const res = WB.setUserRole(id, 'hub_admin');
          if (!res.ok) UI.toast('Ошибка', res.errors.join('. '), true);
          else {
            UI.toast('Назначен админом Хаба', res.user.name + ' (' + res.user.id + ')');
            renderTab();
          }
        } else if (act === 'role-user') {
          if (!canManage()) {
            UI.toast('Нет прав', 'Снимать админов Хаба может только администратор приложения', true);
            return;
          }
          if (confirm('Снять админа Хаба? Останется роль «Пользователь» — работа в киоске.')) {
            const res = WB.setUserRole(id, 'user');
            if (!res.ok) UI.toast('Ошибка', res.errors.join('. '), true);
            else {
              UI.toast('Админ Хаба снят', res.user.name + ' (' + res.user.id + ') — роль «Пользователь»');
              renderTab();
            }
          }
        } else if (act === 'shift-out') {
          window.WBShift.logout();
          UI.toast('Смена закрыта', 'Операции теперь не будут привязаны к вам');
          renderTab();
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

    const flSesSearch = $('flSesSearch');
    if (flSesSearch) {
      flSesSearch.addEventListener('input', () => {
        filters.sesSearch = flSesSearch.value;
        const pos = flSesSearch.selectionStart;
        renderTab();
        const again = $('flSesSearch');
        again.focus();
        again.setSelectionRange(pos, pos);
      });
    }

    const flStatsSearch = $('flStatsSearch');
    if (flStatsSearch) {
      flStatsSearch.addEventListener('input', () => {
        filters.statsSearch = flStatsSearch.value;
        const pos = flStatsSearch.selectionStart;
        renderTab();
        const again = $('flStatsSearch');
        again.focus();
        again.setSelectionRange(pos, pos);
      });
    }

    /* вкладка «Ячейки»: форма загрузки и карта */
    const loadForm = $('loadForm');
    if (loadForm) {
      loadForm.addEventListener('submit', (ev) => {
        ev.preventDefault();
        loadSubmit();
      });
    }

    const cellsMap = $('cellsMap');
    if (cellsMap) {
      cellsMap.querySelectorAll('.cell').forEach((el) => {
        el.addEventListener('click', () => onCellOpClick(+el.dataset.locker, el.dataset.row, +el.dataset.col));
      });
    }

    /* вкладка «Сверка»: поле сканирования */
    const auditForm = $('auditForm');
    if (auditForm) {
      auditForm.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const input = $('auditScan');
        const value = input ? input.value : '';
        auditScan(value);
        if (input) input.value = '';
      });
    }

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
        UI.toast('Настройки сохранены',
          c.enabled ? 'Интеграция включена — обмен с ПК постоянный, без ожидания' : 'Интеграция выключена');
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

    /* общая база между ПК: при старте и периодически забираем изменения из облака */
    if (window.GS) {
      const pullOnce = () => {
        GS.pull()
          .then((remote) => {
            if (remote) {
              const merged = WB.mergeRemote(remote);
              if (merged.ok && (merged.added || merged.updated)) {
                UI.toast('Синхронизация', 'Подтянуто изменений с других ПК: ' + (merged.added + merged.updated));
              }
            }
          })
          .catch(() => {});
      };
      /* обмен только при действиях: первый pull при открытии окна («открыл»),
         дальше чтение подключается к сканам/кликам пользователя (см. gsheet.js).
         Фонового опроса при бездействии НЕТ — ни чтений, ни записей. */
      setTimeout(pullOnce, 800);

      /* авто-бэкап базы: раз в сутки снимок уходит в лист «Бэкапы» */
      setTimeout(() => {
        GS.autoBackup()
          .then((res) => {
            if (res) UI.toast('Авто-бэкап', 'Снимок базы сохранён в лист «Бэкапы»');
          })
          .catch(() => {});
      }, 5000);
    }

    /* единая идентичность окна: панель следует за сменой */
    window.addEventListener('wb:shift', (ev) => {
      const op = ev.detail && ev.detail.operator;
      if (adminUser && op && op.id === adminUser.id) return; /* тот же пользователь */
      const wasOpen = $('adminSection') && !$('adminSection').hidden;
      adminUser = null;
      if (wasOpen) {
        closeAdmin();
        UI.toast(
          op ? 'Бейдж в окне сменился' : 'Смена завершена',
          op ? 'Работает ' + op.name + ' — откройте панель его бейджем' : 'Админ-панель закрыта вместе со сменой'
        );
      }
    });

    /* «Завершить смену» в панели — это общий выход из окна */
    $('btnLogout').addEventListener('click', () => {
      const cur = window.WBShift ? window.WBShift.current() : null;
      if (!cur) {
        closeAdmin();
        return;
      }
      if (!confirm('Завершить смену и выйти?')) return;
      window.WBShift.logout();
    });
  });
})();

