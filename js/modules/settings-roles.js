/* Settings > Staff roles and Settings > Activity log (staff site, English only).
   Staff roles: the table of who can see what (Club.roles, js/core/roles.js), one row per page plus the parts of a
   member's page and the things that need the GM's PIN. Each box is a pill; clicking it picks Full, See only, Own area
   or Hidden (what the row allows). Changes apply straight away, offer Undo and are logged. Only the GM changes boxes.
   Activity log: who looked at a member's balance, statements or spending, who changed member info, GM PIN requests and
   approvals, role changes and user switches; filters by person and by member; rows with a member open their page.
   settings.js draws these as its "Staff roles" and "Activity log" tabs through Club.rolesAdmin. */
(function () {
  'use strict';
  if (!window.Club || !Club.roles) return;
  const R = Club.roles, S = Club.store, U = Club.ui, esc = U.esc;
  const SECTIONS = ['Overview', 'Golf', 'Membership', 'Hospitality', 'Course', 'Administration'];

  function pages() {
    return (Club.modules || []).slice().sort(function (a, b) {
      const sa = SECTIONS.indexOf(a.section || 'Overview'), sb = SECTIONS.indexOf(b.section || 'Overview');
      return ((sa < 0 ? 99 : sa) - (sb < 0 ? 99 : sb)) || (a.order - b.order);
    });
  }
  function pill(group, key, roleId, lv, editable) {
    const locked = group === 'pages' && key === 'settings' && roleId === 'gm';
    const txt = R.word(lv, roleId);
    const label = R.labelFor(group, key) + ', ' + R.roleOf(roleId).label + ': ' + txt;
    if (!editable || locked) return '<span class="rl-p rl-' + lv + (locked ? ' is-locked' : '') + '"' + (locked ? ' title="The GM always keeps Settings, so roles can be changed back"' : '') + '>' + esc(txt) + '</span>';
    return '<button type="button" class="rl-p rl-' + lv + '" data-g="' + group + '" data-k="' + esc(key) + '" data-r="' + roleId + '" aria-haspopup="menu" aria-label="' + esc(label + '. Change') + '">' + esc(txt) + '</button>';
  }

  /* ---------------- Staff roles ---------------- */
  function tab(panel) {
    let pick = null;
    function closePick(refocus) {
      if (!pick) return;
      const p = pick; pick = null; p.el.remove();
      document.removeEventListener('pointerdown', p.outside, true); window.removeEventListener('resize', p.closeIt); window.removeEventListener('scroll', p.closeIt, true);
      if (refocus && p.btn && document.contains(p.btn)) p.btn.focus({ preventScroll: true });
    }
    function draw() {
      closePick();
      const gm = R.isGM(), rules = R.rules();
      const head = '<tr><th scope="col">Page or information</th>' + R.ROLES.map(function (r) { return '<th scope="col">' + esc(r.label) + '</th>'; }).join('') + '</tr>';
      const rowHtml = function (group, key, label, note, levels) {
        return '<tr><th scope="row">' + esc(label) + (note ? '<small>' + esc(note) + '</small>' : '') + '</th>' + R.ROLES.map(function (r) {
          return '<td>' + pill(group, key, r.id, rules[group][key][r.id], gm) + '</td>';
        }).join('') + '</tr>';
      };
      let body = '<tr class="rl-grp"><td colspan="6">Pages</td></tr>' + pages().map(function (m) {
        return rowHtml('pages', m.id, m.label, R.NOTES[m.id] || (m.nav === false ? 'Not in the menu' : ''));
      }).join('');
      body += '<tr class="rl-grp"><td colspan="6">On a member’s page</td></tr>' + R.FIELDS.map(function (f) { return rowHtml('fields', f.id, f.label); }).join('');
      body += '<tr class="rl-grp"><td colspan="6">Needs the GM’s PIN</td></tr>' + R.ACTIONS.map(function (a) { return rowHtml('actions', a.id, a.label, 'Demo PIN: ' + R.DEMO_PIN); }).join('');
      panel.innerHTML = '<div class="rl-wrap">' +
        '<div class="rl-intro"><p>Who can see and do what. Changes apply straight away, and each one can be undone from its message. Every change is kept in the Activity log.</p>' +
        (gm ? U.btn('Reset to suggested', { icon: 'refresh', action: 'rl-reset' }) : '') + '</div>' +
        (gm ? '' : '<p class="rl-readonly">Only the GM can change staff roles.</p>') +
        '<div class="rl-legend"><span><span class="rl-p rl-full">Full</span> see and change</span><span><span class="rl-p rl-view">See only</span> look, no changes</span>' +
        '<span><span class="rl-p rl-own">Own area</span> only their department</span><span><span class="rl-p rl-hidden">Hidden</span> not in their menu</span></div>' +
        '<div class="rl-card"><table class="rl-tbl"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div></div>';
    }
    function openPick(btn) {
      const g = btn.dataset.g, k = btn.dataset.k, r = btn.dataset.r;
      if (pick && pick.btn === btn) { closePick(true); return; }
      closePick();
      const levels = g === 'pages' ? R.PAGE_LEVELS : ((g === 'fields' ? R.FIELDS : R.ACTIONS).find(function (x) { return x.id === k; }) || {}).levels || R.PAGE_LEVELS;
      const cur = R.rules()[g][k][r];
      const el = U.el('<div class="rl-pick" role="menu" aria-label="' + esc(R.labelFor(g, k) + ' for ' + R.roleOf(r).label) + '">' + levels.map(function (lv) {
        return '<button type="button" role="menuitemradio" aria-checked="' + (lv === cur) + '" data-lv="' + lv + '"><span class="rl-pick-sw rl-' + lv + '"></span>' + esc(R.word(lv, r)) + '</button>';
      }).join('') + '</div>');
      document.body.appendChild(el);
      const b = btn.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
      let left = Math.min(Math.max(8, b.left + b.width / 2 - w / 2), window.innerWidth - w - 8);
      let top = b.bottom + 6; if (top + h > window.innerHeight - 8) top = Math.max(8, b.top - h - 6);
      el.style.left = left + 'px'; el.style.top = top + 'px';
      btn.setAttribute('aria-expanded', 'true');
      const p = { el: el, btn: btn };
      p.outside = function (e) { if (!el.contains(e.target) && e.target !== btn && !btn.contains(e.target)) closePick(false); };
      p.closeIt = function () { closePick(false); };
      document.addEventListener('pointerdown', p.outside, true); window.addEventListener('resize', p.closeIt); window.addEventListener('scroll', p.closeIt, true);
      pick = p;
      el.addEventListener('click', function (e) {
        const o = e.target.closest('[data-lv]'); if (!o) return;
        closePick(false);
        R.set(g, k, r, o.dataset.lv);   /* redraws through the $staffRoles subscription */
        const again = U.$('[data-g="' + g + '"][data-k="' + k + '"][data-r="' + r + '"]', panel); if (again) again.focus({ preventScroll: true });
      });
      el.addEventListener('keydown', function (e) {
        const items = U.$$('[data-lv]', el), i = items.indexOf(document.activeElement);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
        if (e.key === 'Escape') { e.preventDefault(); closePick(true); }
        if (e.key === 'Tab') closePick(false);
      });
      const on = U.$('[aria-checked="true"]', el) || U.$('[data-lv]', el); if (on) on.focus({ preventScroll: true });
    }
    draw();
    U.on(panel, 'click', 'button.rl-p', function (e, b) { openPick(b); });
    U.on(panel, 'click', '[data-action=rl-reset]', function () { R.reset(); });
    const unsub = S.subscribe('$staffRoles', function () { if (document.contains(panel)) draw(); });
    return function () { closePick(); unsub(); };
  }

  /* ---------------- Activity log ---------------- */
  function when(iso) {
    const d = new Date(iso); if (isNaN(d)) return '';
    const day = Club.store.iso(d), t = Club.date.today();
    const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    if (day === t) return 'Today ' + time;
    if (day === Club.date.addDays(t, -1)) return 'Yesterday ' + time;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: day.slice(0, 4) === t.slice(0, 4) ? undefined : 'numeric' }) + ', ' + time;
  }
  const KIND = { open: 'Opened', change: 'Changed', pin: 'GM PIN', roles: 'Roles', switch: 'Switch' };
  function logTab(panel) {
    const f = { who: '', member: '', limit: 50 };
    function draw() {
      const all = S.all('activityLog').slice().reverse();
      const people = {}, members = {};
      all.forEach(function (e) { people[e.userId] = e.userName + ' · ' + e.roleLabel; if (e.memberId) members[e.memberId] = e.memberName || Club.members.name(e.memberId); });
      R.STAFF.forEach(function (p) { if (!people[p.id]) people[p.id] = R.nameOf(p) + ' · ' + R.roleOf(p.roleId).label; });
      const list = all.filter(function (e) { return (!f.who || e.userId === f.who) && (!f.member || e.memberId === f.member); });
      const shown = list.slice(0, f.limit);
      const pOpts = [{ value: '', label: 'Everyone' }].concat(Object.keys(people).map(function (k) { return { value: k, label: people[k] }; }));
      const mOpts = [{ value: '', label: 'All members' }].concat(Object.keys(members).sort(function (a, b) { return members[a].localeCompare(members[b]); }).map(function (k) { return { value: k, label: members[k] }; }));
      panel.innerHTML = '<div class="rl-wrap"><div class="rl-intro"><p>Who looked at a member’s balance, statements or spending, who changed member information, GM PIN approvals, and changes to staff roles. Entries are kept in this browser for the demo.</p></div>' +
        '<div class="rl-log-tools">' +
        U.field({ label: 'Person', name: 'who', type: 'select', options: U.options(pOpts, f.who) }) +
        U.field({ label: 'Member', name: 'member', type: 'select', options: U.options(mOpts, f.member) }) +
        '<span class="rl-log-count">' + (list.length === all.length ? list.length + ' ' + (list.length === 1 ? 'entry' : 'entries') : list.length + ' of ' + all.length + ' entries') + '</span></div>' +
        '<div class="rl-card">' + (shown.length ? '<table class="rl-log"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Member</th></tr></thead><tbody>' + shown.map(function (e) {
          const link = e.memberId && S.find('members', e.memberId) && R.can('members');
          return '<tr' + (link ? ' data-href="members/' + esc(e.memberId) + '" tabindex="0"' : '') + '><td class="rl-when">' + esc(when(e.at)) + '</td><td class="rl-who">' + esc(e.userName + ' · ' + e.roleLabel) + '</td>' +
            '<td><span class="rl-kind ' + esc(e.kind) + '">' + esc(KIND[e.kind] || 'Note') + '</span>' + esc(e.what) + '</td><td class="rl-mem">' + esc(e.memberName || '') + '</td></tr>';
        }).join('') + '</tbody></table>' : U.empty({ icon: 'clock', title: f.who || f.member ? 'Nothing for these filters' : 'Nothing logged yet', text: 'Opening a member’s balance, statements or spending, changing member information, GM PIN approvals and role changes appear here.' })) +
        (list.length > shown.length ? '<div class="rl-log-more"><button type="button" class="btn" data-action="rl-more">Show ' + Math.min(50, list.length - shown.length) + ' more</button></div>' : '') + '</div></div>';
    }
    draw();
    U.on(panel, 'change', 'select[name=who], select[name=member]', function (e, s) { f[s.name] = s.value; f.limit = 50; draw(); });
    U.on(panel, 'click', '[data-action=rl-more]', function () { f.limit += 50; draw(); });
    U.on(panel, 'click', 'tr[data-href]', function (e, tr) { Club.app.go(tr.dataset.href); });
    U.on(panel, 'keydown', 'tr[data-href]', function (e, tr) { if (e.key === 'Enter') Club.app.go(tr.dataset.href); });
    let t = null;
    const unsub = S.subscribe('activityLog', function () { clearTimeout(t); t = setTimeout(function () { if (document.contains(panel) && !document.querySelector('.cs-pop')) draw(); }, 150); });
    return function () { clearTimeout(t); unsub(); };
  }

  Club.rolesAdmin = { tab: tab, logTab: logTab };
})();
