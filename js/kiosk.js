/* ============================================================
   WB LOCKERS — главное окно (киоск).
   Одно окно сканирования для выдачи и сдачи:
     • отсканован бейдж сотрудника → выбор модели → показывается
       шкаф и ячейка, ОТКУДА взять → скан устройства подтверждает;
     • отскановано устройство на руках → показывается ячейка,
       КУДА вернуть → подтверждение сдачи;
     • отскановано устройство в шкафу → показывается, где оно лежит.
   ============================================================ */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (v) =>
    String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ------------------ UI-хелперы (общие с админкой) ------------------ */
  const UI = {
    toast(title, sub, bad) {
      const wrap = $('toasts');
      const el = document.createElement('div');
      el.className = 'toast' + (bad ? ' toast--bad' : '');
      el.innerHTML = '<b>' + esc(title) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '');
      wrap.appendChild(el);
      setTimeout(() => {
        el.style.transition = 'opacity .3s ease, transform .3s ease';
        el.style.opacity = '0';
        el.style.transform = 'translateX(24px)';
        setTimeout(() => el.remove(), 320);
      }, 3800);
    },

    openModal(title, sub, bodyHtml) {
      $('modalTitle').textContent = title || '';
      $('modalSub').textContent = sub || '';
      $('modalSub').style.display = sub ? '' : 'none';
      $('modalBody').innerHTML = bodyHtml || '';
      $('modal').hidden = false;
    },

    closeModal() {
      $('modal').hidden = true;
      $('modalBody').innerHTML = '';
    },

    modalOpen() {
      return !$('modal').hidden;
    }
  };
  window.UI = UI;

  /* ------------------ состояние сценария ------------------ */
  /* шаги: scan | no-devices | take | return | info */
  const flow = {
    step: 'scan',
    employee: null,
    device: null, /* целевое устройство */
    error: ''
  };

  let resetTimer = null;
  let countdownTimer = null;

  /* ------------------ смена оператора (вход по бейджу) ------------------ */
  const SHIFT_KEY = 'wb_lockers_shift';
  const shift = { operator: null, startedAt: null };

  function loadShift() {
    try {
      const raw = localStorage.getItem(SHIFT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.operator) {
          shift.operator = parsed.operator;
          shift.startedAt = parsed.startedAt;
          window.WB_OPERATOR = parsed.operator.name + ' (бейдж ' + parsed.operator.id + ')';
        }
      }
    } catch (e) { /* noop */ }
  }

  function saveShift() {
    try {
      if (shift.operator) localStorage.setItem(SHIFT_KEY, JSON.stringify(shift));
      else localStorage.removeItem(SHIFT_KEY);
    } catch (e) { /* noop */ }
  }

  function shiftLogin(op) {
    shift.operator = { id: op.id, name: op.name, role: op.role };
    shift.startedAt = WB.nowIso();
    window.WB_OPERATOR = op.name + ' (бейдж ' + op.id + ')';
    saveShift();
    WB.addLog('shift', 'Вход в смену: ' + op.name + ' (бейдж ' + op.id + ')', '—', '—');
    renderShiftUI();
  }

  function shiftLogout() {
    if (!shift.operator) return;
    const hours = Math.max(0, Math.round((Date.now() - new Date(shift.startedAt).getTime()) / 3600000));
    WB.addLog('shift', 'Выход из смены: ' + shift.operator.name + ' (бейдж ' + shift.operator.id +
      '), смена ' + hours + ' ч, вход ' + WB.fmtDateTime(shift.startedAt), '—', '—');
    shift.operator = null;
    shift.startedAt = null;
    window.WB_OPERATOR = '—';
    saveShift();
    renderShiftUI();
  }

  function renderShiftGate() {
    $('shiftIcon').innerHTML = ICONS.get('badge', 30);
    $('shiftInputIcon').innerHTML = ICONS.get('scan', 20);
    $('shiftHint').innerHTML =
      'Бейджи пользователей Хаба (' + WB.state.users.length + '):<br>' +
      WB.state.users
        .slice(0, 6)
        .map((u) => '<b>' + esc(u.id) + '</b> — ' + esc(u.name) + ' · ' + esc(WB.roleLabel(u.role)))
        .join('<br>') +
      (WB.state.users.length > 6 ? '<br>… и ещё ' + (WB.state.users.length - 6) : '');
  }

  function renderShiftUI() {
    const gate = $('shiftGate');
    const chip = $('shiftChip');
    if (shift.operator) {
      gate.hidden = true;
      chip.hidden = false;
      const parts = shift.operator.name.split(/\s+/);
      const initials = parts.slice(0, 2).map((w) => w[0]).join('').toUpperCase();
      const shortName = parts[0] + (parts[1] ? ' ' + parts[1][0] + '.' : '');
      chip.innerHTML =
        '<span class="avatar">' + esc(initials) + '</span>' +
        '<span><b>' + esc(shortName) + '</b><small>смена с ' + esc(String(WB.fmtDateTime(shift.startedAt)).split(' ').pop()) + '</small></span>' +
        '<button class="btn btn--ghost btn--sm" id="btnShiftOut" type="button">Завершить смену</button>';
      $('btnShiftOut').addEventListener('click', () => {
        shiftLogout();
        UI.toast('Смена закрыта', 'Вы вышли из системы. Хорошей смены!');
      });
    } else {
      gate.hidden = false;
      chip.hidden = true;
      renderShiftGate();
    }
    updateCells();
  }

  window.WBShift = {
    current: function () {
      return shift.operator;
    },
    startedAt: function () {
      return shift.startedAt;
    },
    login: shiftLogin,
    logout: shiftLogout
  };

  /* ------------------ шкафы: построение сетки ------------------ */
  const cellEls = {};

  function buildLockers() {
    const wrap = $('lockersWrap');
    wrap.innerHTML = WB.LOCKERS.map((locker) => {
      const head =
        '<div class="corner"></div>' +
        WB.COLS.map((c) => '<div class="col-head' + (c % 2 === 1 ? ' is-pair-start' : '') + '">' + c + '</div>').join('');
      let body = '';
      WB.ROWS.forEach((row) => {
        body += '<div class="row-head">' + row + '</div>';
        WB.COLS.forEach((col) => {
          body +=
            '<div class="cell' + (col % 2 === 1 ? ' is-pair-start' : '') + '" data-locker="' + locker +
            '" data-row="' + row + '" data-col="' + col + '" data-key="' + locker + row + col + '">' +
            '<span class="cell-dot"></span><span class="cell-tag">' + row + col + '</span></div>';
        });
      });

      return (
        '<div class="locker panel" id="locker' + locker + '" style="margin-bottom:18px">' +
        '<div class="locker-head">' +
        '<div class="locker-title">' + ICONS.get('layers', 18) + ' ШКАФ ' + locker + '</div>' +
        '<div class="locker-target-pill" id="lockerPill' + locker + '" hidden></div>' +
        '<div class="locker-meta">' +
        '<span class="locker-pill" id="lockerFree' + locker + '">свободно —</span>' +
        '<span class="locker-pill" id="lockerBusy' + locker + '">занято —</span>' +
        '</div></div>' +
        '<div class="grid-wrap"><div class="grid">' + head + body + '</div></div>' +
        '</div>'
      );
    }).join('');

    wrap.querySelectorAll('.cell').forEach((el) => {
      cellEls[el.dataset.key] = el;
      el.addEventListener('mousemove', showCellTip);
      el.addEventListener('mouseleave', hideCellTip);
      el.addEventListener('click', () => onCellClick(el));
    });
  }

  let tipEl = null;

  function showCellTip(ev) {
    const el = ev.currentTarget;
    const dev = WB.deviceAt(+el.dataset.locker, el.dataset.row, +el.dataset.col);
    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.className = 'cell-tip';
      document.body.appendChild(tipEl);
    }
    const loc = 'Шкаф ' + el.dataset.locker + ' · ряд ' + el.dataset.row + ' · позиция ' + el.dataset.col;
    if (dev) {
      const emp = dev.employeeId ? WB.employeeById(dev.employeeId) : null;
      tipEl.innerHTML =
        '<b>' + esc(dev.model) + '</b><br>' + esc(dev.id) + '<br>' + loc +
        '<br>Статус: ' + esc(WB.STATUS[dev.status].label) +
        (emp ? '<br>Закреплён: ' + esc(emp.name) : '<br>Закреплён: —');
    } else {
      tipEl.innerHTML = loc + '<br>Ячейка свободна';
    }
    tipEl.hidden = false;
    tipEl.style.left = Math.min(ev.clientX + 16, window.innerWidth - 250) + 'px';
    tipEl.style.top = Math.max(10, ev.clientY - 10) + 'px';
  }

  function hideCellTip() {
    if (tipEl) tipEl.hidden = true;
  }

  function onCellClick(el) {
    const dev = WB.deviceAt(+el.dataset.locker, el.dataset.row, +el.dataset.col);
    if (!dev) return;
    /* быстрый выбор своего устройства: клик по ячейке закреплённого устройства */
    if (flow.step === 'scan' && flow.employee && dev.employeeId === flow.employee.id && dev.status === 'in_stock') {
      startTake(dev, flow.employee);
      UI.toast('Ячейка выбрана', 'Отсканируйте устройство ' + dev.id);
    }
  }

  /* ------------------ обновление ячеек и шапок ------------------ */
  function updateCells() {
    const mine = flow.employee ? WB.devicesOfEmployee(flow.employee.id).map((d) => d.id) : [];
    WB.LOCKERS.forEach((locker) => {
      const isTargetLocker = !!(flow.device && flow.device.locker === locker);
      $('locker' + locker).classList.toggle('is-target', isTargetLocker);

      const pill = $('lockerPill' + locker);
      pill.hidden = !isTargetLocker;
      if (isTargetLocker) {
        pill.innerHTML = ICONS.get(flow.step === 'return' ? 'back' : 'arrow', 13) +
          '&nbsp; ' + (flow.step === 'return' ? 'ВЕРНИТЕ СЮДА' : flow.step === 'info' ? 'ЗДЕСЬ ХРАНИТСЯ' : 'ВОЗЬМИТЕ ЗДЕСЬ');
      }

      let free = 0;
      let busy = 0;
      WB.ROWS.forEach((row) =>
        WB.COLS.forEach((col) => {
          const el = cellEls[locker + row + col];
          const dev = WB.deviceAt(locker, row, col);
          el.classList.remove('is-occupied', 'is-issued', 'is-repair', 'is-mine', 'is-target', 'is-dim');
          if (dev) {
            busy += 1;
            el.classList.add(dev.status === 'issued' ? 'is-issued' : dev.status === 'repair' ? 'is-repair' : 'is-occupied');
            if (mine.indexOf(dev.id) > -1) el.classList.add('is-mine');
            if (flow.device && dev.id === flow.device.id) el.classList.add('is-target');
          } else {
            free += 1;
          }
          el.classList.toggle('is-dim', !!flow.device && !(dev && dev.id === flow.device.id));
        })
      );
      $('lockerFree' + locker).textContent = 'свободно ' + free;
      $('lockerBusy' + locker).textContent = 'занято ' + busy;
    });

    const stats = WB.stats();
    $('freePill').textContent = 'свободно ' + stats.freeCells + ' из 168';
    $('capacityPill').textContent = 'слотов 168';
    $('statChip').innerHTML =
      ICONS.get('box', 15) + ' в шкафу <b>' + stats.in_stock + '</b> · на руках <b>' + stats.issued + '</b>';
    $('footInfo').textContent =
      WB.settings().campus + ' · ротация каждые ' + WB.settings().rotationDays + ' дн.';
  }

  /* ------------------ сцена ------------------ */
  function render() {
    const stage = $('stagePanel');
    if (flow.step === 'scan') stage.innerHTML = tplScan();
    else if (flow.step === 'no-devices') stage.innerHTML = tplNoDevices();
    else if (flow.step === 'blocked') stage.innerHTML = tplBlocked();
    else if (flow.step === 'take') stage.innerHTML = tplTake();
    else if (flow.step === 'return') stage.innerHTML = tplReturn();
    else if (flow.step === 'info') stage.innerHTML = tplInfo();
    bindStage();
    updateCells();
    focusScanner();
    revealTarget();
  }

  function demoHintHtml() {
    const emp = WB.state.employees[0];
    const issued = WB.state.devices.find((d) => d.status === 'issued');
    return (
      '<div class="demo-hint">Демо для проверки: бейдж сотрудника <b>' + esc(emp ? emp.id : '100001') + '</b>' +
      (issued ? ' · устройство на руках <b>' + esc(issued.id) + '</b>' : '') +
      ' · ID других устройств — в админ-панели</div>'
    );
  }

  function tplScan() {
    return (
      '<div class="stage">' +
      '<div class="scan-visual">' +
      '<div class="pulse-rings"><span></span><span></span><span></span></div>' +
      '<div class="scan-frame">' + ICONS.get('scan', 62) + '<div class="scan-beam"></div></div>' +
      '</div>' +
      '<h1 class="stage-title">Отсканируйте <span class="grad">бейдж или устройство</span></h1>' +
      '<p class="stage-sub">Одно окно на выдачу и сдачу. Скан бейджа сотрудника — покажем, откуда взять оборудование. ' +
      'Скан устройства — покажем, куда его вернуть.</p>' +
      stepsHtml('scan') +
      '<form class="scan-form" id="formScan" autocomplete="off">' +
      '<div class="input-wrap" id="wrapScan">' + ICONS.get('badge', 20) +
      '<input class="scan-input" id="inputScan" placeholder="ID сотрудника или устройства" spellcheck="false">' +
      '</div>' +
      '<button class="btn btn--primary" type="submit">Продолжить ' + ICONS.get('arrow', 17) + '</button>' +
      '</form>' +
      (flow.error ? '<div class="hint-box hint-box--warn">' + esc(flow.error) + '</div>' : '') +
      demoHintHtml() +
      '</div>'
    );
  }

  function tplNoDevices() {
    const devices = flow.employee ? WB.devicesOfEmployee(flow.employee.id) : [];
    const noDevices = devices.length === 0;
    return (
      '<div class="stage">' +
      (noDevices
        ? '<div class="scan-visual"><div class="pulse-rings"><span></span><span></span><span></span></div>' +
          '<div class="scan-frame">' + ICONS.get('info', 62) + '</div></div>' +
          '<h1 class="stage-title">Нет закреплённых устройств</h1>' +
          '<p class="stage-sub">За сотрудником <b>' + esc(flow.employee ? flow.employee.name : '') + '</b> не закреплено оборудования. Обратитесь к администратору.</p>'
        : '<div class="scan-visual"><div class="pulse-rings"><span></span><span></span><span></span></div>' +
          '<div class="scan-frame">' + ICONS.get('warn', 62) + '</div></div>' +
          '<h1 class="stage-title">Устройства недоступны</h1>' +
          '<p class="stage-sub">Все закреплённые устройства сотрудника <b>' + esc(flow.employee ? flow.employee.name : '') +
          '</b> сейчас недоступны (в ремонте или изъяты). Обратитесь к администратору.</p>') +
      '<div class="modal-actions" style="justify-content:center">' +
      '<button class="btn btn--primary" id="btnReset">На главный экран</button>' +
      '</div></div>'
    );
  }

  /* экран ограничения: второй ТСД получить нельзя */
  function tplBlocked() {
    const d = flow.device;
    return (
      '<div class="stage">' +
      stepsHtml('cell') +
      empCardHtml() +
      '<div class="target-box" style="border-color: rgba(255,194,77,0.45); background: radial-gradient(240px 160px at 50% 0%, rgba(255,194,77,0.16), transparent 70%), rgba(30,22,10,0.5)">' +
      '<div class="target-label" style="color: var(--amber)">У вас уже есть устройство на руках</div>' +
      '<div class="target-device" style="font-size:16px">' + ICONS.forKind(d.kind, 20) + '<b>' + esc(d.model) + '</b> · ' + esc(d.id) + '</div>' +
      '<div class="target-meta">' +
      '<span class="chip chip--warn">' + ICONS.get('clock', 14) + ' получено ' + WB.fmtDateTime(d.issuedAt) + '</span>' +
      (d.dueAt ? '<span class="chip">' + ICONS.get('rotate', 14) + ' ротация до ' + WB.fmtDate(d.dueAt) + '</span>' : '') +
      '<span class="chip">' + ICONS.get('back', 14) + ' сдать: ячейка ' + WB.cellText(d.row, d.col) + ' (Шкаф ' + d.locker + ')</span>' +
      '</div>' +
      '<div class="target-note">Второй ТСД не выдаётся, пока первый не сдан. Сначала сдайте это устройство —</div>' +
      '</div>' +
      '<div class="modal-actions" style="justify-content:center">' +
      '<button class="btn btn--primary" id="btnGoReturn">' + ICONS.get('back', 18) + ' Сдать это устройство</button>' +
      '<button class="btn btn--ghost" id="btnReset">На главный экран</button>' +
      '</div></div>'
    );
  }

  function targetBoxHtml(device, label, note) {
    const rot = WB.daysLeft(device.dueAt);
    const emp = device.employeeId ? WB.employeeById(device.employeeId) : null;
    return (
      '<div class="target-box">' +
      '<div class="target-label">' + label + '</div>' +
      '<div class="target-cell">' +
      '<div class="target-locker">ШКАФ ' + device.locker + '</div>' +
      '<div class="target-code"><span class="target-row">' + device.row + '</span><span class="target-col">' + device.col + '</span></div>' +
      '</div>' +
      '<div class="target-device">' + ICONS.forKind(device.kind, 19) + '<b>' + esc(device.model) + '</b> · ' + esc(device.id) + '</div>' +
      '<div class="target-meta">' +
      (device.dueAt
        ? '<span class="chip ' + (rot < 0 ? 'chip--warn' : '') + '">' + ICONS.get('rotate', 14) + ' ротация ' + (rot < 0 ? 'просрочена' : 'через ' + rot + ' дн.') + '</span>'
        : '') +
      (emp ? '<span class="chip">' + ICONS.get('user', 14) + ' закреплён: <b>' + esc(emp.name) + '</b></span>' : '') +
      '</div>' +
      (note ? '<div class="target-note">' + note + '</div>' : '') +
      '</div>'
    );
  }

  function empCardHtml() {
    const e = flow.employee;
    if (!e) return '';
    const initials = e.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
    const devices = WB.devicesOfEmployee(e.id);
    const chips = devices.length
      ? '<div class="chips" style="justify-content:flex-start; margin-top:12px">' +
        devices.map((d) => {
          const rot = WB.daysLeft(d.dueAt);
          const sel = flow.device && d.id === flow.device.id;
          return (
            '<button class="chip chip-btn' + (sel ? ' is-selected' : '') + (d.status !== 'in_stock' ? ' chip--warn' : '') + '" type="button" data-dev="' + esc(d.id) + '">' +
            ICONS.forKind(d.kind, 15) + ' <b>' + esc(d.model) + '</b> · ' + WB.cellText(d.row, d.col) +
            (d.status === 'issued' ? ' · на руках' : d.status === 'repair' ? ' · ремонт' : rot < 0 ? ' · ротация просрочена' : '') +
            '</button>'
          );
        }).join('') +
        '</div>'
      : '';
    return (
      '<div class="emp-wrap">' +
      '<div class="emp-card">' +
      '<div class="emp-avatar">' + esc(initials) + '</div>' +
      '<div class="emp-meta"><div class="emp-name">' + esc(e.name) + '</div>' +
      '<div class="emp-role">' + esc([e.role, e.team ? 'команда ' + e.team : '', 'ID ' + e.id].filter(Boolean).join(' · ')) + '</div></div>' +
      '<button class="btn btn--ghost btn--sm" id="btnReset" type="button">Сброс</button>' +
      '</div>' + chips + '</div>'
    );
  }

  /* полоса-указатель шагов сценария */
  function stepsHtml(stage) {
    const items = [
      { label: 'Скан', icon: 'badge' },
      { label: 'Ячейка', icon: 'grid' },
      { label: 'Готово', icon: 'check' }
    ];
    const active = stage === 'scan' ? 0 : stage === 'cell' ? 1 : 2;
    return (
      '<div class="steps">' +
      items.map((it, i) =>
        '<div class="step' + (i < active ? ' is-done' : '') + (i === active ? ' is-active' : '') + '">' +
        '<span class="step-dot">' + ICONS.get(i < active ? 'check' : it.icon, 13) + '</span>' + it.label +
        '</div>' +
        (i < items.length - 1 ? '<div class="step-line' + (i < active ? ' is-done' : '') + '"></div>' : '')
      ).join('') +
      '</div>'
    );
  }

  /* прокрутка карты к целевой ячейке */
  function revealTarget() {
    if (!flow.device) return;
    const el = cellEls[flow.device.locker + flow.device.row + flow.device.col];
    if (el && el.scrollIntoView) {
      try {
        el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      } catch (e) {
        el.scrollIntoView();
      }
    }
  }

  function tplTake() {
    return (
      '<div class="stage">' +
      stepsHtml('cell') +
      empCardHtml() +
      targetBoxHtml(flow.device, 'Возьмите устройство из ячейки', 'После сканирования устройства ячейка освободится, операция попадёт в журнал и уйдёт в Google Таблицу') +
      '<form class="scan-form" id="formDevice" autocomplete="off">' +
      '<div class="input-wrap" id="wrapDevice">' + ICONS.get('scan', 20) +
      '<input class="scan-input" id="inputDevice" placeholder="Сканируйте ID устройства" spellcheck="false">' +
      '</div>' +
      '<button class="btn btn--primary" type="submit">Подтвердить ' + ICONS.get('check', 17) + '</button>' +
      '</form>' +
      (flow.error ? '<div class="hint-box hint-box--warn">' + esc(flow.error) + '</div>' : '') +
      '</div>'
    );
  }

  function tplReturn() {
    return (
      '<div class="stage">' +
      stepsHtml('cell') +
      targetBoxHtml(flow.device, 'Верните устройство в ячейку', 'Положите устройство в указанную ячейку и подтвердите сканом или кнопкой') +
      '<form class="scan-form" id="formDevice" autocomplete="off">' +
      '<div class="input-wrap" id="wrapDevice">' + ICONS.get('scan', 20) +
      '<input class="scan-input" id="inputDevice" placeholder="Сканируйте устройство ещё раз для подтверждения" spellcheck="false">' +
      '</div>' +
      '<button class="btn btn--primary" type="submit">Подтвердить ' + ICONS.get('check', 17) + '</button>' +
      '</form>' +
      '<div class="modal-actions" style="justify-content:center">' +
      '<button class="btn btn--primary" id="btnReturnConfirm">' + ICONS.get('check', 18) + ' Устройство сдано</button>' +
      '<button class="btn btn--ghost" id="btnReset">Отмена</button>' +
      '</div>' +
      (flow.error ? '<div class="hint-box hint-box--warn">' + esc(flow.error) + '</div>' : '') +
      '</div>'
    );
  }

  function tplInfo() {
    const d = flow.device;
    return (
      '<div class="stage">' +
      '<div class="scan-visual"><div class="pulse-rings"><span></span><span></span><span></span></div>' +
      '<div class="scan-frame">' + ICONS.get(d.status === 'repair' ? 'warn' : 'info', 62) + '</div></div>' +
      '<h1 class="stage-title">' + (d.status === 'repair' ? 'Устройство в ремонте' : 'Устройство уже в шкафу') + '</h1>' +
      targetBoxHtml(d, d.status === 'repair' ? 'Устройство недоступно для выдачи' : 'Устройство хранится в ячейке',
        d.status === 'repair' ? 'Обратитесь к администратору' : 'Оно доступно для выдачи через скан бейджа сотрудника') +
      '<div class="modal-actions" style="justify-content:center">' +
      '<button class="btn btn--primary" id="btnReset">На главный экран</button>' +
      '</div></div>'
    );
  }

  /* ------------------ обработчики ------------------ */
  function bindStage() {
    const formScan = $('formScan');
    if (formScan) formScan.addEventListener('submit', onScan);

    const formDevice = $('formDevice');
    if (formDevice) formDevice.addEventListener('submit', onDeviceScan);

    const btnReset = $('btnReset');
    if (btnReset) btnReset.addEventListener('click', resetFlow);

    const btnReturnConfirm = $('btnReturnConfirm');
    if (btnReturnConfirm) btnReturnConfirm.addEventListener('click', doReturn);

    const btnGoReturn = $('btnGoReturn');
    if (btnGoReturn) {
      btnGoReturn.addEventListener('click', () => {
        flow.step = 'return';
        flow.error = '';
        render();
      });
    }

    /* быстрый выбор устройства из карточки сотрудника */
    $('stagePanel').querySelectorAll('.chip-btn[data-dev]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dev = WB.deviceById(btn.dataset.dev);
        if (!dev || !flow.employee) return;
        if (dev.status !== 'in_stock') {
          UI.toast('Устройство недоступно', dev.status === 'issued' ? 'Оно уже числится на руках — сначала сдача' : 'Устройство в ремонте', true);
          return;
        }
        startTake(dev, flow.employee);
      });
    });
  }

  function focusScanner() {
    const input = $('inputScan') || $('inputDevice');
    if (input) setTimeout(() => input.focus(), 60);
  }

  function shake(el) {
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  }

  function fail(text, wrapId) {
    flow.error = text;
    render();
    shake($(wrapId || 'wrapScan') || $('stagePanel'));
    UI.toast('Внимание', text, true);
  }

  /* главное окно: скан бейджа ИЛИ устройства */
  function onScan(ev) {
    ev.preventDefault();
    const input = $('inputScan');
    const value = input.value.trim();
    if (!value) return;
    flow.error = '';

    const emp = WB.employeeById(value);
    if (emp) {
      startIssue(emp);
      return;
    }

    const dev = WB.deviceById(value);
    if (dev) {
      startDeviceFlow(dev);
      return;
    }

    input.value = '';
    fail('Ничего не найдено: нет ни сотрудника, ни устройства с ID «' + value + '»', 'wrapScan');
  }

  /* выдача: сотрудник → устройства → ячейка */
  function startIssue(emp) {
    flow.employee = emp;
    const devices = WB.devicesOfEmployee(emp.id);

    if (!devices.length) {
      flow.step = 'no-devices';
      render();
      return;
    }

    /* правило: один сотрудник — одно ТСД, второе нельзя без сдачи первого */
    const held = WB.heldDeviceOf(emp.id);
    if (held) {
      flow.device = held;
      flow.step = 'blocked';
      render();
      return;
    }

    const free = devices.filter((d) => d.status === 'in_stock');
    if (!free.length) {
      flow.step = 'no-devices';
      render();
      return;
    }
    if (free.length === 1) {
      startTake(free[0], emp);
      return;
    }

    const groups = {};
    free.forEach((d) => (groups[d.model] = groups[d.model] || []).push(d));
    if (Object.keys(groups).length === 1) {
      openDevicePicker(groups[Object.keys(groups)[0]], free[0].model);
      render();
    } else {
      openModelPicker(groups);
      render();
    }
  }

  /* решение по отсканированному устройству */
  function startDeviceFlow(dev) {
    if (dev.status === 'issued') {
      flow.device = dev;
      flow.employee = dev.employeeId ? WB.employeeById(dev.employeeId) : null;
      flow.step = 'return';
    } else if (dev.status === 'repair') {
      flow.device = dev;
      flow.step = 'info';
    } else {
      /* лежит в шкафу */
      flow.device = dev;
      if (dev.employeeId) {
        const emp = WB.employeeById(dev.employeeId);
        if (emp) {
          /* его можно сразу выдать закреплённому сотруднику */
          startTake(dev, emp);
          return;
        }
      }
      flow.step = 'info';
    }
    render();
  }

  function startTake(dev, emp) {
    flow.employee = emp;
    flow.device = dev;
    flow.step = 'take';
    flow.error = '';
    render();
    UI.toast('Ячейка подготовлена', 'Шкаф ' + dev.locker + ' · ' + WB.cellText(dev.row, dev.col));
  }

  function openModelPicker(groups) {
    const cards = Object.keys(groups)
      .map((model) => {
        const list = groups[model];
        return (
          '<button class="model-card" type="button" data-model="' + esc(model) + '">' +
          '<div class="model-card-icon">' + ICONS.forKind(list[0].kind, 22) + '</div>' +
          '<div class="model-card-name">' + esc(model) + '</div>' +
          '<div class="model-card-meta">' + list.length + ' шт. · ' + esc(WB.KINDS[list[0].kind].label) + '</div>' +
          '<div class="model-cells">' + list.slice(0, 6).map((d) => '<span class="model-cell">' + d.row + '-' + d.col + ' · Ш' + d.locker + '</span>').join('') + '</div>' +
          '</button>'
        );
      })
      .join('');

    UI.openModal('Выберите модель устройства', 'За сотрудником ' + flow.employee.name + ' закреплено несколько моделей', '<div class="model-grid">' + cards + '</div>');

    $('modalBody').querySelectorAll('.model-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        UI.closeModal();
        const list = groups[btn.dataset.model];
        if (list.length === 1) startTake(list[0], flow.employee);
        else openDevicePicker(list, btn.dataset.model);
      });
    });
  }

  function openDevicePicker(list, model) {
    const rows = list
      .map((d) => {
        const rot = WB.daysLeft(d.dueAt);
        return (
          '<button class="model-card" type="button" data-id="' + esc(d.id) + '">' +
          '<div class="model-card-icon">' + ICONS.forKind(d.kind, 22) + '</div>' +
          '<div class="model-card-name">' + esc(d.id) + '</div>' +
          '<div class="model-card-meta">Шкаф ' + d.locker + ' · ячейка ' + WB.cellText(d.row, d.col) +
          ' · ' + esc(WB.STATUS[d.status].label) + (d.dueAt ? ' · ротация ' + (rot < 0 ? 'просрочена' : 'через ' + rot + ' дн.') : '') + '</div>' +
          '</button>'
        );
      })
      .join('');

    UI.openModal('Выберите устройство', model + ' — закреплено несколько штук', '<div class="model-grid">' + rows + '</div>');

    $('modalBody').querySelectorAll('.model-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        UI.closeModal();
        startTake(WB.deviceById(btn.dataset.id), flow.employee);
      });
    });
  }

  /* скан устройства в шаге take / return */
  function onDeviceScan(ev) {
    ev.preventDefault();
    const input = $('inputDevice');
    const value = input.value.trim();
    if (!value) return;
    flow.error = '';

    const dev = WB.deviceById(value);
    if (!dev) {
      input.value = '';
      fail('Устройство с ID «' + value + '» не найдено.', 'wrapDevice');
      return;
    }

    if (flow.step === 'return') {
      if (dev.id !== flow.device.id) {
        input.value = '';
        fail('Для возврата отсканируйте устройство ' + flow.device.id + ', а не ' + dev.id + '.', 'wrapDevice');
        return;
      }
      doReturn();
      return;
    }

    /* шаг take */
    if (dev.id !== flow.device.id) {
      const expected = flow.device.id;
      input.value = '';
      fail('Не то устройство: ожидалось ' + expected + ' (' + WB.cellText(flow.device.row, flow.device.col) + '), отсканировано ' + dev.id + '.', 'wrapDevice');
      return;
    }
    if (dev.status === 'repair') {
      input.value = '';
      fail('Устройство ' + dev.id + ' находится в ремонте и не может быть выдано.', 'wrapDevice');
      return;
    }
    if (dev.status === 'issued') {
      input.value = '';
      fail('Устройство ' + dev.id + ' уже числится на руках. Сначала выполните сдачу.', 'wrapDevice');
      return;
    }

    const res = WB.issueDevice(dev.id, flow.employee.id);
    if (!res.ok) {
      fail(res.errors.join('. '), 'wrapDevice');
      return;
    }
    showSuccess({
      title: 'Устройство выдано',
      sub: dev.model + ' · ' + dev.id + '<br>Ячейка ' + WB.cellText(dev.row, dev.col) + ' (Шкаф ' + dev.locker + ') освобождена<br>' +
        'Сотрудник: ' + esc(flow.employee.name) + '<br>Ротация: ' + WB.fmtDate(dev.dueAt)
    });
  }

  function doReturn() {
    const dev = flow.device;
    const res = WB.returnDevice(dev.id);
    if (!res.ok) {
      UI.toast('Ошибка сдачи', res.errors.join('. '), true);
      return;
    }
    showSuccess({
      title: 'Устройство сдано',
      sub: dev.model + ' · ' + dev.id + '<br>Ячейка ' + WB.cellText(dev.row, dev.col) + ' (Шкаф ' + dev.locker + ')' +
        (dev.employeeId ? '<br>Закреплён за: ' + esc((WB.employeeById(dev.employeeId) || {}).name || dev.employeeId) : ''),
      btnText: 'На главный экран'
    });
  }

  /* ------------------ окно результата ------------------ */
  function showSuccess(opts) {
    const overlay = $('successOverlay');
    overlay.classList.toggle('is-error', !!opts.error);

    $('successIcon').innerHTML = ICONS.get(opts.error ? 'cross' : 'checkBig', 52);
    $('successTitle').innerHTML = esc(opts.title);
    $('successSub').innerHTML = opts.sub || '';
    $('successBtn').innerHTML = esc(opts.btnText || 'Новый скан') + ' ' + ICONS.get('arrow', 16);

    const burst = $('successBurst');
    burst.innerHTML = Array.from({ length: 22 })
      .map((_, i) => {
        const angle = (i / 22) * Math.PI * 2;
        const dist = 120 + Math.random() * 130;
        return '<i style="--bx:' + Math.round(Math.cos(angle) * dist) + 'px; --by:' + Math.round(Math.sin(angle) * dist) + 'px; background:' +
          (i % 2 ? 'var(--green)' : 'var(--cyan)') + '"></i>';
      })
      .join('');

    overlay.hidden = false;

    clearInterval(countdownTimer);
    clearTimeout(resetTimer);

    let left = WB.settings().autoResetSec || 10;
    $('successCountdown').textContent = 'Автоматический сброс через ' + left + ' с';
    countdownTimer = setInterval(() => {
      left -= 1;
      $('successCountdown').textContent = left > 0 ? 'Автоматический сброс через ' + left + ' с' : '';
      if (left <= 0) clearInterval(countdownTimer);
    }, 1000);

    resetTimer = setTimeout(resetFlow, left * 1000 + 200);
    $('successBtn').onclick = () => {
      clearTimeout(resetTimer);
      clearInterval(countdownTimer);
      resetFlow();
    };
  }

  function resetFlow() {
    clearTimeout(resetTimer);
    clearInterval(countdownTimer);
    $('successOverlay').hidden = true;
    flow.employee = null;
    flow.device = null;
    flow.error = '';
    flow.step = 'scan';
    render();
  }

  /* ------------------ глобальные обработчики ------------------ */
  function isTyping() {
    const el = document.activeElement;
    return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
  }

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (UI.modalOpen()) {
        UI.closeModal();
        return;
      }
      if (!$('successOverlay').hidden) resetFlow();
      return;
    }
    /* сканер = клавиатура: держим фокус в нужном поле ввода */
    if (!isTyping() && !UI.modalOpen() && $('successOverlay').hidden && $('adminSection').hidden && ev.key.length === 1) {
      if (!$('shiftGate').hidden && $('shiftInput')) {
        $('shiftInput').focus();
        return;
      }
      const input = $('inputScan') || $('inputDevice');
      if (input) input.focus();
    }
  });

  $('modalClose').addEventListener('click', () => UI.closeModal());
  $('modal').addEventListener('click', (ev) => {
    if (ev.target === $('modal')) UI.closeModal();
  });

  /* часы */
  function tick() {
    $('clock').textContent = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  /* ------------------ инициализация ------------------ */
  function init() {
    $('brandMark').innerHTML = ICONS.get('logo', 25);
    $('brandSub').textContent = WB.settings().campus;
    loadShift();
    buildLockers();
    render();
    renderShiftUI();
    tick();
    setInterval(tick, 1000);

    /* вход оператора по бейджу */
    $('shiftForm').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const input = $('shiftInput');
      const val = input.value.trim();
      if (!val) return;
      const op = WB.userById(val);
      if (!op) {
        input.value = '';
        const wrap = $('shiftWrap');
        wrap.classList.remove('shake');
        void wrap.offsetWidth;
        wrap.classList.add('shake');
        UI.toast('Бейдж не найден', 'ID ' + val + ' нет в реестре пользователей Хаба', true);
        return;
      }
      input.value = '';
      shiftLogin(op);
      UI.toast('Смена открыта', 'Добро пожаловать, ' + op.name);
      resetFlow();
    });
    $('shiftAdminBtn').addEventListener('click', () => $('btnAdmin').click());
    setTimeout(() => {
      if (!$('shiftGate').hidden) $('shiftInput').focus();
    }, 120);

    WB.subscribe(() => {
      updateCells();
      if (flow.device) {
        const fresh = WB.deviceById(flow.device.id);
        if (fresh) flow.device = fresh;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
