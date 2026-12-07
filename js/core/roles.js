/* Club.roles: staff roles, who can see what (staff site only; loaded after undo.js, before app.js).

   Roles: GM, Pro shop, Dining room, Beverage cart, Grounds. Every staff person will sign in with their own account
   later; for the demo there are no passwords, only "Switch user (demo)" in the top bar with five demo people.
   The current person is kept per device (localStorage), so a fresh browser starts as the GM (Duane) and the demo
   behaves as before.

   Rules (Club.store setting $staffRoles, only the GM's changes are stored; the rest come from DEFAULTS below, the
   owner-approved starting point of Dec 7):
     pages    per Club.register id: 'full' (see and change) | 'view' (look, no changes) | 'hidden' (not in the menu)
     fields   per part of a member's page: contact, charging, balance, spending ('own' = their department only), notes
     actions  things that need the GM's PIN: lateCharge ('full' | 'pin' | 'hidden')
   The GM always keeps Settings, so the roles can always be changed back.

   API
     can(moduleId), level(moduleId, roleId?), field(name, roleId?), action(name, roleId?)
     user(), role(), isGM(), switchTo(staffId), home() (first page this role can open)
     pinOk(pin), requirePin(opts, onApproved, onCancel), log({ what, memberId, kind })
     set(group, key, roleId, level) (with Undo), reset() (with Undo), rules(), DEMO_PIN
     applyView(moduleId): the "view only" body class (see the guard at the end of this file)

   Activity log: collection `activityLog`, newest last: { id, at, userId, userName, roleId, roleLabel, what, kind,
   memberId, memberName }. kind: 'open' (looked at a balance, statements or spending), 'change' (member info),
   'pin' (GM PIN requests and approvals), 'roles' (rule changes), 'switch' (user switches). Entries are written just
   after the action (a microtask), so an Undo never erases the record of what happened. */
