/* ============================================================
   WB LOCKERS — главный экран (киоск): сканирование сотрудника,
   выбор модели, подсветка ячейки, сканирование устройства,
   возврат оборудования.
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
  const flow = {
    mode: 'issue', /* 'issue' | 'return' */
    step: 'scan-employee',
    employee: null,
    device: null,
    errorText: ''
  };

  let resetTimer = null;
  let countdownTimer = null;

  /* ------------------ шкафы: построение сетки ------------------ */
  const cellEls = {};

  function buildLockers() {
    const wrap = $('lockersWrap');
    wrap.innerHTML = WB.LOCKERS.map((locker) => {
      let head =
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

  /* подсказка по ячейке */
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
    const x = Math.min(ev.clientX + 16, window.innerWidth - 250);
    tipEl.style.left = x + 'px';
    tipEl.style.top = Math.max(10, ev.clientY - 10) + 'px';
  }

  function hideCellTip() {
    if (tipEl) tipEl.hidden = true;
  }

  function onCellClick(el) {
    const dev = WB.deviceAt(+el.dataset.locker, el.dataset.row, +el.dataset.col);
    if (!dev) return;
    if (flow.mode === 'issue' && flow.employee && dev.employeeId === flow.employee.id && flow.step !== 'done') {
      if (dev.status === 'issued') {
        UI.toast('Устройство уже на руках', dev.id + ' выдан ранее', true);
        return;
      }
      flow.device = dev;
      render();
      UI.toast('Ячейка выбрана', 'Теперь отсканируйте устройство ' + dev.id);
    } else if (flow.mode === 'return' && flow.step === 'scan-device' && dev.status === 'issued') {
      flow.device = dev;
      flow.step = 'confirm';
      render();
    }
  }

  /* ------------------ обновление состояния ячеек ------------------ */
  function updateCells() {
    const mine = flow.employee ? WB.devicesOfEmployee(flow.employee.id).map((d) => d.id) : [];
    WB.LOCKERS.forEach((locker) => {
      $('locker' + locker).classList.toggle('is-target', !!(flow.device && flow.device.locker === locker));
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
          if (flow.device && !(dev && dev.id === flow.device.id)) el.classList.add('is-dim');
          else if (!flow.device) el.classList.remove('is-dim');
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

  /* ------------------ сцена: шаги ------------------ */
  function render() {
    const stage = $('stagePanel');
    if (flow.mode === 'issue') {
      if (flow.step === 'scan-employee') stage.innerHTML = tplScanEmployee();
      else if (flow.step === 'no-devices') stage.innerHTML = tplNoDevices();
      else if (flow.step === 'scan-device') stage.innerHTML = tplTarget();
    } else {
      if (flow.step === 'scan-device') stage.innerHTML = tplReturnScan();
      else if (flow.step === 'confirm') stage.innerHTML = tplReturnConfirm();
    }
    bindStage();
    updateCells();
    focusScanner();
  }

  function demoHintHtml() {
    return (
      '<div class="demo-hint">Демо-ID сотрудников: ' +
      WB.state.employees.slice(0, 4).map((e) => '<b>' + esc(e.id) + '</b>').join(', ') +
      ' · ID устройства смотрите в админ-панели</div>'
    );
  }

  function tplScanEmployee() {
    return (
      '<div class="stage">' +
      '<div class="scan-visual">' +
      '<div class="pulse-rings"><span></span><span></span><span></span></div>' +
      '<div class="scan-frame">' + ICONS.get('badge', 62) + '<div class="scan-beam"></div></div>' +
      '</div>' +
      '<h1 class="stage-title">Отсканируйте <span class="grad">ID сотрудника</span></h1>' +
      '<p class="stage-sub">Поднесите бейдж к сканеру или введите ID вручную — система подсветит ячейку с устройством</p>' +
      '<form class="scan-form" id="formEmployee" autocomplete="off">' +
      '<div class="input-wrap" id="wrapEmployee">' + ICONS.get('scan', 20) +
      '<input class="scan-input" id="inputEmployee" placeholder="ID сотрудника" inputmode="numeric" spellcheck="false">' +
      '</div>' +
      '<button class="btn btn--primary" type="submit">Найти ' + ICONS.get('arrow', 17) + '</button>' +
      '</form>' +
      (flow.errorText ? '<div class="hint-box hint-box--warn">' + esc(flow.errorText) + '</div>' : '') +
      demoHintHtml() +
      '</div>'
    );
  }

  function tplNoDevices() {
    return (
      '<div class="stage">' +
      '<div class="scan-visual"><div class="pulse-rings"><span></span><span></span><span></span></div>' +
      '<div class="scan-frame">' + ICONS.get('info', 62) + '</div></div>' +
      '<h1 class="stage-title">Нет закреплённых устройств</h1>' +
      '<p class="stage-sub">За сотрудником <b>' + esc(flow.employee ? flow.employee.name : '') + '</b> не закреплено оборудования. Обратитесь к администратору.</p>' +
      '<div class="modal-actions" style="justify-content:center">' +
      '<button class="btn btn--primary" id="btnReset">Новый сотрудник</button>' +
      '</div>' +
      '</div>'
    );
  }

  function targetBoxHtml(device, extraNote) {
    const rot = WB.daysLeft(device.dueAt);
    return (
      '<div class="target-box">' +
      '<div class="target-label">' + (flow.mode === 'issue' ? 'Возьмите устройство из ячейки' : 'Верните устройство в ячейку') + '</div>' +
      '<div class="target-cell">' +
      '<div class="target-locker">ШКАФ ' + device.locker + '</div>' +
      '<div class="target-code"><span class="target-row">' + device.row + '</span><span class="target-col">' + device.col + '</span></div>' +
      '</div>' +
      '<div class="target-device">' + ICONS.forKind(device.kind, 19) + '<b>' + esc(device.model) + '</b> · ' + esc(device.id) + '</div>' +
      '<div class="target-meta">' +
      (device.dueAt
        ? '<span class="chip ' + (rot < 0 ? 'chip--warn' : '') + '">' + ICONS.get('rotate', 14) + ' ротация ' + (rot < 0 ? 'просрочена' : 'через ' + rot + ' дн.') + '</span>'
        : '') +
      (device.employeeId ? '<span class="chip">' + ICONS.get('user', 14) + ' закреплён: <b>' + esc((WB.employeeById(device.employeeId) || {}).name || device.employeeId) + '</b></span>' : '') +
      '</div>' +
      (extraNote ? '<div class="target-note">' + extraNote + '</div>' : '') +
      '</div>'
    );
  }

  function empCardHtml() {
    const e = flow.employee;
    const initials = e.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
    return (
      '<div class="emp-card">' +
      '<div class="emp-avatar">' + esc(initials) + '</div>' +
      '<div class="emp-meta"><div class="emp-name">' + esc(e.name) + '</div>' +
      '<div class="emp-role">' + esc([e.role, e.team ? 'команда ' + e.team : '', 'ID ' + e.id].filter(Boolean).join(' · ')) + '</div></div>' +
      '<button class="btn btn--ghost btn--sm" id="btnReset" type="button">Сброс</button>' +
      '</div>'
    );
  }

  function tplTarget() {
    return (
      '<div class="stage">' +
      empCardHtml() +
      targetBoxHtml(flow.device, 'После сканирования устройства ячейка освободится и операция попадёт в журнал') +
      '<form class="scan-form" id="formDevice" autocomplete="off">' +
      '<div class="input-wrap" id="wrapDevice">' + ICONS.get('scan', 20) +
      '<input class="scan-input" id="inputDevice" placeholder="Сканируйте ID устройства" spellcheck="false">' +
      '</div>' +
      '<button class="btn btn--primary" type="submit">Подтвердить ' + ICONS.get('check', 17) + '</button>' +
      '</form>' +
      (flow.errorText ? '<div class="hint-box hint-box--warn">' + esc(flow.errorText) + '</div>' : '') +
      '</div>'
    );
  }

  function tplReturnScan() {
    return (
      '<div class="stage">' +
      '<div class="scan-visual"><div class="pulse-rings"><span></span><span></span><span></span></div>' +
      '<div class="scan-frame">' + ICONS.get('back', 62) + '<div class="scan-beam"></div></div></div>' +
      '<h1 class="stage-title">Скан возврата: <span class="grad">ID устройства</span></h1>' +
      '<p class="stage-sub">Отсканируйте возвращаемое устройство — мы подскажем, в какую ячейку его положить</p>' +
      '<form class="scan-form" id="formDevice" autocomplete="off">' +
      '<div class="input-wrap" id="wrapDevice">' + ICONS.get('scan', 20) +
      '<input class="scan-input" id="inputDevice" placeholder="ID устройства" spellcheck="false">' +
      '</div>' +
      '<button class="btn btn--primary" type="submit">Найти ' + ICONS.get('arrow', 17) + '</button>' +
      '</form>' +
      (flow.errorText ? '<div class="hint-box hint-box--warn">' + esc(flow.errorText) + '</div>' : '') +
      demoHintHtml() +
      '</div>'
    );
  }

  function tplReturnConfirm() {
    return (
      '<div class="stage">' +
      targetBoxHtml(flow.device, 'Верните устройство в указанную ячейку и подтвердите') +
      '<div class="modal-actions" style="justify-content:center">' +
      '<button class="btn btn--primary" id="btnReturnConfirm">' + ICONS.get('check', 18) + ' Устройство возвращено</button>' +
      '<button class="btn btn--ghost" id="btnReset">Отмена</button>' +
      '</div>' +
      '</div>'
    );
  }

  /* ------------------ обработчики сцены ------------------ */
  function bindStage() {
    const formEmployee = $('formEmployee');
    if (formEmployee) formEmployee.addEventListener('submit', onEmployeeScan);

    const formDevice = $('formDevice');
    if (formDevice) formDevice.addEventListener('submit', onDeviceScan);

    const btnReset = $('btnReset');
    if (btnReset) btnReset.addEventListener('click', resetFlow);

    const btnReturnConfirm = $('btnReturnConfirm');
    if (btnReturnConfirm) btnReturnConfirm.addEventListener('click', doReturn);
  }

  function focusScanner() {
    const input = $('inputEmployee') || $('inputDevice');
    if (input) setTimeout(() => input.focus(), 60);
  }

  function shake(el) {
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  }

  function fail(text, wrapId) {
    flow.errorText = text;
    render();
    shake($(wrapId || 'wrapEmployee') || $('stagePanel'));
  }

  function onEmployeeScan(ev) {
    ev.preventDefault();
    const input = $('inputEmployee');
    const value = input.value.trim();
    if (!value) return;
    flow.errorText = '';

    const emp = WB.employeeById(value);
    if (!emp) {
      input.value = '';
      fail('Сотрудник с ID ' + value + ' не найден. Проверьте бейдж или обратитесь к администратору.');
      UI.toast('Сотрудник не найден', 'ID ' + value + ' отсутствует в базе', true);
      return;
    }

    flow.employee = emp;
    const devices = WB.devicesOfEmployee(emp.id);
    if (!devices.length) {
      flow.step = 'no-devices';
      render();
      return;
    }

    if (devices.length === 1) {
      flow.device = devices[0];
      flow.step = 'scan-device';
      render();
      return;
    }

    /* несколько устройств — группируем по моделям */
    const groups = {};
    devices.forEach((d) => {
      const key = d.model;
      (groups[key] = groups[key] || []).push(d);
    });

    if (Object.keys(groups).length === 1) {
      openDevicePicker(groups[Object.keys(groups)[0]], devices[0].model);
    } else {
      openModelPicker(groups);
    }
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
        if (list.length === 1) chooseDevice(list[0]);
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

    UI.openModal('Выберите устройство', model + ' — свободно несколько штук', '<div class="model-grid">' + rows + '</div>');

    $('modalBody').querySelectorAll('.model-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        UI.closeModal();
        chooseDevice(WB.deviceById(btn.dataset.id));
      });
    });
  }

  function chooseDevice(dev) {
    flow.device = dev;
    flow.step = 'scan-device';
    flow.errorText = '';
    render();
    UI.toast('Ячейка подготовлена', 'Шкаф ' + dev.locker + ' · ' + WB.cellText(dev.row, dev.col));
  }

  function onDeviceScan(ev) {
    ev.preventDefault();
    const input = $('inputDevice');
    const value = input.value.trim();
    if (!value) return;
    flow.errorText = '';

    const dev = WB.deviceById(value);

    if (flow.mode === 'return') {
      if (!dev) {
        input.value = '';
        fail('Устройство с ID ' + value + ' не найдено.', 'wrapDevice');
        UI.toast('Устройство не найдено', 'ID ' + value, true);
        return;
      }
      flow.device = dev;
      flow.step = 'confirm';
      render();
      return;
    }

    /* режим выдачи */
    if (!dev) {
      input.value = '';
      fail('Устройство с ID ' + value + ' не найдено. Отсканируйте устройство из подсвеченной ячейки.', 'wrapDevice');
      UI.toast('Устройство не найдено', 'ID ' + value, true);
      return;
    }
    if (!flow.device || dev.id !== flow.device.id) {
      const expected = flow.device ? flow.device.id : '—';
      input.value = '';
      fail('Не то устройство: ожидалось ' + expected + ' (' + (flow.device ? WB.cellText(flow.device.row, flow.device.col) : '—') + '), отсканировано ' + dev.id + '.', 'wrapDevice');
      UI.toast('Неверное устройство', 'Ожидалось ' + expected + ', отсканировано ' + dev.id, true);
      return;
    }
    if (dev.status === 'repair') {
      input.value = '';
      fail('Устройство ' + dev.id + ' находится в ремонте и не может быть выдано.', 'wrapDevice');
      return;
    }
    if (dev.status === 'issued') {
      input.value = '';
      fail('Устройство ' + dev.id + ' уже числится на руках. Сначала выполните возврат.', 'wrapDevice');
      return;
    }

    const res = WB.issueDevice(dev.id, flow.employee.id);
    if (!res.ok) {
      fail(res.errors.join('. '), 'wrapDevice');
      return;
    }
    showSuccess({
      title: 'Устройство выдано',
      sub: dev.model + ' · ' + dev.id + '<br>Ячейка ' + WB.cellText(dev.row, dev.col) + ' (Шкаф ' + dev.locker + ') освобождена<br>Ротация: ' + WB.fmtDate(dev.dueAt)
    });
  }

  function doReturn() {
    const dev = flow.device;
    const res = WB.returnDevice(dev.id);
    if (!res.ok) {
      UI.toast('Ошибка возврата', res.errors.join('. '), true);
      return;
    }
    showSuccess({
      title: 'Устройство возвращено',
      sub: dev.model + ' · ' + dev.id + '<br>Ячейка ' + WB.cellText(dev.row, dev.col) + ' (Шкаф ' + dev.locker + ')' +
        (dev.employeeId ? '<br>Закреплён за: ' + esc((WB.employeeById(dev.employeeId) || {}).name || dev.employeeId) : '')
    });
  }

  /* ------------------ окно результата ------------------ */
  function showSuccess(opts) {
    const overlay = $('successOverlay');
    overlay.classList.toggle('is-error', !!opts.error);

    $('successIcon').innerHTML = ICONS.get(opts.error ? 'cross' : 'checkBig', 52);
    $('successTitle').innerHTML = esc(opts.title);
    $('successSub').innerHTML = opts.sub || '';

    /* салют */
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

  /* ------------------ сброс сценария ------------------ */
  function resetFlow() {
    clearTimeout(resetTimer);
    clearInterval(countdownTimer);
    $('successOverlay').hidden = true;
    flow.employee = null;
    flow.device = null;
    flow.errorText = '';
    flow.step = flow.mode === 'issue' ? 'scan-employee' : 'scan-device';
    render();
  }

  /* ------------------ режим: выдача / возврат ------------------ */
  function setMode(mode) {
    flow.mode = mode;
    $('modeSeg').dataset.mode = mode;
    $('segIssue').classList.toggle('is-active', mode === 'issue');
    $('segReturn').classList.toggle('is-active', mode === 'return');
    resetFlow();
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
    /* сканер работает как клавиатура — всегда держим фокус в поле ввода */
    if (!isTyping() && !UI.modalOpen() && $('successOverlay').hidden && $('adminSection').hidden && ev.key.length === 1) {
      const input = $('inputEmployee') || $('inputDevice');
      if (input) input.focus();
    }
  });

  $('modalClose').addEventListener('click', () => UI.closeModal());
  $('modal').addEventListener('click', (ev) => {
    if (ev.target === $('modal')) UI.closeModal();
  });

  $('segIssue').addEventListener('click', () => setMode('issue'));
  $('segReturn').addEventListener('click', () => setMode('return'));

  /* часы */
  function tick() {
    const d = new Date();
    $('clock').textContent = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  /* ------------------ инициализация ------------------ */
  function init() {
    $('brandMark').innerHTML = ICONS.get('logo', 25);
    $('brandSub').textContent = WB.settings().campus;
    buildLockers();
    render();
    tick();
    setInterval(tick, 1000);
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
