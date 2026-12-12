/* ============================================================
   WB LockERS — главное окно (киоск).
   Один экран без прокруток:
     • сверху — блок управления: шаги 1→2→3 и ЕДИНСТВЕННОЕ поле
       ввода (скан бейджа, скан ТСД, подтверждение сдачи);
     • снизу — два шкафа рядом (каждый — свой блок).
   Сканер работает как клавиатура: просто сканируйте.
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
  /* шаги: scan | blocked | no-devices | take | return | info */
  const flow = {
    step: 'scan',
    employee: null,
    device: null,
    error: ''
  };

  let resetTimer = null;
  let countdownTimer = null;

  /* ------------------ звуковые сигналы (удобно не смотря на экран) ------------------ */
  const SOUND_KEY = 'wb_lockers_sound';
  let soundOn = true;
  try {
    soundOn = localStorage.getItem(SOUND_KEY) !== 'off';
  } catch (e) { /* noop */ }

  function setSound(on) {
    soundOn = on;
    try {
      localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
    } catch (e) { /* noop */ }
    renderSoundBtn();
  }

  function renderSoundBtn() {
    const b = $('btnSound');
    if (!b) return;
    b.innerHTML = ICONS.get('zap', 15) + ' Звук: ' + (soundOn ? 'вкл' : 'выкл');
    b.classList.toggle('btn--primary', soundOn);
    b.classList.toggle('btn--ghost', !soundOn);
  }

  function beep(kind) {
    if (!soundOn) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = beep._ctx || (beep._ctx = new Ctx());
      const t0 = ctx.currentTime;
      const seq = kind === 'error' ? [220, 165] : [660, 990];
      seq.forEach((f, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'triangle';
        o.frequency.value = f;
        g.gain.value = 0.0001;
        o.connect(g);
        g.connect(ctx.destination);
        const t = t0 + i * 0.11;
        g.gain.exponentialRampToValueAtTime(0.06, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
        o.start(t);
        o.stop(t + 0.14);
      });
    } catch (e) { /* звук необязателен */ }
  }

  /* ------------------ «на руках»: быстрый список ------------------ */
  function showHeldModal() {
    const open = WB.state.sessions
      .filter((s) => !s.in)
      .slice()
      .sort((a, b) => new Date(b.out) - new Date(a.out));
    const body = open.length
      ? '<div class="table-wrap"><table class="table" style="min-width:560px"><thead><tr>' +
        '<th>Устройство</th><th>Модель</th><th>У кого</th><th>Получено</th><th>Выдал</th><th>Статус</th></tr></thead><tbody>' +
        open.map((s) => {
          const dev = WB.deviceById(s.deviceId);
          const emp = WB.employeeById(s.employeeId);
          const rot = dev ? WB.daysLeft(dev.dueAt) : null;
          const over = rot !== null && rot < 0;
          return (
            '<tr><td class="mono">' + esc(s.deviceId) + '</td>' +
            '<td>' + (dev ? ICONS.forKind(dev.kind, 15) + ' ' + esc(dev.model) : '—') + '</td>' +
            '<td>' + (emp ? esc(emp.name) : esc(s.employeeId)) + '</td>' +
            '<td class="mono">' + WB.fmtDateTime(s.out) + '</td>' +
            '<td>' + esc(s.outBy || '—') + '</td>' +
            '<td>' + (over
              ? '<span class="badge badge--warn">ротация просрочена на ' + Math.abs(rot) + ' дн.</span>'
              : '<span class="badge badge--ok">в норме</span>') + '</td></tr>'
          );
        }).join('') +
        '</tbody></table></div>'
      : '<div class="empty">Сейчас все устройства в шкафах — на руках пусто</div>';
    UI.openModal('Сейчас на руках', 'Операций без возврата: ' + open.length, body);
  }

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
    notifyShift();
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
    notifyShift();
  }

  /* окно работает под одним бейджем: сообщаем админ-панели об изменениях смены */
  function notifyShift() {
    try {
      window.dispatchEvent(new CustomEvent('wb:shift', { detail: { operator: shift.operator } }));
    } catch (e) { /* noop */ }
  }

  /* счётчик операций текущей смены: сколько выдал и принял */
  function shiftOpsCount() {
    const res = { out: 0, in: 0 };
    if (!shift.operator) return res;
    const since = new Date(shift.startedAt).getTime();
    WB.state.sessions.forEach((s) => {
      if (s.outBy && s.outBy.indexOf(shift.operator.id) > -1 && new Date(s.out).getTime() >= since) res.out += 1;
      if (s.in && s.inBy && s.inBy.indexOf(shift.operator.id) > -1 && new Date(s.in).getTime() >= since) res.in += 1;
    });
    return res;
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
      const ops = shiftOpsCount();
      chip.innerHTML =
        '<span class="avatar">' + esc(initials) + '</span>' +
        '<span><b>' + esc(shortName) + '</b><small>смена с ' + esc(String(WB.fmtDateTime(shift.startedAt)).split(' ').pop()) +
        ' · выдал ' + ops.out + ' · принял ' + ops.in + '</small></span>' +
        '<button class="btn btn--ghost btn--sm" id="btnShiftOut" type="button">Смена</button>';
      $('btnShiftOut').addEventListener('click', () => {
        if (!confirm('Завершить смену и выйти?')) return;
        shiftLogout();
        UI.toast('Смена закрыта', 'Вы вышли из системы');
      });
    } else {
      gate.hidden = false;
      chip.hidden = true;
    }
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

  /* ------------------ шкафы: два блока рядом ------------------ */
  const cellEls = {};

  function buildLockers() {
    const wrap = $('lockersWrap');
    wrap.innerHTML = WB.LOCKERS.map((locker) => {
      const head =
        '<div class="corner"></div>' +
        WB.COLS.map((c) => '<div class="col-head">' + c + '</div>').join('');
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
        '<div class="locker panel" id="locker' + locker + '">' +
        '<div class="locker-head">' +
        '<div class="locker-title">' + ICONS.get('layers', 17) + ' ШКАФ ' + locker + '</div>' +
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

  function updateCells() {
    const mine = flow.employee ? WB.devicesOfEmployee(flow.employee.id).map((d) => d.id) : [];
    WB.LOCKERS.forEach((locker) => {
      const isTargetLocker = !!(flow.device && flow.device.locker === locker);
      $('locker' + locker).classList.toggle('is-target', isTargetLocker);

      const pill = $('lockerPill' + locker);
      pill.hidden = !isTargetLocker;
      if (isTargetLocker) {
        const backMode = flow.step === 'return' || flow.step === 'blocked';
        pill.innerHTML = ICONS.get(backMode ? 'back' : flow.step === 'info' ? 'info' : 'arrow', 12) +
          '&nbsp; ' + (backMode ? 'ВЕРНИТЕ СЮДА' : flow.step === 'info' ? 'ЗДЕСЬ ХРАНИТСЯ' : 'ВОЗЬМИТЕ ЗДЕСЬ');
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
    $('statChip').innerHTML =
      ICONS.get('box', 15) + ' в шкафу <b>' + stats.in_stock + '</b> · на руках <b>' + stats.issued + '</b>' +
      ' · свободно <b>' + stats.freeCells + '</b>';

    /* кнопка «На руках»: количество и просроченные */
    const heldBtn = $('btnHeld');
    if (heldBtn) {
      const open = WB.state.sessions.filter((x) => !x.in);
      const over = open.filter((x) => {
        const d = WB.deviceById(x.deviceId);
        return d && d.dueAt && WB.daysLeft(d.dueAt) < 0;
      }).length;
      heldBtn.hidden = false;
      heldBtn.innerHTML = ICONS.get('user', 15) + ' На руках: <b>' + open.length + '</b>' +
        (over ? ' · просрочено <b>' + over + '</b>' : '');
      heldBtn.classList.toggle('btn--danger', over > 0);
      heldBtn.classList.toggle('btn--ghost', over === 0);
    }
  }

  /* ------------------ блок управления: шаги ------------------ */
  function stepsRailHtml(active) {
    const items = [
      { label: 'Скан', icon: 'badge' },
      { label: 'Ячейка', icon: 'grid' },
      { label: 'Готово', icon: 'check' }
    ];
    return (
      '<div class="steps">' +
      items.map((it, i) =>
        '<div class="step' + (i < active ? ' is-done' : '') + (i === active ? ' is-active' : '') + '">' +
        '<span class="step-dot">' + ICONS.get(i < active ? 'check' : it.icon, 12) + '</span>' + it.label +
        '</div>' + (i < items.length - 1 ? '<div class="step-line' + (i < active ? ' is-done' : '') + '"></div>' : '')
      ).join('') +
      '</div>'
    );
  }

  function targetStripHtml(d) {
    const rot = WB.daysLeft(d.dueAt);
    const emp = d.employeeId ? WB.employeeById(d.employeeId) : null;
    return (
      '<div class="target-strip' + (flow.step === 'return' ? ' is-return' : '') + '">' +
      '<div class="target-mini">' +
      '<span class="target-minilock">ШКАФ ' + d.locker + '</span>' +
      '<span class="target-minicode"><b>' + d.row + '</b><b class="accent">' + d.col + '</b></span>' +
      '</div>' +
      '<div class="target-desc">' +
      '<div class="target-dmodel">' + ICONS.forKind(d.kind, 17) + ' <b>' + esc(d.model) + '</b> · ' + esc(d.id) + '</div>' +
      '<div class="target-dmeta">' +
      (flow.step === 'return' ? 'Положите в ячейку и отсканируйте ТСД ещё раз' :
        flow.step === 'info' ? 'Устройство хранится в этой ячейке' :
        flow.step === 'blocked' ? 'Получено ' + WB.fmtDateTime(d.issuedAt) + ' · сначала сдайте его' :
        'Возьмите из ячейки ' + WB.cellText(d.row, d.col) + ' и отсканируйте ТСД') +
      (d.dueAt && flow.step !== 'blocked' ? ' · ротация ' + (rot < 0 ? 'просрочена' : WB.fmtDate(d.dueAt)) : '') +
      (emp && flow.step !== 'blocked' ? ' · закреплён: ' + esc(emp.name) : '') +
      '</div></div>' +
      (flow.step === 'blocked'
        ? '<button class="btn btn--primary btn--sm" id="btnGoReturn">' + ICONS.get('back', 15) + ' Сдать устройство</button>'
        : flow.step === 'return'
        ? '<button class="btn btn--primary btn--sm" id="btnReturnConfirm">' + ICONS.get('check', 15) + ' Устройство сдано</button>'
        : '') +
      '</div>'
    );
  }

  function employeeStripHtml() {
    const e = flow.employee;
    if (!e) return '';
    const parts = e.name.split(/\s+/);
    const initials = parts.slice(0, 2).map((w) => w[0]).join('').toUpperCase();
    const devices = WB.devicesOfEmployee(e.id);
    return (
      '<div class="emp-strip">' +
      '<div class="emp-avatar" style="width:34px;height:34px;border-radius:11px;font-size:13px">' + esc(initials) + '</div>' +
      '<div class="emp-meta"><div class="emp-name" style="font-size:13.5px">' + esc(e.name) + '</div>' +
      '<div class="emp-role" style="font-size:11px">ID ' + esc(e.id) + (e.team ? ' · ' + esc(e.team) : '') + '</div></div>' +
      '<div class="chips" style="justify-content:flex-end">' +
      devices.slice(0, 4).map((d) =>
        '<button class="chip chip-btn' + (flow.device && d.id === flow.device.id ? ' is-selected' : '') +
        (d.status !== 'in_stock' ? ' chip--warn' : '') + '" type="button" data-dev="' + esc(d.id) + '">' +
        ICONS.forKind(d.kind, 13) + ' <b>' + esc(d.id) + '</b> · ' + WB.cellText(d.row, d.col) + '</button>'
      ).join('') +
      '</div>' +
      '<button class="btn btn--ghost btn--sm" id="btnReset" type="button">Сброс</button>' +
      '</div>'
    );
  }

  /* ------------------ рендер блока управления ------------------ */
  function render() {
    const step = flow.step;
    const activeStep = step === 'scan' ? 0 : step === 'take' || step === 'return' || step === 'info' || step === 'blocked' || step === 'take-any' ? 1 : 2;

    $('stepsRail').innerHTML = stepsRailHtml(activeStep);

    const titles = {
      scan: 'Отсканируйте <span class="grad">бейдж сотрудника или ТСД</span>',
      'take-any': 'Отсканируйте <span class="grad">ТСД, который выдаёте</span>',
      blocked: 'Второй ТСД получить нельзя — сначала сдайте первый',
      take: 'Возьмите устройство и <span class="grad">отсканируйте его</span>',
      return: 'Положите устройство в ячейку и <span class="grad">подтвердите сканом</span>',
      info: 'Информация об устройстве'
    };
    $('controlTitle').innerHTML = titles[step] || titles.scan;

    const placeholders = {
      scan: 'Бейдж сотрудника или ID ТСД',
      'take-any': 'ID ТСД для выдачи',
      blocked: 'Сканируйте ТСД, чтобы сдать его',
      take: 'Сканируйте ID устройства для подтверждения',
      return: 'Сканируйте ТСД ещё раз для подтверждения сдачи',
      info: 'Бейдж сотрудника или ID ТСД'
    };
    $('inputScan').placeholder = placeholders[step] || placeholders.scan;

    $('controlInfo').innerHTML =
      (flow.employee ? employeeStripHtml() : '') +
      (flow.device ? targetStripHtml(flow.device) : '');

    $('controlMsg').innerHTML = flow.error
      ? '<div class="msg msg--error">' + ICONS.get('warn', 15) + ' ' + esc(flow.error) + '</div>'
      : '<div class="msg msg--hint">' + ICONS.get('info', 15) +
        (step === 'scan' ? ' Одно поле для всех операций: выдача, сдача, проверка — просто сканируйте. Любой бейдж подойдёт, сотрудник не обязан быть в системе' :
         step === 'take-any' ? ' Можно выдать любой ТСД из шкафа — просто отсканируйте его' :
         step === 'take' ? ' Если в руках не то устройство — сканируйте нужное' :
         step === 'return' ? ' Можно подтвердить кнопкой «Устройство сдано»' : '') +
        '</div>';

    /* единственный сабмит: подпись меняется по шагу */
    const submitBtn = $('btnScanSubmit');
    if (submitBtn) {
      submitBtn.innerHTML =
        step === 'take' || step === 'return' ? ICONS.get('check', 16) + ' Подтвердить' :
        step === 'take-any' ? ICONS.get('check', 16) + ' Выдать' :
        ICONS.get('arrow', 16) + ' Продолжить';
    }

    bindControl();
    updateCells();
    focusScanner();
    revealTarget();
  }

  function bindControl() {
    $('controlInfo').querySelectorAll('.chip-btn[data-dev]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dev = WB.deviceById(btn.dataset.dev);
        if (!dev || !flow.employee) return;
        if (dev.status !== 'in_stock') {
          UI.toast('Устройство недоступно', dev.status === 'issued' ? 'Оно на руках — сначала сдача' : 'В ремонте / изъято', true);
          return;
        }
        startTake(dev, flow.employee);
      });
    });

    const btnReset = $('btnReset');
    if (btnReset) btnReset.addEventListener('click', resetFlow);

    const btnGoReturn = $('btnGoReturn');
    if (btnGoReturn) {
      btnGoReturn.addEventListener('click', () => {
        flow.step = 'return';
        flow.error = '';
        render();
      });
    }

    const btnReturnConfirm = $('btnReturnConfirm');
    if (btnReturnConfirm) btnReturnConfirm.addEventListener('click', doReturn);
  }

  function focusScanner() {
    const input = $('inputScan');
    if (input) setTimeout(() => input.focus(), 40);
  }

  function revealTarget() {
    if (!flow.device) return;
    const el = cellEls[flow.device.locker + flow.device.row + flow.device.col];
    if (el && el.scrollIntoView) {
      try {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      } catch (e) {
        el.scrollIntoView();
      }
    }
  }

  function shake(el) {
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  }

  function fail(text) {
    flow.error = text;
    render();
    shake($('wrapScan'));
    beep('error');
    UI.toast('Внимание', text, true);
  }

  /* ------------------ сценарии ------------------ */
  /* сотрудник не обязан быть в системе: карточка создаётся по бейджу на лету */
  function ensureEmployee(id) {
    const existing = WB.employeeById(id);
    if (existing) return existing;
    const res = WB.upsertEmployee({
      id: id,
      name: 'Сотрудник ' + id,
      role: 'Сотрудник склада',
      team: ''
    });
    return res.ok ? res.employee : null;
  }

  function onScan(value) {
    const dev = WB.deviceById(value);
    if (dev) {
      startDeviceFlow(dev);
      return true;
    }
    /* любой другой бейдж — это сотрудник (создаётся автоматически) */
    const emp = ensureEmployee(value);
    if (emp) {
      startIssue(emp);
      return true;
    }
    return false;
  }

  function startIssue(emp) {
    flow.employee = emp;
    const devices = WB.devicesOfEmployee(emp.id);

    /* правило: один сотрудник — одно ТСД */
    const held = WB.heldDeviceOf(emp.id);
    if (held) {
      flow.device = held;
      flow.step = 'blocked';
      render();
      return;
    }

    const free = devices.filter((d) => d.status === 'in_stock');
    if (!free.length) {
      /* закреплённых устройств нет — выдаём любой ТСД из шкафа */
      flow.device = null;
      flow.step = 'take-any';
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
    } else {
      openModelPicker(groups);
    }
    render();
  }

  function startDeviceFlow(dev) {
    if (dev.status === 'issued') {
      flow.device = dev;
      flow.employee = dev.employeeId ? WB.employeeById(dev.employeeId) : null;
      flow.step = 'return';
    } else if (dev.status === 'repair' || (dev.status === 'seized' && !dev.employeeId)) {
      flow.device = dev;
      flow.step = 'info';
    } else if (dev.status === 'seized') {
      flow.device = dev;
      flow.step = 'info';
    } else {
      flow.device = dev;
      const emp = dev.employeeId ? WB.employeeById(dev.employeeId) : null;
      if (emp) {
        const held = WB.heldDeviceOf(emp.id);
        if (held && held.id !== dev.id) {
          flow.employee = emp;
          flow.step = 'blocked';
          render();
          return;
        }
        startTake(dev, emp);
        return;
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
    UI.toast('Ячейка готова', 'Шкаф ' + dev.locker + ' · ' + WB.cellText(dev.row, dev.col));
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
          ' · ' + esc(WB.STATUS[d.status].label) + (d.dueAt ? ' · ротация ' + (rot < 0 ? 'просрочена' : WB.fmtDate(d.dueAt)) : '') + '</div>' +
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

  /* ------------------ единственное поле: маршрутизация ------------------ */
  function onFormSubmit(ev) {
    ev.preventDefault();
    const input = $('inputScan');
    const value = input.value.trim();
    if (!value) return;
    flow.error = '';

    const step = flow.step;

    /* выдача любому бейджу: скан любого доступного ТСД = сразу выдача */
    if (step === 'take-any') {
      const dev = WB.deviceById(value);
      input.value = '';
      if (!dev) {
        fail('Устройство с ID «' + value + '» не найдено в базе');
        return;
      }
      if (dev.status === 'issued') {
        const holder = WB.employeeById(dev.employeeId);
        fail(dev.id + ' уже на руках' + (holder ? ': ' + holder.name : '') + ' — сначала сдача');
        return;
      }
      if (dev.status !== 'in_stock') {
        fail(dev.id + ' недоступно для выдачи: ' + WB.STATUS[dev.status].label);
        return;
      }
      const res = WB.issueDevice(dev.id, flow.employee.id);
      if (!res.ok) {
        fail(res.errors.join('. '));
        return;
      }
      flow.device = dev;
      render();
      showSuccess({
        title: 'Устройство выдано',
        sub: dev.model + ' · ' + dev.id + '<br>Взято из ячейки ' + WB.cellText(dev.row, dev.col) + ' (Шкаф ' + dev.locker + ')<br>' +
          'Сотрудник: ' + esc(flow.employee.name) + ' · ID ' + esc(flow.employee.id) + '<br>Ротация: ' + WB.fmtDate(dev.dueAt),
        btnText: 'Новый скан'
      });
      return;
    }

    if (step === 'take' || step === 'return') {
      const dev = WB.deviceById(value);
      if (!dev) {
        input.value = '';
        fail('Устройство с ID «' + value + '» не найдено');
        return;
      }
      if (step === 'return') {
        if (dev.id !== flow.device.id) {
          input.value = '';
          fail('Для сдачи отсканируйте ' + flow.device.id + ', а не ' + dev.id);
          return;
        }
        input.value = '';
        doReturn();
        return;
      }
      /* take */
      if (dev.id !== flow.device.id) {
        input.value = '';
        fail('Не то устройство: ожидалось ' + flow.device.id + ' (' + WB.cellText(flow.device.row, flow.device.col) + '), отсканировано ' + dev.id);
        return;
      }
      if (dev.status === 'repair') {
        input.value = '';
        fail('Устройство ' + dev.id + ' в ремонте и не может быть выдано');
        return;
      }
      if (dev.status === 'issued') {
        input.value = '';
        fail('Устройство ' + dev.id + ' уже на руках — сначала сдача');
        return;
      }
      const res = WB.issueDevice(dev.id, flow.employee.id);
      input.value = '';
      if (!res.ok) {
        fail(res.errors.join('. '));
        return;
      }
      showSuccess({
        title: 'Устройство выдано',
        sub: dev.model + ' · ' + dev.id + '<br>Ячейка ' + WB.cellText(dev.row, dev.col) + ' (Шкаф ' + dev.locker + ') освобождена<br>' +
          'Сотрудник: ' + esc(flow.employee.name) + '<br>Ротация: ' + WB.fmtDate(dev.dueAt),
        btnText: 'Новый скан'
      });
      return;
    }

    /* шаги scan / blocked / info / no-devices — любой скан обрабатываем заново */
    if (onScan(value)) {
      input.value = '';
      return;
    }
    input.value = '';
    const asUser = WB.userById(value);
    if (asUser) {
      fail('Это бейдж пользователя Хаба (' + asUser.name + ') — рабочие операции сканируются как бейдж сотрудника склада или ID ТСД');
      return;
    }
    fail('Ничего не найдено: нет ни сотрудника, ни устройства с ID «' + value + '»');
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
    beep(opts.error ? 'error' : 'ok');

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
    const input = $('inputScan');
    if (input) input.value = '';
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
    /* сканер = клавиатура: всегда фокус в нужном поле */
    if (!isTyping() && !UI.modalOpen() && $('successOverlay').hidden && $('adminSection').hidden && ev.key.length === 1) {
      if (!$('shiftGate').hidden && $('shiftInput')) {
        $('shiftInput').focus();
        return;
      }
      const input = $('inputScan');
      if (input) input.focus();
    }
  });

  $('modalClose').addEventListener('click', () => UI.closeModal());
  $('modal').addEventListener('click', (ev) => {
    if (ev.target === $('modal')) UI.closeModal();
  });

  function tick() {
    $('clock').textContent = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  /* ------------------ инициализация ------------------ */
  function init() {
    $('brandMark').innerHTML = ICONS.get('logo', 25);
    $('brandSub').textContent = WB.settings().campus;
    $('scanIcon').innerHTML = ICONS.get('scan', 20);
    loadShift();
    buildLockers();
    render();
    renderShiftUI();
    tick();
    setInterval(tick, 1000);

    $('formScan').addEventListener('submit', onFormSubmit);

    /* полезные кнопки: звук и «на руках» */
    renderSoundBtn();
    $('btnSound').addEventListener('click', () => {
      setSound(!soundOn);
      if (soundOn) beep('ok');
    });
    $('btnHeld').addEventListener('click', showHeldModal);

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
        UI.toast('Бейдж не найден', 'Проверьте бейдж или обратитесь к администратору', true);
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
      if (shift.operator) renderShiftUI();
      if (flow.device) {
        const fresh = WB.deviceById(flow.device.id);
        if (fresh) flow.device = fresh;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