(function () {
  'use strict';
  window.Club = window.Club || {};
  const S = Club.store, ui = Club.ui, esc = ui.esc;

  const ROLES = [
    { id: 'gm', label: 'GM' },
    { id: 'proshop', label: 'Pro shop' },
    { id: 'dining', label: 'Dining room' },
    { id: 'cart', label: 'Beverage cart' },
    { id: 'grounds', label: 'Grounds' }
  ];
  /* Demo people only (real staff accounts come later). Amara is already the beverage cart name in the demo. */
  const STAFF = [
    { id: 'demo_duane', firstName: 'Duane', lastName: '', roleId: 'gm' },
    { id: 'demo_sam', firstName: 'Sam', lastName: '', roleId: 'proshop' },
    { id: 'demo_priya', firstName: 'Priya', lastName: '', roleId: 'dining' },
    { id: 'demo_amara', firstName: 'Amara', lastName: '', roleId: 'cart' },
    { id: 'demo_craig', firstName: 'Craig', lastName: '', roleId: 'grounds' }
  ];
  const DEMO_PIN = '1234';
  const ORDER = ['gm', 'proshop', 'dining', 'cart', 'grounds'];
  const L = { F: 'full', V: 'view', H: 'hidden', O: 'own', P: 'pin' };
  function row(s) { const out = {}; s.split(' ').forEach(function (c, i) { out[ORDER[i]] = L[c]; }); return out; }

  /* Columns: GM, Pro shop, Dining room, Beverage cart, Grounds */
  const DEFAULTS = {
    pages: {
      dashboard: row('F V V H V'),
      teesheet: row('F F V V V'), ballot: row('F F V V V'),
      lessons: row('F F V H H'), events: row('F F V H H'), outings: row('F F V H H'),
      proshop: row('F F H H H'), giftcards: row('F F F H H'),
      dining: row('F H F H H'), takeout: row('F H F H H'), kitchen: row('F H F H H'),
      functions: row('F H F H H'),
      cart: row('F V V F H'),
      course: row('F V H H F'),
      members: row('F F F V H'),
      billing: row('F H H H H'), accounting: row('F H H H H'), communications: row('F H H H H'),
      reports: row('F H H H H'), costs: row('F H H H H'),
      feedback: row('F V V H H'),
      staff: row('F H H H H'),
      settings: row('F H H H H')
    },
    fields: {
      contact: row('F V V V H'),
      charging: row('F V V V H'),
      balance: row('F H H H H'),
      spending: row('F O O O H'),
      notes: row('F V F V H')
    },
    actions: {
      lateCharge: row('F P P P H')
    }
  };
  const FIELDS = [
    { id: 'contact', label: 'Contact details, family, handicap', levels: ['full', 'view', 'hidden'] },
    { id: 'charging', label: 'Can they charge to their account?', levels: ['full', 'view', 'hidden'] },
    { id: 'balance', label: 'Balance and statements', levels: ['full', 'view', 'hidden'] },
    { id: 'spending', label: 'What they spend', levels: ['full', 'own', 'view', 'hidden'] },
    { id: 'notes', label: 'Dietary preferences and notes', levels: ['full', 'view', 'hidden'] }
  ];
  const ACTIONS = [{ id: 'lateCharge', label: 'Let a late account charge today', levels: ['full', 'pin', 'hidden'] }];
  const PAGE_LEVELS = ['full', 'view', 'hidden'];
  /* "Own area": the department whose spending each role sees (Club.clientStats department names). */
  const OWN = { proshop: { dept: ['Pro Shop'], label: 'Pro shop' }, dining: { dept: ['Dining', 'Takeout'], label: 'Dining' }, cart: { dept: ['Beverage cart'], label: 'Cart' } };
  /* Short notes under a few page names in the table */
  const NOTES = { giftcards: 'Selling, redeeming and looking up cards', kitchen: 'Takeout and cart food orders', accounting: 'Not in the menu; daily close', costs: 'Not in the menu; part of Reports' };

  function roleOf(id) { return ROLES.find(function (r) { return r.id === id; }) || ROLES[0]; }
  function personOf(id) { return STAFF.find(function (p) { return p.id === id; }) || null; }
  function nameOf(p) { return ((p.firstName || '') + ' ' + (p.lastName || '')).trim(); }

  /* ---------------- Current user ---------------- */
  const KEY = 'stboniface.staff.user';
  let me = STAFF[0];
  try { const saved = personOf(localStorage.getItem(KEY)); if (saved) me = saved; } catch (e) { /* storage blocked: the GM */ }
  /* Club.user (js/core/club.js) is shared by every staff page for "who did this"; keep the same object, refilled. */
  function fillUser() {
    Club.user = Club.user || {};
    Object.assign(Club.user, { firstName: me.firstName, lastName: me.lastName, role: roleOf(me.roleId).label, roleId: me.roleId, staffId: me.id });
  }
  fillUser();

  /* ---------------- Rules ---------------- */
  function stored() { const o = S.getObj('staffRoles', null); return o && typeof o === 'object' ? o : {}; }
  function lookup(group, key, roleId) {
    const st = stored()[group], s = st && st[key] && st[key][roleId];
    if (s) return s;
    const d = DEFAULTS[group] && DEFAULTS[group][key];
    if (d && d[roleId]) return d[roleId];
    return roleId === 'gm' ? 'full' : 'hidden';
  }
  function level(id, roleId) {
    roleId = roleId || me.roleId;
    if (id === 'settings' && roleId === 'gm') return 'full';   /* the GM can always change the roles back */
    return lookup('pages', id, roleId);
  }
  function can(id, roleId) { return level(id, roleId) !== 'hidden'; }
  function field(name, roleId) { return lookup('fields', name, roleId || me.roleId); }
  function action(name, roleId) { return lookup('actions', name, roleId || me.roleId); }
  function rules() {
    const out = { pages: {}, fields: {}, actions: {} };
    (Club.modules || []).forEach(function (m) { out.pages[m.id] = {}; ROLES.forEach(function (r) { out.pages[m.id][r.id] = level(m.id, r.id); }); });
    FIELDS.forEach(function (f) { out.fields[f.id] = {}; ROLES.forEach(function (r) { out.fields[f.id][r.id] = field(f.id, r.id); }); });
    ACTIONS.forEach(function (a) { out.actions[a.id] = {}; ROLES.forEach(function (r) { out.actions[a.id][r.id] = action(a.id, r.id); }); });
    return out;
  }
  function home(roleId) {
    const mods = (Club.modules || []).filter(function (m) { return m.nav !== false; }).slice().sort(function (a, b) {
      const sa = SECTION_ORDER.indexOf(a.section || 'Overview'), sb = SECTION_ORDER.indexOf(b.section || 'Overview');
      return (sa - sb) || (a.order - b.order);
    });
    const first = mods.find(function (m) { return can(m.id, roleId); });
    return first ? first.id : 'dashboard';
  }
  const SECTION_ORDER = ['Overview', 'Golf', 'Membership', 'Hospitality', 'Course', 'Administration'];

  const WORD = { full: 'Full', view: 'See only', own: 'Own area', hidden: 'Hidden', pin: 'With GM PIN' };
  function word(lv, roleId, group, key) {
    if (lv === 'own' && OWN[roleId]) return OWN[roleId].label + ' only';
    if (lv === 'own') return 'Own area';
    return WORD[lv] || lv;
  }
  function labelFor(group, key) {
    if (group === 'fields') return (FIELDS.find(function (f) { return f.id === key; }) || {}).label || key;
    if (group === 'actions') return (ACTIONS.find(function (a) { return a.id === key; }) || {}).label || key;
    const m = (Club.modules || []).find(function (x) { return x.id === key; });
    return m ? m.label : key;
  }

  /** Change one box (GM only), with Undo. */
  function set(group, key, roleId, lv) {
    if (me.roleId !== 'gm') { ui.toast('Only the GM can change staff roles.', 'bad'); return false; }
    if (group === 'pages' && key === 'settings' && roleId === 'gm') { ui.toast('The GM always keeps Settings, so roles can be changed back.', 'bad'); return false; }
    const was = group === 'pages' ? level(key, roleId) : lookup(group, key, roleId);
    if (was === lv) return false;
    const next = JSON.parse(JSON.stringify(stored()));
    next[group] = next[group] || {}; next[group][key] = Object.assign({}, next[group][key] || {}); next[group][key][roleId] = lv;
    const what = labelFor(group, key) + ' for ' + roleOf(roleId).label + ': ' + word(was, roleId) + ' to ' + word(lv, roleId);
    Club.undo.run(function () { S.setObj('staffRoles', next); }, {
      message: what, undone: labelFor(group, key) + ' for ' + roleOf(roleId).label + ' is back to ' + word(was, roleId),
      after: function () { log({ kind: 'roles', what: 'Undid a role change: ' + what }); }
    });
    log({ kind: 'roles', what: 'Changed ' + what });
    return true;
  }
  function reset() {
    if (me.roleId !== 'gm') { ui.toast('Only the GM can change staff roles.', 'bad'); return; }
    if (!Object.keys(stored()).length) { ui.toast('The roles already match the suggested starting point.'); return; }
    Club.undo.run(function () { S.setObj('staffRoles', {}); }, {
      message: 'Staff roles reset to the suggested starting point', undone: 'Your role changes are back',
      after: function () { log({ kind: 'roles', what: 'Undid the reset of staff roles' }); }
    });
    log({ kind: 'roles', what: 'Reset staff roles to the suggested starting point' });
  }

  /* ---------------- Activity log ---------------- */
  const LOG = 'activityLog', LOG_MAX = 1000;
  function log(e) {
    const entry = { at: new Date().toISOString(), userId: me.id, userName: nameOf(me), roleId: me.roleId, roleLabel: roleOf(me.roleId).label,
      what: String(e.what || ''), kind: e.kind || 'change', memberId: e.memberId || null,
      memberName: e.memberId ? (Club.members && Club.members.name ? Club.members.name(e.memberId) : '') : (e.memberName || null) };
    if (e.as) Object.assign(entry, { userId: e.as.id, userName: nameOf(e.as), roleId: e.as.roleId, roleLabel: roleOf(e.as.roleId).label });
    /* After the current action has finished, so Club.undo never records (or takes back) the log entry. */
    const write = function () {
      try {
        S.insert(LOG, Object.assign({ id: S.uid('act') }, entry));
        const all = S.all(LOG); if (all.length > LOG_MAX + 50) S.replace(LOG, all.slice(-LOG_MAX));
      } catch (err) { console.warn('Activity log not written', err); }
    };
    if (window.queueMicrotask) queueMicrotask(write); else Promise.resolve().then(write);
    return entry;
  }
  /* Opening the same thing again within ten minutes is one entry, so redraws do not flood the log. */
  const recent = {};
  function logOpen(what, memberId) {
    const k = me.id + '|' + what + '|' + memberId, now = Date.now();
    if (recent[k] && now - recent[k] < 10 * 60 * 1000) return;
    recent[k] = now;
    log({ kind: 'open', what: what, memberId: memberId });
  }

  /* ---------------- Switch user (demo) ---------------- */
  function switchTo(id, opts) {
    const p = personOf(id); if (!p || p.id === me.id) return false;
    const prev = me;
    log({ kind: 'switch', what: 'Switched user to ' + nameOf(p) + ' (' + roleOf(p.roleId).label + ')', as: prev });
    me = p; fillUser();
    try { localStorage.setItem(KEY, p.id); } catch (e) { /* storage blocked: this tab only */ }
    window.dispatchEvent(new CustomEvent('club:user', { detail: { from: prev.id, to: p.id } }));
    if (!(opts && opts.quiet)) {
      ui.toast('Now ' + nameOf(p) + ', ' + roleOf(p.roleId).label, null, { action: { label: 'Undo', onClick: function () { switchTo(prev.id, { quiet: true }); ui.toast('Back to ' + nameOf(prev) + ', ' + roleOf(prev.roleId).label); } } });
    }
    return true;
  }
  /* Another tab switched user: follow it, so all tabs of this browser show the same person. */
  window.addEventListener('storage', function (e) {
    if (e.key !== KEY) return;
    const p = personOf(e.newValue) || STAFF[0];
    if (p.id === me.id) return;
    const prev = me; me = p; fillUser();
    window.dispatchEvent(new CustomEvent('club:user', { detail: { from: prev.id, to: p.id } }));
  });

  /* ---------------- GM PIN ---------------- */
  function pinOk(pin) { return String(pin || '').trim() === DEMO_PIN; }
  /** opts: { title, text, confirmLabel, memberId, what (for the log, e.g. 'let a late account charge today'), action }.
      The GM (or a role with the action on 'full') approves directly; a role on 'pin' enters the GM PIN; 'hidden' is
      refused. onApproved({ pin: bool }) runs once approved. */
  function requirePin(opts, onApproved, onCancel) {
    opts = opts || {};
    const lv = opts.action ? action(opts.action) : (me.roleId === 'gm' ? 'full' : 'pin');
    if (me.roleId === 'gm' || lv === 'full') { onApproved({ pin: false }); return; }
    if (lv === 'hidden') { ui.toast('Only the GM can ' + (opts.what || 'do this') + '.', 'bad'); if (onCancel) onCancel(); return; }
    log({ kind: 'pin', what: 'Asked the GM to ' + (opts.what || 'approve an exception'), memberId: opts.memberId });
    let done = false, tries = 0;
    const body = '<div class="rl-pin" data-role-ok>' +
      (opts.text ? '<p class="rl-pin-why">' + esc(opts.text) + '</p>' : '') +
      '<label class="rl-pin-label" for="rl-pin-in">GM PIN</label>' +
      '<div class="rl-pin-boxes"><input id="rl-pin-in" class="rl-pin-in" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="one-time-code" aria-describedby="rl-pin-demo rl-pin-err">' +
      '<span class="rl-pin-box" aria-hidden="true"></span><span class="rl-pin-box" aria-hidden="true"></span><span class="rl-pin-box" aria-hidden="true"></span><span class="rl-pin-box" aria-hidden="true"></span></div>' +
      '<p class="rl-pin-err" id="rl-pin-err" role="alert"></p>' +
      '<p class="rl-pin-demo" id="rl-pin-demo">Demo PIN: 1234. In the real system only the GM knows it.</p></div>';
    const m = ui.modal({ title: opts.title || 'GM approval needed', body: body, actions: [
      { label: 'Cancel', kind: 'ghost' },
      { label: opts.confirmLabel || 'Approve', kind: 'primary', icon: 'check', onClick: function () { return check(); } }
    ], onClose: function () { if (!done && onCancel) onCancel(); } });
    if (m.duplicate) return;
    m.el.setAttribute('data-role-ok', '');
    m.el.classList.add('rl-pin-modal');
    const inp = ui.$('.rl-pin-in', m.el), boxes = ui.$$('.rl-pin-box', m.el), err = ui.$('.rl-pin-err', m.el);
    function paint() {
      const v = inp.value.replace(/\D/g, '').slice(0, 4); if (v !== inp.value) inp.value = v;
      boxes.forEach(function (b, i) { b.textContent = i < v.length ? '•' : ''; b.classList.toggle('is-on', i === Math.min(v.length, 3) && document.activeElement === inp); });
    }
    function check() {
      const v = inp.value;
      if (v.length < 4) { err.textContent = 'Enter the four-digit GM PIN.'; inp.focus(); return false; }
      if (!pinOk(v)) {
        tries++;
        err.textContent = 'That PIN is not right. Try again' + (tries >= 3 ? ', or ask the GM to come over.' : '.');
        log({ kind: 'pin', what: 'Wrong GM PIN entered to ' + (opts.what || 'approve an exception'), memberId: opts.memberId });
        const wrap = ui.$('.rl-pin-boxes', m.el); wrap.classList.remove('shake'); void wrap.offsetWidth; wrap.classList.add('shake');
        inp.value = ''; paint(); inp.focus(); return false;
      }
      done = true;
      log({ kind: 'pin', what: 'GM PIN approved: ' + (opts.what || 'an exception'), memberId: opts.memberId });
      setTimeout(function () { onApproved({ pin: true }); }, 0);
      return true;
    }
    inp.addEventListener('input', function () { err.textContent = ''; paint(); });
    inp.addEventListener('focus', paint); inp.addEventListener('blur', paint);
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (check()) m.close(); } });
    setTimeout(function () { inp.focus(); paint(); }, 30);
  }

  /* ---------------- View only (a page on 'view') ----------------
     body.role-view makes every control that changes something inert inside the page, its dialogs and sheets.
     Allowed: navigation (links, data-href rows, back), tabs, filters (segmented controls, toolbar dropdowns and date
     pickers on the page, day and step arrows), search, accordions, drill-down tiles and closing dialogs. A control can
     opt in with data-role-ok (also on an ancestor). Blocked controls are marked .role-ro (dimmed) and a click on one
     says why. */
  let viewMod = null;
  function applyView(moduleId) {
    viewMod = moduleId && level(moduleId) === 'view' ? moduleId : null;
    document.body.classList.toggle('role-view', !!viewMod);
    if (!viewMod) ui.$$('.role-ro').forEach(function (n) { n.classList.remove('role-ro'); if (n.dataset.roleRo === 'ro') { n.readOnly = false; delete n.dataset.roleRo; } });
    else markSoon();
  }
  const SCOPE = '#view, .overlay, .ps-sheet, .pk-bar';
  const CONTROL = 'button, [role=button], [role=radio], [role=checkbox], [role=switch], input, textarea, select, label, [data-action], [contenteditable=""], [contenteditable=true], [draggable=true]';
  /* data-action names that only move around or open something to read (a dialog it opens is checked in turn) */
  const NAV_ACTIONS = /^(go|back|prev|next|today|day|day-today|this-week|more|clear|cel-all|apps|open|app-open|lesson|roster|cxl|print|print-rs|letter|dept|close|wo-filter|jump-ticket|vfs-low|vfs-done|vfs-com|[a-z]+-(all|more|filter))$/;
  const SAFE_TEXT = /^(cancel|close|done|back|not now|today|show more|show all|show fewer|show less|show \d+ more|view|details|view details|print)$/i;
  const SAFE_LABEL = /\b(previous|next|close|today|back|show|expand|collapse|zoom)\b/i;
  function allowed(c) {
    if (c.closest('[data-role-ok]')) return true;
    const inPage = !!c.closest('#view');
    if (c.matches('a[href]:not([data-action]), [data-href], [role=tab], .tab, .tabs button, .segmented button, input[type=search], .pk-acc-head, [data-drill], [data-step], [data-cart], .mem-tier, [data-action=close], .ps-x, .modal-head .btn')) return true;
    if (c.dataset && c.dataset.action && NAV_ACTIONS.test(c.dataset.action)) return true;
    /* filters and pickers of what to look at on the page: dropdowns, dates, toggles, a hole on the course map, an event */
    if (inPage && c.matches('select, .cs-btn, .dp-field, input[type=date], [aria-pressed], button[data-date], [role=radio], [data-hole], [data-ev], input.fn-closed, label.check:has(input.fn-closed)')) return true;
    if (c.tagName === 'LABEL' && c.querySelector('input[type=search]')) return true;
    const label = c.getAttribute('aria-label') || c.getAttribute('title') || '';
    if (label && SAFE_LABEL.test(label) && !/\b(save|delete|remove|add|book|charge|pay)\b/i.test(label)) return true;
    const txt = (c.textContent || '').trim();
    if (c.matches('button, [role=button]') && txt && txt.length < 30 && SAFE_TEXT.test(txt)) return true;
    return false;
  }
  function blocked(target) {
    if (!viewMod || !target || !target.closest) return null;
    if (!target.closest(SCOPE)) return null;
    const c = target.closest(CONTROL);
    if (!c || !c.closest(SCOPE)) return null;
    return allowed(c) ? null : c;
  }
  let lastWarn = 0;
  function warn() {
    if (Date.now() - lastWarn < 2500) return; lastWarn = Date.now();
    ui.toast('View only for ' + roleOf(me.roleId).label + '. The GM can change this in Settings, Staff roles.', 'bad');
  }
  ['click', 'dblclick', 'submit', 'dragstart'].forEach(function (t) {
    window.addEventListener(t, function (e) {
      const c = blocked(e.target); if (!c) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (t === 'click' || t === 'submit') warn();
    }, true);
  });
  ['pointerdown', 'mousedown', 'touchstart'].forEach(function (t) {
    window.addEventListener(t, function (e) {
      const c = blocked(e.target); if (!c) return;
      if (c.matches('[draggable=true], [data-drag], .drag-handle')) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, { capture: true, passive: false });
  });
  /* Typing: fields that are not search or filters become read-only as they are focused. */
  window.addEventListener('focusin', function (e) {
    const c = blocked(e.target);
    if (c && /^(INPUT|TEXTAREA)$/.test(c.tagName) && !c.readOnly) { c.readOnly = true; c.dataset.roleRo = 'ro'; }
  }, true);
  window.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const c = blocked(e.target); if (!c || /^(INPUT|TEXTAREA)$/.test(c.tagName) && e.key === ' ') return;
    e.preventDefault(); e.stopImmediatePropagation(); warn();
  }, true);
  window.addEventListener('change', function (e) { const c = blocked(e.target); if (c) e.stopImmediatePropagation(); }, true);
  /* Dim what is blocked, so people can see what they may use. */
  let markT = 0;
  function mark() {
    markT = 0; if (!viewMod) return;
    ui.$$(SCOPE).forEach(function (root) {
      ui.$$(CONTROL, root).forEach(function (c) {
        if (c.matches('input[type=hidden], .cs-native')) return;
        const ro = !allowed(c) && !(c.tagName === 'LABEL' && !c.querySelector('input, select, textarea') && !c.closest('[data-action]'));
        c.classList.toggle('role-ro', ro);
        if (ro) c.setAttribute('aria-disabled', 'true'); else if (c.classList.contains('role-ro')) c.removeAttribute('aria-disabled');
      });
    });
  }
  function markSoon() { if (!markT) markT = requestAnimationFrame(mark); }
  new MutationObserver(function () { if (viewMod) markSoon(); }).observe(document.documentElement, { childList: true, subtree: true });

  Club.roles = {
    ROLES: ROLES, STAFF: STAFF, FIELDS: FIELDS, ACTIONS: ACTIONS, PAGE_LEVELS: PAGE_LEVELS, DEFAULTS: DEFAULTS, OWN: OWN, NOTES: NOTES, DEMO_PIN: DEMO_PIN,
    can: can, level: level, field: field, action: action, rules: rules, home: home, set: set, reset: reset, word: word, labelFor: labelFor,
    user: function () { return me; }, role: function () { return roleOf(me.roleId); }, roleOf: roleOf, personOf: personOf, nameOf: nameOf,
    isGM: function () { return me.roleId === 'gm'; }, switchTo: switchTo,
    pinOk: pinOk, requirePin: requirePin, log: log, logOpen: logOpen, applyView: applyView, viewOnly: function () { return !!viewMod; },
    ownDepts: function (roleId) { const o = OWN[roleId || me.roleId]; return o ? o.dept.slice() : []; },
    ownLabel: function (roleId) { const o = OWN[roleId || me.roleId]; return o ? o.label : ''; }
  };
})();
