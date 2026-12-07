/* Portal: Notifications (#/notifications), owner-approved Dec 2 from mockups.
   One list of what is new for the member, gathered from records the portal already keeps (nothing is stored twice):
     Ballot     weekend ballot results (Club.ballot.forMember: won or missed, at drawnAt)
     Waitlist   a spot that opened for the member's waitlist (Club.waitlist, the offers Home shows)
     Friends    friend requests, requests to join the member's tee times, league invites, unread messages (Portal.friends)
     Club       club notices, with the audience rules of The club > News (Portal.clubNews)
     Account    statements issued, payments received, the F&B credit running low (statements, payments, Club.billing.fnb)
     Reminder   the 24 hours before a tee time, lesson or event the member has
     Takeout    the member's takeout order is being made / is ready for pickup, with the kitchen's latest note as the
                second line; a note sent while the order was still new gets its own row (Club.takeout, Dec 7)
     Cart       the beverage cart is on its way to the member's hole, the cart order was delivered, a note from the
                cart or the kitchen (Club.cart, Dec 7)
   Only the last 30 days are shown. Unread club notices are pinned in "From the club" above the dated groups.

   Read state: collection 'portalNotifRead', one doc per member { memberId, read: { id: ISO }, allReadAt }. An item is
   read when it has a read mark, when its time is not after allReadAt, or when it was read where it lives (a notice
   opened in Club news, a ballot result closed on Tee times). Opening a row marks it read, then follows its link.

   The count (unread items) shows on the header avatar, the account menu's Notifications item and the More page row;
   it is repainted on any store change and on every page change. Portal.notifications = { list, count, paint }.
   Styles: css/portal/notifications.css (nf-). French: the "Notifications (Dec 2)" block in js/i18n/fr-portal.js. */
