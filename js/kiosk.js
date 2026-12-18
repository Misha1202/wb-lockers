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

  /* окно всегда стартует закрытым: пока бейдж не отсканирован — ничего не видно.
     Даже после перезагрузки страницы/браузера сначала бейдж, потом работа. */
  function loadShift() {
    shift.operator = null;
    shift.startedAt = null;
    window.WB_OPERATOR = '—';
    saveShift();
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

  /* ------------------ защита входа: лимит неверных бейджей ------------------ */
  /* Чтобы нельзя было перебирать бейджи: после 5 ошибок подряд вход
     блокируется на минуту (и дольше при повторах). Счётчик живёт в
     localStorage — обновление страницы не поможет. */
  const GUARD_KEY = 'wb_lockers_login_guard';
  const GUARD_FAILS = 5;

  function guardLoad() {
    try {
      const g = JSON.parse(localStorage.getItem(GUARD_KEY));
      if (g && typeof g === 'object') return { fails: Number(g.fails) || 0, until: Number(g.until) || 0 };
    } catch (e) { /* noop */ }
    return { fails: 0, until: 0 };
  }

  function guardSave(g) {
    try {
      localStorage.setItem(GUARD_KEY, JSON.stringify(g));
    } catch (e) { /* noop */ }
  }

  function guardLocked() {
    const g = guardLoad();
    return g.until > Date.now() ? g : null;
  }

  function guardFail(badge) {
    const g = guardLoad();
    g.fails += 1;
    if (g.fails >= GUARD_FAILS) {
      /* после 5 ошибок — минута, каждая следующая серия дольше (максимум 5 минут) */
      const minutes = Math.min(5, g.fails - GUARD_FAILS + 1);
      g.until = Date.now() + minutes * 60000;
      WB.addLog('admin', 'Вход заблокирован на ' + minutes + ' мин: ' + g.fails +
        ' неверных бейджей подряд (последний — «' + badge + '»)', '—', '—');
    } else {
      WB.addLog('admin', 'Неверный бейдж при входе в смену: «' + badge + '» (попытка ' + g.fails + ' из ' + GUARD_FAILS + ')', '—', '—');
    }
    guardSave(g);
    return g;
  }

  function guardReset() {
    guardSave({ fails: 0, until: 0 });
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

  /* быстрая передача смены: данные общие, просто сканируем следующий бейдж */
  function shiftChange() {
    shiftLogout();
    UI.toast('Смена сдана', 'Отсканируйте бейдж следующего сотрудника');
    setTimeout(() => {
      const input = $('shiftInput');
      if (input && !$('shiftGate').hidden) input.focus();
    }, 80);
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
    /* экран закрыт, пока не вошли по бейджу: видно только окно входа */
    document.body.classList.toggle('is-locked', !shift.operator);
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
        UI.openModal(
          'Текущая смена',
          'Рабочее место общее: база ТСД и операций одна для всех смен',
          '<div class="hint-box" style="margin-bottom:6px">' + ICONS.get('info', 15) +
          ' База общая: ТСД, загруженные предыдущей сменой, видны вам; ваши операции увидит следующая. ' +
          'Просто смените пользователя — данные останутся на месте.</div>' +
          '<div class="modal-actions" style="justify-content:space-between; margin-top:14px">' +
          '<button class="btn btn--primary" id="shiftChangeBtn">' + ICONS.get('users', 17) + ' Сменить пользователя</button>' +
          '<button class="btn btn--ghost" id="shiftKeepBtn">Продолжить работу</button>' +
          '<button class="btn btn--danger" id="shiftEndBtn">' + ICONS.get('logout', 17) + ' Завершить смену</button>' +
          '</div>'
        );
        $('shiftChangeBtn').addEventListener('click', () => {
          UI.closeModal();
          shiftChange();
        });
        $('shiftKeepBtn').addEventListener('click', () => UI.closeModal());
        $('shiftEndBtn').addEventListener('click', () => {
          UI.closeModal();
          shiftLogout();
          UI.toast('Смена завершена', 'Хорошей смены!');
        });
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
    logout: shiftLogout,
    change: shiftChange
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
      (flow.step === 'return' ? 'Положите ТСД в ячейку и отсканируйте её код (WSC####)' :
        flow.step === 'info' ? 'Устройство хранится в этой ячейке' :
        flow.step === 'blocked' ? 'Получено ' + WB.fmtDateTime(d.issuedAt) + ' · сначала сдайте его' :
        'ТСД подобран автоматически (ротация) — возьмите из ячейки и отсканируйте её код (WSC####)') +
      (d.dueAt && flow.step !== 'blocked' ? ' · ротация ' + (rot < 0 ? 'просрочена' : WB.fmtDate(d.dueAt)) : '') +
      (emp && flow.step !== 'blocked' ? ' · закреплён: ' + esc(emp.name) : '') +
      '</div></div>' +
      (flow.step === 'blocked'
        ? '<button class="btn btn--primary btn--sm" id="btnGoReturn">' + ICONS.get('back', 15) + ' Сдать устройство</button>'
        : flow.step === 'take' || flow.step === 'return'
        ? '<span class="badge badge--ok" style="font-size:13px">Код ячейки: <b>' + esc(WB.cellCode(d.locker, d.row, d.col)) + '</b></span>'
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
        '<span class="chip' + (flow.device && d.id === flow.device.id ? ' is-selected' : '') +
        (d.status !== 'in_stock' ? ' chip--warn' : '') + '" title="Конкретное устройство назначает система (ротация)">' +
        ICONS.forKind(d.kind, 13) + ' ' + esc(d.model) + ' · ' + WB.cellText(d.row, d.col) + '</span>'
      ).join('') +
      '</div>' +
      '<button class="btn btn--ghost btn--sm" id="btnReset" type="button">Сброс</button>' +
      '</div>'
    );
  }

  /* ------------------ рендер блока управления ------------------ */
  function render() {
    const step = flow.step;
    const activeStep = step === 'scan' ? 0 : step === 'take' || step === 'return' || step === 'info' || step === 'blocked' ? 1 : 2;

    $('stepsRail').innerHTML = stepsRailHtml(activeStep);

    const titles = {
      scan: 'Отсканируйте <span class="grad">бейдж сотрудника или код ячейки</span>',
      'no-devices': 'Нет свободных ТСД',
      blocked: 'Второй ТСД получить нельзя — сначала сдайте первый',
      take: 'Возьмите устройство и <span class="grad">отсканируйте код ячейки</span>',
      return: 'Положите устройство и <span class="grad">отсканируйте код ячейки</span>',
      info: 'Информация об устройстве'
    };
    $('controlTitle').innerHTML = titles[step] || titles.scan;

    const placeholders = {
      scan: 'Бейдж сотрудника или код ячейки (WSC4821)',
      blocked: 'Сканируйте код ячейки, чтобы сдать',
      take: 'Сканируйте код ячейки (WSC4821)',
      return: 'Сканируйте код ячейки (WSC4821)',
      info: 'Бейдж сотрудника или код ячейки (WSC4821)'
    };
    $('inputScan').placeholder = placeholders[step] || placeholders.scan;

    $('controlInfo').innerHTML =
      (flow.employee ? employeeStripHtml() : '') +
      (flow.device ? targetStripHtml(flow.device) : '');

    $('controlMsg').innerHTML = flow.error
      ? '<div class="msg msg--error">' + ICONS.get('warn', 15) + ' ' + esc(flow.error) + '</div>'
      : '<div class="msg msg--hint">' + ICONS.get('info', 15) +
        (step === 'scan' ? ' Два скана на операцию: бейдж сотрудника → код ячейки (WSC####). Устройство подбирает система (ротация)' :
         step === 'take' ? ' ТСД выбран автоматически: дольше всего не использовался. Подтверждение — скан кода ячейки, из которой взяли' :
         step === 'return' ? ' Последний шаг — скан кода той ячейки, в которую положили ТСД' : '') +
        '</div>';

    /* единственный сабмит: подпись меняется по шагу */
    const submitBtn = $('btnScanSubmit');
    if (submitBtn) {
      submitBtn.innerHTML =
        step === 'take' || step === 'return' ? ICONS.get('check', 16) + ' Подтвердить' :
        ICONS.get('arrow', 16) + ' Продолжить';
    }

    bindControl();
    updateCells();
    focusScanner();
    revealTarget();
  }

  function bindControl() {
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
    /* код ячейки — строго WSC + 4 цифры; всё остальное ячейкой не считается */
    if (WB.isCellCode(value)) {
      const cell = WB.parseCellCode(value);
      if (!cell) {
        fail('Код ячейки ' + String(value).toUpperCase() + ' не найден в системе — проверьте этикетку на ячейке');
        return true;
      }
      const inCell = WB.deviceAt(cell.locker, cell.row, cell.col);
      UI.toast(
        'Ячейка ' + WB.cellCode(cell.locker, cell.row, cell.col) + ' (Шкаф ' + cell.locker + ' · ' + WB.cellText(cell.row, cell.col) + ')',
        inCell ? inCell.model + ' · ' + inCell.id + ' · ' + WB.STATUS[inCell.status].label : 'пуста'
      );
      return true;
    }

    const dev = WB.deviceById(value);
    if (dev) {
      /* ID устройства — только информация: выдача и сдача идут по ячейкам */
      startDeviceFlow(dev);
      return true;
    }

    /* бейдж пользователя Хаба — не для рабочих операций */
    const asUser = WB.userById(value);
    if (asUser) {
      fail('Это бейдж пользователя Хаба (' + asUser.name + ') — для рабочих операций отсканируйте бейдж сотрудника или код ячейки');
      return true;
    }

    /* бейдж сотрудника — только цифры; карточка создаётся автоматически */
    if (/^\d{3,12}$/.test(String(value).trim())) {
      const emp = ensureEmployee(value);
      if (emp) {
        startIssue(emp);
        return true;
      }
    }
    return false;
  }

  function startIssue(emp) {
    flow.employee = emp;
    const devices = WB.devicesOfEmployee(emp.id);

    /* правило: один сотрудник — одно ТСД */
    const held = WB.heldDeviceOf(emp.id);
    if (held) {
      /* ТСД уже на руках — сразу сдача: скан ячейки, куда положили */
      flow.device = held;
      flow.step = 'return';
      render();
      return;
    }

    /* варианты: свободные закреплённые, иначе любой ТСД из шкафа (ротация) */
    let pool = devices.filter((d) => d.status === 'in_stock');
    if (!pool.length) {
      pool = WB.state.devices.filter((d) => d.status === 'in_stock');
    }
    if (!pool.length) {
      flow.device = null;
      flow.step = 'no-devices';
      flow.error = 'В шкафах нет свободных ТСД — все устройства на руках или в ремонте';
      render();
      return;
    }

    const groups = {};
    pool.forEach((d) => (groups[d.model] = groups[d.model] || []).push(d));
    const models = Object.keys(groups);
    if (models.length > 1) {
      /* несколько моделей — оператор выбирает модель, конкретный ТСД подберёт система */
      openModelPicker(groups);
    } else {
      autoTake(models[0], emp);
    }
    render();
  }

  /* система сама решает, КАКОЙ ТСД выдать: дольше всего не использовался (ротация) */
  function autoTake(model, emp) {
    const dev = WB.pickDeviceFor(emp.id, { model: model });
    if (!dev) {
      flow.device = null;
      flow.step = 'no-devices';
      flow.error = 'Нет свободных ТСД' + (model ? ' модели ' + model : '') + ' для выдачи';
      render();
      return;
    }
    startTake(dev, emp);
  }

  function startDeviceFlow(dev) {
    /* выдача и сдача идут по ячейкам; ID устройства — лишь информация */
    flow.device = dev;
    flow.employee = dev.employeeId ? WB.employeeById(dev.employeeId) : null;
    flow.step = 'info';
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

    UI.openModal('Выберите модель устройства', 'Модель выбираете вы — конкретное устройство назначит система по ротации', '<div class="model-grid">' + cards + '</div>');

    $('modalBody').querySelectorAll('.model-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        UI.closeModal();
        autoTake(btn.dataset.model, flow.employee);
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

    if (step === 'take' || step === 'return') {
      /* подтверждение операции — штрихкод той ячейки, где берут/кладут */
      const dev = flow.device;
      const cell = WB.parseCellCode(value);
      input.value = '';
      if (!cell) {
        fail('Отсканируйте код ячейки (WSC + 4 цифры, например ' + WB.cellCode(dev.locker, dev.row, dev.col) + '), а не «' + value + '»');
        return;
      }
      const scanned = WB.cellCode(cell.locker, cell.row, cell.col);
      const target = WB.cellCode(dev.locker, dev.row, dev.col);

      if (step === 'take') {
        if (scanned !== target) {
          fail('Не та ячейка: устройство ждёт в ' + target + ', а отсканирована ' + scanned);
          return;
        }
        if (dev.status === 'repair') {
          fail('Устройство ' + dev.id + ' в ремонте и не может быть выдано');
          return;
        }
        if (dev.status === 'issued') {
          fail('Устройство ' + dev.id + ' уже на руках — сначала сдача');
          return;
        }
        const res = WB.issueDevice(dev.id, flow.employee.id);
        if (!res.ok) {
          fail(res.errors.join('. '));
          return;
        }
        showSuccess({
          title: 'Устройство выдано',
          sub: dev.model + ' · ' + dev.id + '<br>Ячейка ' + target + ' (Шкаф ' + dev.locker + ') освобождена<br>' +
            'Сотрудник: ' + esc(flow.employee.name) + '<br>Ротация: ' + WB.fmtDate(dev.dueAt),
          btnText: 'Новый скан'
        });
        return;
      }

      /* return: кладём в отсканированную ячейку; если она другая — перепривязываем */
      const occupant = WB.deviceAt(cell.locker, cell.row, cell.col);
      if (occupant && occupant.id !== dev.id) {
        fail('Ячейка ' + scanned + ' занята: ' + occupant.model + ' · ' + occupant.id + ' — положите в свободную');
        return;
      }
      if (scanned !== target) {
        WB.moveDevice(dev.id, cell.locker, cell.row, cell.col);
      }
      doReturn();
      return;
    }

    /* шаги scan / info / no-devices — любой скан обрабатываем заново */
    if (onScan(value)) {
      input.value = '';
      return;
    }
    input.value = '';
    fail('Ошибка сканирования: «' + value + '» — это не бейдж сотрудника (только цифры) и не код ячейки (формат WSC + 4 цифры, например WSC4821)');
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
      sub: dev.model + ' · ' + dev.id + '<br>Ячейка ' + WB.cellCode(dev.locker, dev.row, dev.col) + ' (Шкаф ' + dev.locker + ')' +
        (dev.employeeId ? '<br>Закреплён за: ' + esc((WB.employeeById(dev.employeeId) || {}).name || dev.employeeId) : ''),
      btnText: 'На главный экран'
    });
  }

  /* ------------------ окно результата ------------------ */
  function showSuccess(opts) {
    /* авто-сброс 0 секунд = экран успеха вообще не показываем:
       звук + короткое уведомление, и сразу снова шаг 1 — никаких лишних движений */
    const sec = Number(WB.settings().autoResetSec);
    if (!sec) {
      resetFlow();
      beep(opts.error ? 'error' : 'ok');
      UI.toast(
        opts.error ? 'Не получилось' : (opts.title || 'Готово'),
        String(opts.sub || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      );
      return;
    }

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

    let left = sec;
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

  /* ------------------ индикатор связи с облаком (общая база между ПК) ------------------ */
  function renderCloudStatus() {
    const chip = $('cloudChip');
    if (!chip || !window.GS) return;
    if (!GS.enabled()) {
      chip.hidden = true;
      return;
    }
    chip.hidden = false;
    const pending = GS.pending();
    if (GS.online && !GS.online()) {
      chip.className = 'stat-chip stat-chip--bad';
      chip.innerHTML = '<span class="live-dot" style="background:#ff5c7a"></span> Нет связи с облаком';
    } else if (pending > 0) {
      chip.className = 'stat-chip stat-chip--warn';
      chip.innerHTML = '<span class="live-dot" style="background:#ffc24d"></span> Очередь: ' + pending;
    } else {
      chip.className = 'stat-chip stat-chip--ok';
      chip.innerHTML = '<span class="live-dot"></span> Облако ок';
    }
  }

  /* ------------------ инициализация ------------------ */
  function init() {
    /* init строго одноразовый: повторный DOMContentLoaded не должен
       сбрасывать открытую смену и перевешивать обработчики */
    if (init._done) return;
    init._done = true;
    $('brandMark').innerHTML = ICONS.get('logo', 25);
    $('brandSub').textContent = WB.settings().campus;
    $('scanIcon').innerHTML = ICONS.get('scan', 20);
    loadShift();
    buildLockers();
    render();
    renderShiftUI();
    renderCloudStatus();
    setInterval(renderCloudStatus, 5000);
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

      /* защита от перебора бейджей */
      const locked = guardLocked();
      if (locked) {
        input.value = '';
        const left = Math.ceil((locked.until - Date.now()) / 1000);
        const wrap = $('shiftWrap');
        wrap.classList.remove('shake');
        void wrap.offsetWidth;
        wrap.classList.add('shake');
        UI.toast('Вход временно заблокирован', 'Слишком много неверных бейджей — подождите ' + left + ' с', true);
        return;
      }

      const op = WB.userById(val);
      if (!op) {
        input.value = '';
        const wrap = $('shiftWrap');
        wrap.classList.remove('shake');
        void wrap.offsetWidth;
        wrap.classList.add('shake');
        const g = guardFail(val);
        const leftFails = GUARD_FAILS - Math.min(g.fails, GUARD_FAILS);
        UI.toast('Бейдж не найден',
          leftFails > 0
            ? 'Проверьте бейдж. Осталось попыток до блокировки: ' + leftFails
            : 'Вход заблокирован — слишком много неверных бейджей',
          true);
        return;
      }
      input.value = '';
      guardReset();
      shiftLogin(op);
      UI.toast('Смена открыта', 'Добро пожаловать, ' + op.name);
      resetFlow();
    });
    setTimeout(() => {
      if (!$('shiftGate').hidden) $('shiftInput').focus();
    }, 120);

    WB.subscribe(() => {
      updateCells();
      renderCloudStatus();
      if (shift.operator) renderShiftUI();
      if (flow.device) {
        const fresh = WB.deviceById(flow.device.id);
        if (fresh) flow.device = fresh;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
