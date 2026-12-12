/* ============================================================
   WB LOCKERS — набор SVG-иконок (неоновая линейная графика)
   ============================================================ */
(function (global) {
  'use strict';

  const S = (body, size) =>
    `<svg class="ic" width="${size || 24}" height="${size || 24}" viewBox="0 0 24 24" fill="none" ` +
    `stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

  const ICONS = {
    logo: (s) => S('<path d="M12 2.6 20.5 7v10L12 21.4 3.5 17V7z"/><path d="M12 21.4V12"/><path d="M20.5 7 12 12 3.5 7"/><path d="M12 12l4.2-2.4M12 12 7.8 9.6"/>', s),
    scan: (s) => S('<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 8v8M10 8v8M13.5 8v8M17 8v8"/>', s),
    badge: (s) => S('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10.5" r="2.3"/><path d="M5.6 17c.7-1.7 2-2.5 3.4-2.5s2.7.8 3.4 2.5"/><path d="M15 9h4M15 12.5h4M15 16h2.5"/>', s),
    check: (s) => S('<circle cx="12" cy="12" r="9"/><path d="m8 12.4 2.7 2.7L16.2 9.6"/>', s),
    checkBig: (s) => S('<path d="M4 12.8 9.6 18.4 20 7"/>', s),
    x: (s) => S('<path d="M6 6l12 12M18 6 6 18"/>', s),
    cross: (s) => S('<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>', s),
    shield: (s) => S('<path d="M12 3l7 2.8v5.4c0 4.4-2.9 8-7 9.8-4.1-1.8-7-5.4-7-9.8V5.8z"/><path d="m9 12.2 2.1 2.1L15.4 10"/>', s),
    key: (s) => S('<circle cx="8" cy="14" r="3.5"/><path d="m10.6 11.4 8-8M16.2 5.8l2 2M19 3l2 2"/><path d="M14 8.4 17.6 12"/>', s),
    box: (s) => S('<path d="M12 2.8 20.5 7v10L12 21.2 3.5 17V7z"/><path d="M20.5 7 12 11.2 3.5 7"/><path d="M12 11.2v10"/>', s),
    user: (s) => S('<circle cx="12" cy="8" r="3.4"/><path d="M5 20c1-3.7 3.7-5.6 7-5.6s6 1.9 7 5.6"/>', s),
    users: (s) => S('<circle cx="9" cy="8.5" r="3"/><path d="M3 19.5c.9-3.2 3.3-4.9 6-4.9s5.1 1.7 6 4.9"/><path d="M16 6.2a3 3 0 0 1 0 5.6M17.5 14.8c2 .8 3.4 2.4 4 4.7"/>', s),
    rotate: (s) => S('<path d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1"/><path d="M20.5 3.5V9h-5.4"/>', s),
    gear: (s) => S('<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.3M12 18.9v2.3M21.2 12h-2.3M5.1 12H2.8M18.5 5.5l-1.6 1.6M7.1 16.9l-1.6 1.6M18.5 18.5l-1.6-1.6M7.1 7.1 5.5 5.5"/>', s),
    upload: (s) => S('<path d="M12 16V4.5"/><path d="m7.5 9 4.5-4.5L16.5 9"/><path d="M4 16v2.5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V16"/>', s),
    download: (s) => S('<path d="M12 4.5V16"/><path d="m7.5 11.5 4.5 4.5 4.5-4.5"/><path d="M4 16v2.5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V16"/>', s),
    search: (s) => S('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>', s),
    edit: (s) => S('<path d="M4 20h4L19.2 8.8a2 2 0 0 0 0-2.8l-1.2-1.2a2 2 0 0 0-2.8 0L4 16z"/><path d="m14.5 6.5 3 3"/>', s),
    trash: (s) => S('<path d="M4.5 7h15M9.5 7V4.8h5V7"/><path d="M6.5 7l1 12.2A2 2 0 0 0 9.5 21h5a2 2 0 0 0 2-1.8L17.5 7"/><path d="M10.5 11v6M13.5 11v6"/>', s),
    plus: (s) => S('<path d="M12 5v14M5 12h14"/>', s),
    refresh: (s) => S('<path d="M3.5 12a8.5 8.5 0 0 1 14.6-5.9"/><path d="M20.5 12a8.5 8.5 0 0 1-14.6 5.9"/><path d="M18.5 2.6v3.6h-3.6M5.5 21.4v-3.6h3.6"/>', s),
    clock: (s) => S('<circle cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3 1.8"/>', s),
    arrow: (s) => S('<path d="M4.5 12h14"/><path d="m13 6.5 5.5 5.5-5.5 5.5"/>', s),
    back: (s) => S('<path d="M19.5 12h-14"/><path d="M11 6.5 5.5 12 11 17.5"/>', s),
    terminal: (s) => S('<rect x="5" y="2.8" width="14" height="18.4" rx="2.6"/><rect x="7.6" y="5.6" width="8.8" height="7.2" rx="1.2"/><path d="M8.6 16.4h6.8M8.6 19h4.4"/>', s),
    cellphone: (s) => S('<rect x="7" y="2.8" width="10" height="18.4" rx="2.4"/><path d="M10.4 5.4h3.2"/><path d="M11 18.4h2"/>', s),
    tablet: (s) => S('<rect x="4.2" y="3.4" width="15.6" height="17.2" rx="2.4"/><path d="M10.6 17.4h2.8"/>', s),
    laptop: (s) => S('<rect x="4.2" y="5" width="15.6" height="10.2" rx="1.8"/><path d="M2.5 18.6h19"/><path d="M10.2 18.6h3.6"/>', s),
    radio: (s) => S('<rect x="6" y="8.6" width="12" height="12.6" rx="2.2"/><path d="M9.6 12.2h4.8M9.6 15.4h4.8"/><path d="M15 8.6V4.2"/><circle cx="15" cy="3.2" r="1.1"/>', s),
    zap: (s) => S('<path d="M13.2 2.8 5 13.4h5.6L10 21.2 18.4 10.4h-5.6z"/>', s),
    grid: (s) => S('<rect x="3.4" y="3.4" width="7" height="7" rx="1.6"/><rect x="13.6" y="3.4" width="7" height="7" rx="1.6"/><rect x="3.4" y="13.6" width="7" height="7" rx="1.6"/><rect x="13.6" y="13.6" width="7" height="7" rx="1.6"/>', s),
    layers: (s) => S('<path d="m12 3 8.5 4.4L12 11.8 3.5 7.4z"/><path d="m3.5 12 8.5 4.4 8.5-4.4"/><path d="m3.5 16.6 8.5 4.4 8.5-4.4"/>', s),
    chart: (s) => S('<path d="M4 20V4"/><path d="M4 20h16"/><path d="M8 17v-5M12.5 17V8M17 17v-8"/>', s),
    history: (s) => S('<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 3.5V9h5.4"/><path d="M12 7.8v4.6l3.2 1.9"/>', s),
    info: (s) => S('<circle cx="12" cy="12" r="8.6"/><path d="M12 11v5.4"/><circle cx="12" cy="7.9" r="0.9" fill="currentColor" stroke="none"/>', s),
    warn: (s) => S('<path d="M12 3.6 21 19.4H3z"/><path d="M12 10v4"/><circle cx="12" cy="16.7" r="0.9" fill="currentColor" stroke="none"/>', s),
    logout: (s) => S('<path d="M14.5 4.5h3A2.5 2.5 0 0 1 20 7v10a2.5 2.5 0 0 1-2.5 2.5h-3"/><path d="M10 8.5 6 12l4 3.5"/><path d="M6 12h9.5"/>', s),
    filter: (s) => S('<path d="M4 5.5h16l-6.2 7.2v5.8l-3.6 1.8v-7.6z"/>', s),
    save: (s) => S('<path d="M5 3.5h11L20.5 8v12.5h-16z"/><path d="M8 3.5v5h7"/><rect x="8" y="13" width="8" height="5"/>', s),
    lock: (s) => S('<rect x="5" y="10.5" width="14" height="10.5" rx="2.4"/><path d="M8.2 10.5V7.8a3.8 3.8 0 0 1 7.6 0v2.7"/><circle cx="12" cy="15.6" r="1.2"/>', s),
    sheet: (s) => S('<rect x="4.2" y="3.4" width="15.6" height="17.2" rx="2"/><path d="M4.2 9h15.6M4.2 14.5h15.6M9.6 9v11.6M15 9v11.6"/>', s)
  };

  const KIND_ICON = {
    td: 'terminal',
    scanner: 'scan',
    phone: 'cellphone',
    tablet: 'tablet',
    laptop: 'laptop',
    radio: 'radio',
    other: 'box'
  };

  global.ICONS = {
    get(name, size) {
      const fn = ICONS[name];
      return fn ? fn(size) : ICONS.box(size);
    },
    forKind(kind, size) {
      return ICONS[KIND_ICON[kind] || 'box'](size);
    }
  };
})(window);