(function () {
  const S = Club.store, ui = Club.ui, esc = ui.esc, fmt = Club.fmt;
  const COLL = 'portalNotifRead';
  const DAYS = 30, DAY = 86400000;
  const FILTERS = [['', 'All'], ['club', 'Club'], ['golf', 'Golf'], ['friends', 'Friends'], ['account', 'Account']];

  function today() { return Club.date.today(); }
  function ms(iso) { const t = new Date(iso).getTime(); return isFinite(t) ? t : NaN; }
  /** Local date ('YYYY-MM-DD') and time ('HH:MM') -> ISO */
  function isoAt(date, time) {
    const p = String(date).split('-'), q = String(time || '00:00').split(':');
    return new Date(+p[0], +p[1] - 1, +p[2], +q[0] || 0, +q[1] || 0).toISOString();
  }
  /** "Thu Dec 3, 2:45 PM" (French through Club.fmt) */
  function when(date, time) { return fmt.weekday(date) + ' ' + fmt.dateShort(date) + (time ? ', ' + fmt.time(time) : ''); }
  function niceList(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  function preview(t, n) { t = String(t || '').replace(/\s+/g, ' ').trim(); n = n || 90; return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t; }
  function plainBody(body, m) {
    return String(body || '').replace(/\{first_name\}/g, m.firstName).replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*(.+?)\*/g, '$1')
      .replace(/^\s*-\s+/gm, '').replace(/^Dear [^,\n]+,\s*/i, '').replace(/^(Team|Members of the Board and committees),\s*/i, '').replace(/\s+/g, ' ').trim();
  }
  function safe(fn) { try { fn(); } catch (e) { console.error(e); } }

  /* ---------------- Sources ---------------- */
  function ballot(m, push) {
    const B = Club.ballot; if (!B) return;
    B.forMember(m.id).forEach(function (e) {
      if (!e.drawnAt || (e.status !== 'won' && e.status !== 'missed')) return;
      const seen = B.isSeen(e, m.id);
      if (e.status === 'won') {
        const tt = e.teeTimeId ? S.find('teeTimes', e.teeTimeId) : null;
        const time = e.drawnTime || (tt && tt.time) || e.time;
        const others = (tt ? tt.players : e.players || []).filter(function (p) { return p.memberId !== m.id; }).map(function (p) { return Portal.playerLabel(p, m.id); }).filter(Boolean);
        push({ id: 'ballot:' + e.id, cat: 'golf', label: 'Ballot', time: e.drawnAt, done: seen,
          text: 'You won a tee time: ' + when(e.date, time),
          parts: [((tt && tt.holes) || e.holes || 18) + ' holes', others.length ? 'with ' + niceList(others) : 'Just you'],
          go: 'View', href: '#/tee-times/ballot' });
      } else {
        push({ id: 'ballot:' + e.id, cat: 'golf', label: 'Ballot', time: e.drawnAt, done: seen,
          text: 'No tee time from the ballot: ' + when(e.date), parts: ['See the result'], go: 'View', href: '#/tee-times/ballot' });
      }
    });
  }
  function waitlist(m, push) {
    const W = Club.waitlist; if (!W) return;
    W.forPerson({ memberId: m.id }).forEach(function (e) {
      if (e.status !== 'notified' || !e.notifiedAt || !W.offerOpen(e)) return;
      push({ id: 'waitlist:' + e.id + ':' + e.offerTime, cat: 'golf', label: 'Waitlist', time: e.notifiedAt,
        text: 'A spot opened: ' + when(e.date, e.offerTime), parts: [plural(+e.players || 1, 'player'), 'From your waitlist'],
        go: 'Book', href: Portal.waitlist && Portal.waitlist.bookHref ? Portal.waitlist.bookHref(e) : '#/tee-times/mine' });
    });
  }
  function friends(m, push) {
    const F = Portal.friends; if (!F) return;
    if (F.incoming) F.incoming(m.id).forEach(function (f) {
      push({ id: 'friendreq:' + f.id, cat: 'friends', label: 'Friends', time: f.createdAt,
        text: F.nameOf(f.from) + ' sent you a friend request', parts: [], go: 'Answer', href: '#/friends/requests' });
    });
    F.joinInbox(m.id).forEach(function (r) {
      const tt = S.find('teeTimes', r.teeTimeId); if (!tt) return;
      const n = (r.party || []).length || 1;
      push({ id: 'join:' + r.id, cat: 'friends', label: 'Friends', time: r.createdAt,
        text: F.nameOf(r.requesterId) + ' wants to join your ' + when(tt.date, tt.time) + ' tee time', parts: n > 1 ? [plural(n, 'player')] : [],
        go: 'Answer', href: '#/friends/requests' });
    });
    const FL = Club.friendLeagues;
    if (FL && FL.invitesFor) FL.invitesFor(m.id).forEach(function (lg) {
      const e = FL.entry(lg, m.id); if (!e) return;
      push({ id: 'league:' + lg.id + ':' + (e.invitedAt || ''), cat: 'friends', label: 'Friends', time: e.invitedAt || lg.createdAt,
        text: (lg.createdBy && lg.createdBy !== m.id ? F.nameOf(lg.createdBy) + ' invited you to a friends league' : 'You are invited to a friends league'),
        parts: [], typed: lg.name, go: 'Answer', href: '#/friends/requests' });
    });
    if (F.convos && F.unreadFrom) F.convos(m.id).forEach(function (c) {
      /* A request to join is its own notification: its automatic message is not counted again. */
      const un = F.unreadFrom(m.id, c.other).filter(function (x) { return x.auto !== 'join-request'; })
        .sort(function (a, b) { return String(a.at).localeCompare(String(b.at)); });
      if (!un.length) return;
      const last = un[un.length - 1];
      push({ id: 'msg:' + last.id, cat: 'friends', label: 'Friends', time: last.at,
        text: un.length === 1 ? 'New message from ' + F.nameOf(c.other) : un.length + ' new messages from ' + F.nameOf(c.other),
        parts: [], typed: '“' + preview(last.body, 80) + '”', go: 'Reply', href: '#/friends/messages/' + encodeURIComponent(c.other) });
    });
  }
  function notices(m, push) {
    const N = Portal.clubNews; if (!N) return;
    N.forMember(m).forEach(function (a) {
      push({ id: 'notice:' + a.id, kind: 'notice', cat: 'club', label: 'Club', time: a.sentAt, done: N.isRead(m.id, a.id),
        text: a.title, plain: true, parts: [], typed: preview(plainBody(a.body, m), 110), go: 'Read', href: '#/club/news/' + encodeURIComponent(a.id) });
    });
  }
  function account(m, push) {
    S.all('statements').forEach(function (s) {
      if (s.memberId !== m.id || s.status === 'draft' || !s.period) return;
      const p = s.period.split('-').map(Number);
      const month = new Date(p[0], p[1] - 1, 1, 12).toLocaleDateString('en-US', { month: 'long' });
      push({ id: 'statement:' + s.id, cat: 'account', label: 'Account', time: s.createdAt || (s.issuedOn ? isoAt(s.issuedOn, '09:00') : null),
        text: 'Your ' + month + ' statement is ready: ' + fmt.money(+s.total || 0),
        parts: [s.status === 'paid' ? 'Paid' : s.status === 'overdue' ? 'Past due' : s.dueOn ? 'Due ' + fmt.dateShort(s.dueOn) : 'Issued'],
        go: 'View', href: '#/account/statement/' + encodeURIComponent(s.id) });
    });
    S.all('payments').forEach(function (p) {
      if (p.memberId !== m.id || !((+p.amount || 0) > 0) || p.reverses) return;
      const how = Club.billing && Club.billing.methodLabel ? Club.billing.methodLabel(p.method) : '';
      push({ id: 'payment:' + p.id, cat: 'account', label: 'Account', time: p.createdAt || (p.date ? isoAt(p.date, '12:00') : null),
        text: 'Payment received: ' + fmt.money(+p.amount), parts: how ? [how] : [], go: 'View', href: '#/account/receipt/' + encodeURIComponent(p.id) });
    });
    /* F&B credit running low: in season, a fifth or less of the credit left (Club.billing.fnb.state, as on My account) */
    const F = Club.billing && Club.billing.fnb;
    if (F && F.state) {
      const f = F.state(m.id);
      if (f.status === 'open' && f.assessed > 0 && f.left > 0.005 && f.left <= f.assessed * 0.2) {
        const draws = S.all('charges').filter(function (c) { return c.memberId === m.id && c.category === F.CAT && c.refId === 'fnbdraw-' + f.year; })
          .sort(function (a, b) { return String(a.createdAt || a.date).localeCompare(String(b.createdAt || b.date)); });
        const last = draws[draws.length - 1];
        if (last) push({ id: 'fnblow:' + f.year, cat: 'account', label: 'Account', time: last.createdAt || isoAt(last.date, '12:00'),
          text: 'Your F&B credit is running low: ' + fmt.money(f.left) + ' left', parts: ['Until ' + fmt.dateShort(f.end)], go: 'View', href: '#/account' });
      }
    }
  }
  /* Reminders: shown from 24 hours before the start until it starts. */
  function reminders(m, push) {
    const now = Date.now(), td = today();
    const soon = function (date, time) { const t = ms(isoAt(date, time)); return t > now && t - DAY <= now ? t : 0; };
    const dayWord = function (date) { return date === td ? 'today' : 'tomorrow'; };
    S.all('teeTimes').forEach(function (t) {
      if (!t || ['booked', 'checked-in'].indexOf(t.status) < 0 || !(t.players || []).some(function (p) { return p.memberId === m.id; })) return;
      const at = soon(t.date, t.time); if (!at) return;
      const others = (t.players || []).filter(function (p) { return p.memberId !== m.id; }).map(function (p) { return Portal.playerLabel(p, m.id); }).filter(Boolean);
      push({ id: 'remind:tt:' + t.id + ':' + t.date + t.time, cat: 'golf', label: 'Reminder', time: new Date(at - DAY).toISOString(),
        text: 'Tee time ' + dayWord(t.date) + ': ' + when(t.date, t.time), parts: [(t.holes || 18) + ' holes', others.length ? 'with ' + niceList(others) : 'Just you'],
        go: 'View', href: '#/tee-times/mine' });
    });
    S.all('lessons').forEach(function (l) {
      if (!l || l.memberId !== m.id || l.status !== 'scheduled') return;
      const at = soon(l.date, l.time); if (!at) return;
      push({ id: 'remind:lesson:' + l.id + ':' + l.date + l.time, cat: 'golf', label: 'Reminder', time: new Date(at - DAY).toISOString(),
        text: 'Lesson ' + dayWord(l.date) + ': ' + when(l.date, l.time), parts: [l.type || 'Lesson', 'with ' + Club.staff.name(l.proId)], go: 'View', href: '#/lessons' });
    });
    S.all('events').forEach(function (e) {
      if (!e || e.status !== 'published' || !(e.registrations || []).some(function (r) { return r.memberId === m.id; })) return;
      const at = soon(e.date, e.start || '00:00'); if (!at) return;
      push({ id: 'remind:event:' + e.id + ':' + e.date, cat: 'club', label: 'Reminder', time: new Date(at - DAY).toISOString(),
        text: 'Event ' + dayWord(e.date) + ': ' + e.title, parts: [when(e.date, e.start || ''), e.venue || 'The clubhouse'], go: 'View', href: '#/events/' + encodeURIComponent(e.id) });
    });
  }

  /* Takeout (Dec 7): one row per step the kitchen took (Being made, Ready for pickup), each carrying the latest note sent
     while the order was at that step. The note's time is part of the row's id, so a later note brings the row back as
     new. Notes sent before the kitchen started (or after pickup) are their own row. A step taken back by staff leaves
     no row for the undone step. */
  function takeout(m, push) {
    const T = Club.takeout; if (!T) return;
    T.forMember(m.id).forEach(function (o) {
      if (o.status === 'cancelled') return;
      const t = T.stepTimes(o), notes = o.staffNotes || [];
      const steps = [['preparing', t.preparing], ['ready', t.ready]].filter(function (x) { return x[1]; });
      const later = function (i) { return i + 1 < steps.length ? steps[i + 1][1] : (t['picked-up'] || null); };
      const used = {};
      steps.forEach(function (x, i) {
        const end = later(i);
        const inWin = notes.filter(function (n) { return n.at >= x[1] && (!end || n.at < end); });
        const n = inWin[inWin.length - 1] || null;
        inWin.forEach(function (k) { used[k.at] = 1; });
        push({ id: 'takeout:' + x[0] + ':' + o.id + (n ? ':' + n.at : ''), cat: 'club', label: 'Takeout', time: n ? n.at : x[1],
          text: 'Your takeout order ' + T.code(o) + (x[0] === 'ready' ? ' is ready for pickup' : ' is being made'),
          parts: n ? ['Note from the kitchen'] : [x[0] === 'ready' ? 'At the clubhouse' : 'Pickup ' + T.pickupText(o).replace(/^Today/, 'today')],
          typed: n ? '“' + n.text + '”' : '', go: 'View', href: '#/takeout/order/' + encodeURIComponent(o.id) });
      });
      const rest = notes.filter(function (k) { return !used[k.at]; });
      const last = rest[rest.length - 1];
      if (last) push({ id: 'takeout:note:' + o.id + ':' + last.at, cat: 'club', label: 'Takeout', time: last.at,
        text: 'Note from the kitchen about takeout order ' + T.code(o), parts: [], typed: '“' + last.text + '”', go: 'View', href: '#/takeout/order/' + encodeURIComponent(o.id) });
    });
  }
  /* Beverage cart (Dec 7): on its way to the member's hole (each time a cart heads their way), delivered, and the
     latest note from the cart or the kitchen. Cart visits read "came by" instead of "delivered". */
  function cartOrders(m, push) {
    const C = Club.cart; if (!C) return;
    const isoOf = function (v) { return typeof v === 'number' ? new Date(v).toISOString() : v; };
    S.all('cartOrders').forEach(function (d) {
      if (d.memberId !== m.id) return;
      const visit = C.isVisit(d);
      if (d.headingAt && d.status !== 'cancelled' && d.target) {
        const where = d.target === 'CH' ? 'the clubhouse' : 'hole ' + d.target;
        push({ id: 'cart:heading:' + d.id + ':' + d.headingAt, cat: 'golf', label: 'Beverage cart', time: isoOf(d.headingAt),
          text: 'The beverage cart is on its way to ' + where, parts: [d.cartName ? d.cartName + ', cart ' + d.cartId : 'Cart ' + (d.cartId || '')],
          go: 'View', href: '#/cart' });
      }
      if (d.status === 'delivered' && d.deliveredAt) {
        const items = (d.items || []).length ? C.itemsText(d.items) : '';
        push({ id: 'cart:delivered:' + d.id, cat: 'golf', label: 'Beverage cart', time: d.deliveredAt,
          text: visit ? 'The beverage cart came by' : 'Your cart order was delivered',
          parts: [items, (d.total > 0 ? fmt.money(+d.total) : '')], go: 'View', href: '#/cart' });
      }
      const n = C.latestNote ? C.latestNote(d) : null;
      if (n) push({ id: 'cart:note:' + d.id + ':' + n.at, cat: 'golf', label: 'Beverage cart', time: n.at,
        text: n.from === 'kitchen' ? 'Note from the kitchen about your cart order' : 'Note from the beverage cart', parts: [], typed: '“' + n.text + '”', go: 'View', href: '#/cart' });
    });
  }

  /* ---------------- Read state ---------------- */
  function stateOf(mid) { return S.all(COLL).find(function (d) { return d.memberId === mid; }) || null; }
  function readIn(doc, it) { return !!(it.done || (doc && doc.read && doc.read[it.id]) || (doc && doc.allReadAt && it.t <= ms(doc.allReadAt))); }
  function save(mid, patch) {
    const doc = stateOf(mid);
    if (doc) S.update(COLL, doc.id, patch); else S.insert(COLL, Object.assign({ memberId: mid, read: {}, allReadAt: null }, patch));
  }
  function markRead(mid, ids) {
    const doc = stateOf(mid), read = Object.assign({}, doc && doc.read), at = new Date().toISOString();
    let changed = false;
    ids.forEach(function (id) { if (!read[id]) { read[id] = at; changed = true; } });
    if (changed) save(mid, { read: read });
  }

  /** All notifications for a member from the last 30 days, newest first, each with t (ms) and read. */
  function list(m) {
    const out = [], now = Date.now(), from = now - DAYS * DAY, seen = {};
    const push = function (it) {
      const t = ms(it.time); if (!isFinite(t) || t > now || t < from || seen[it.id]) return;
      seen[it.id] = 1; it.t = t; out.push(it);
    };
    [ballot, waitlist, friends, notices, account, reminders, takeout, cartOrders].forEach(function (src) { safe(function () { src(m, push); }); });
    const doc = stateOf(m.id);
    out.forEach(function (it) { it.read = readIn(doc, it); });
    return out.sort(function (a, b) { return b.t - a.t; });
  }
  function count(m) { return list(m).filter(function (x) { return !x.read; }).length; }

  /* ---------------- The count on the avatar, the account menu and More ---------------- */
  function paint() {
    const m = Portal.member && Portal.member(); if (!m) return;
    let n = 0; safe(function () { n = count(m); });
    const big = n > 9 ? '9+' : String(n);
    const btn = ui.$('.p-me-btn');
    if (btn) {
      const b = ui.$('.p-me-count', btn);
      if (b) { b.textContent = big; b.hidden = !n; }
      /* In French each half goes through the dictionary (the "Account menu, …" pattern would take the whole label). */
      const t = Club.i18n ? Club.i18n.t : function (s) { return s; };
      const base = t('Account menu, ' + m.firstName + ' ' + m.lastName);
      const label = n ? base + ', ' + t(n === 1 ? '1 new notification' : n + ' new notifications') : base;
      if (btn.getAttribute('aria-label') !== label) btn.setAttribute('aria-label', label);
    }
    ui.$$('.p-me-n').forEach(function (b) { b.textContent = big; b.hidden = !n; });
    /* Written once per change of count, so French (the engine rewrites "5 new") is not undone on the next paint */
    ui.$$('.p-me-n-vh, [data-more="notifications"]').forEach(function (v) { if (v.dataset.n !== String(n)) { v.dataset.n = String(n); v.textContent = n ? n + ' new' : ''; } });
  }
  let paintT = null;
  function paintSoon() { clearTimeout(paintT); paintT = setTimeout(paint, 120); }
  S.subscribe('*', function (coll) { if (coll !== '$seeded') paintSoon(); });
  window.addEventListener('hashchange', function () { setTimeout(paint, 0); });
  document.addEventListener('DOMContentLoaded', function () { setTimeout(paint, 0); });
  /* Reminders come due with the clock: look again every minute. */
  setInterval(paint, 60000);

  /* ---------------- The page ---------------- */
  let filter = '';
  function groupOf(t) {
    const d = Club.date.iso(new Date(t)), td = today();
    if (d === td) return 'Today';
    if (d === Club.date.addDays(td, -1)) return 'Yesterday';
    if (Club.date.week(td).indexOf(d) >= 0) return 'Earlier this week';
    return 'Older';
  }
  function whenText(t) {
    const g = groupOf(t), d = Club.date.iso(new Date(t));
    return g === 'Today' || g === 'Yesterday' ? fmt.time(new Date(t)) : g === 'Earlier this week' ? fmt.weekday(d) : fmt.dateShort(d);
  }
  function metaHTML(it) {
    const bits = (it.parts || []).filter(Boolean).map(function (p) { return '<span>' + esc(p) + '</span>'; });
    if (it.typed) bits.push('<span data-i18n-skip>' + esc(it.typed) + '</span>');
    bits.push('<time datetime="' + esc(new Date(it.t).toISOString()) + '">' + esc(whenText(it.t)) + '</time>');
    return bits.join(' · ');
  }
  function rowHTML(it) {
    return '<li><a class="nf-row' + (it.read ? ' is-read' : '') + '" href="' + esc(it.href) + '" data-nf-id="' + esc(it.id) + '">' +
      '<span class="nf-dot" aria-hidden="true"></span>' +
      '<span class="nf-k">' + esc(it.label) + '</span>' +
      '<span class="nf-main">' + (it.read ? '' : '<span class="nf-vh">Unread: </span>') +
        '<span class="nf-t"' + (it.plain ? ' data-i18n-skip' : '') + '>' + esc(it.text) + '</span>' +
        '<span class="nf-s">' + metaHTML(it) + '</span></span>' +
      '<span class="nf-go">' + esc(it.go) + '</span></a></li>';
  }
  function pinHTML(it) {
    return '<li><a class="nf-pin-row" href="' + esc(it.href) + '" data-nf-id="' + esc(it.id) + '">' +
      '<span class="nf-dot" aria-hidden="true"></span>' +
      '<span class="nf-main"><span class="nf-vh">Unread: </span><span class="nf-pin-t" data-i18n-skip>' + esc(it.text) + '</span>' +
        (it.typed ? '<span class="nf-pin-p" data-i18n-skip>' + esc(it.typed) + '</span>' : '') +
        '<span class="nf-s"><time datetime="' + esc(new Date(it.t).toISOString()) + '">' + esc(whenText(it.t)) + '</time></span></span>' +
      '<span class="nf-go">' + esc(it.go) + '</span></a></li>';
  }
  function pageHTML(m) {
    const all = list(m), unread = all.filter(function (x) { return !x.read; }).length;
    const shown = all.filter(function (x) { return !filter || x.cat === filter; });
    const pinned = shown.filter(function (x) { return x.kind === 'notice' && !x.read; });
    const rest = shown.filter(function (x) { return pinned.indexOf(x) < 0; });
    const anyUnread = shown.some(function (x) { return !x.read; });
    const groups = [];
    rest.forEach(function (it) { const g = groupOf(it.t); let G = groups.find(function (x) { return x.g === g; }); if (!G) groups.push(G = { g: g, items: [] }); G.items.push(it); });
    return '<div class="nf">' +
      '<header class="nf-top"><div class="nf-head"><h1>Notifications</h1><p class="nf-sub" aria-live="polite">' + (unread ? esc(unread + ' new') : 'Nothing new') + '</p></div>' +
        '<div class="nf-acts"><button type="button" class="nf-link" data-nf="all"' + (anyUnread ? '' : ' disabled') + '>Mark all as read</button>' +
        '<a class="nf-link" href="#/profile/notifications">Settings</a></div></header>' +
      '<nav class="nf-words" aria-label="Show">' + FILTERS.map(function (f) {
        return '<button type="button" data-nf-f="' + f[0] + '" aria-pressed="' + (filter === f[0]) + '"' + (filter === f[0] ? ' class="on"' : '') + '>' + esc(f[1]) + '</button>';
      }).join('') + '</nav>' +
      (pinned.length ? '<section class="nf-pin" aria-labelledby="nf-pin-h"><h2 class="nf-day" id="nf-pin-h">From the club</h2><ul class="nf-pins">' + pinned.map(pinHTML).join('') + '</ul></section>' : '') +
      groups.map(function (G, i) {
        return '<section class="nf-group" aria-labelledby="nf-g' + i + '"><h2 class="nf-day" id="nf-g' + i + '">' + esc(G.g) + '</h2><ul class="nf-rows">' + G.items.map(rowHTML).join('') + '</ul></section>';
      }).join('') +
      (!shown.length ? '<div class="nf-empty"><p class="nf-empty-t">You’re all caught up.</p><p class="nf-empty-s">Notifications from the last 30 days appear here.</p></div>' : '') +
    '</div>';
  }
  function render(view, params, member) {
    const mid = member.id;
    const me = function () { return Portal.member() || member; };
    function draw(focusSel) {
      view.innerHTML = pageHTML(me());
      if (Club.i18n) Club.i18n.translate(view);
      if (focusSel) { const f = ui.$(focusSel, view); if (f) f.focus(); }
    }
    draw();
    ui.on(view, 'click', '[data-nf-f]', function (e, b) { filter = b.dataset.nfF; draw('[data-nf-f="' + filter + '"]'); });
    /* Opening a row: mark it read, then the link goes on to its page */
    ui.on(view, 'click', '[data-nf-id]', function (e, a) { markRead(mid, [a.dataset.nfId]); paint(); });
    ui.on(view, 'click', '[data-nf=all]', function () {
      const m = me(), shown = list(m).filter(function (x) { return !x.read && (!filter || x.cat === filter); });
      if (!shown.length) return;
      const doc = stateOf(mid), before = doc ? { read: Object.assign({}, doc.read), allReadAt: doc.allReadAt || null } : null;
      if (!filter) save(mid, { read: Object.assign({}, doc && doc.read), allReadAt: new Date().toISOString() });
      else markRead(mid, shown.map(function (x) { return x.id; }));
      draw(); paint();
      ui.toast(shown.length === 1 ? '1 notification marked as read' : shown.length + ' notifications marked as read', null, { action: { label: 'Undo', onClick: function () {
        const d = stateOf(mid);
        if (before) save(mid, before); else if (d) S.remove(COLL, d.id);
        if (view.isConnected) draw();
        paint(); ui.toast('Undone');
      } } });
    });
    /* Data changes elsewhere (another tab, a message arriving): redraw in place, keeping the filter. */
    let t = null;
    const unsub = S.subscribe('*', function (coll) {
      if (coll === '$seeded') return;
      clearTimeout(t);
      t = setTimeout(function () { if (view.isConnected && !document.body.classList.contains('ps-open')) { const y = window.scrollY; draw(); window.scrollTo(0, y); } }, 150);
    });
    return function () { clearTimeout(t); unsub(); };
  }

  S.seed(COLL, []);
  Portal.register({ id: 'notifications', label: 'Notifications', order: 98, tab: false, nav: false, render: render });
  Portal.notifications = { list: list, count: count, paint: paint, markRead: markRead };
})();
