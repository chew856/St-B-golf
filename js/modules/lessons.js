/* Lessons & Academy: the teaching schedule (a day with a column for each pro, or the week with a row for each pro),
   lesson bookings, rate card and group programs. */
(function () {
  const S = Club.store, ui = Club.ui, esc = ui.esc, fmt = Club.fmt, R = S.R;
  /* Data helpers shared with the members' portal and public site: js/shared/lessons-data.js */
  const { DAY_START, DAY_END, SPAN, DAYS, TYPE_DUR, toMin, toHM, nowMin, dayName, alignTo, overlap, rates, priceFor, programSessions } = Club.shared.lessons;
  /* Lesson packages (definitions, purchases and the rules for using one): js/shared/lessonpacks-data.js */
  const LP = Club.lessonPacks;

  const TYPES = ['Private lesson', 'Playing lesson', 'Club fitting', 'Junior clinic', 'Group clinic'];
  const DURATIONS = [30, 45, 60, 90];
  const FIT = [60, 45, 30];                                      /* lengths an open slot offers, longest first */
  const SPECIALTY = {
    /* stf_2 Steve Wood is the club's real Director of Golf: state his title only. stf_3..stf_5 are fictional demo pros. */
    stf_2: 'Leads golf operations and the CPGA professional staff at St. Boniface.',
    stf_3: 'CPGA professional. Full swing coaching on SIM teaching technology and the short game school.',
    stf_4: 'CPGA professional. Putting and wedge play; leads the ladies\u2019 clinic and simulator winter lessons.',
    stf_5: 'CPGA professional. Adult beginners, Junior Golf clinics and club fitting.'
  };
  const WEEKLY_HOURS = 30;
  /* A real calendar date as YYYY-MM-DD. The Date object rolls 2026-02-30 over to March 2, so the parts must come back unchanged. */
  function validDate(d) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return false;
    const x = fmt.toDate(d);
    return !isNaN(x) && x.getFullYear() === +d.slice(0, 4) && x.getMonth() + 1 === +d.slice(5, 7) && x.getDate() === +d.slice(8, 10);
  }
  /* The date a link asks for: #/lessons/2026-11-20 or #/lessons?date=2026-11-20 (the router passes either as the first
     parameter; the query is also read from the address in case it reaches here unparsed). Returns { date, bad }: date is
     null when the link has none, bad is the text of a date that does not exist. */
  function routeDate(params) {
    const q = /[?&]date=([^&/]*)/.exec(location.hash), p0 = String((params && params[0]) || '');
    let raw = p0 ? p0.replace(/^\?/, '').replace(/^date=/, '').split(/[?&]/)[0] : q ? q[1] : '';
    try { raw = decodeURIComponent(raw); } catch (e) { /* keep it as it is */ }
    if (!raw) return { date: null, bad: null };
    return validDate(raw) ? { date: raw, bad: null } : { date: null, bad: raw };
  }
  function range(t, dur) { return fmt.time(t) + ' to ' + fmt.time(toHM(toMin(t) + dur)); }
  function hrs(m) { const h = m / 60; return (Math.round(h * 10) / 10).toString(); }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  /* "3 lessons · 2.5 h" for a pro's day or week. The spaces inside each half do not break, so a narrow column wraps at the dot. */
  function tally(n, mins) { return (plural(n, 'lesson') + ' · ' + hrs(mins) + ' h').replace(/(\d) /g, '$1\u00A0'); }
  /* Clock time without AM or PM (the hour scale beside the grid gives that): 9:00, 12:15 */
  function clock(m) { return fmt.time(toHM(m)).replace(/ [AP]M$/, ''); }
  /* Calendar layout for one pro's day: items ({s, e} in minutes) that overlap in time (a data oddity for one pro)
     share the column's width in the fewest lanes; an item with no overlap gets the full width, and items stretch
     right into free lanes. Sets col, span and cols on each item. */
  function layoutDay(items) {
    items.sort(function (a, b) { return a.s - b.s || (b.e - b.s) - (a.e - a.s); });
    let cluster = [], end = -1;
    function place() {
      const lanes = [];
      cluster.forEach(function (it) {
        let c = lanes.findIndex(function (laneEnd) { return laneEnd <= it.s; });
        if (c < 0) { c = lanes.length; lanes.push(0); }
        lanes[c] = it.e; it.col = c;
      });
      cluster.forEach(function (it) {
        it.cols = lanes.length; it.span = 1;
        for (let c = it.col + 1; c < lanes.length; c++) {
          if (cluster.some(function (o) { return o !== it && o.col === c && o.s < it.e && it.s < o.e; })) break;
          it.span++;
        }
      });
    }
    items.forEach(function (it) {
      if (cluster.length && it.s >= end) { place(); cluster = []; end = -1; }
      cluster.push(it); end = Math.max(end, it.e);
    });
    if (cluster.length) place();
    return items;
  }

  function pros() {
    return S.all('staff').filter(function (s) { return /Golf Professional|Director of Golf/.test(s.role || '') && s.status !== 'inactive'; });
  }
  function proIndex(id) { const i = pros().findIndex(function (p) { return p.id === id; }); return i < 0 ? 0 : i % 4; }
  function proFirst(id) { const s = Club.staff.get(id); return s ? s.firstName : 'Pro'; }
  function memberName(id) { const m = Club.members.get(id); return m ? m.firstName + ' ' + m.lastName : 'Former member'; }

  /* ---------------- Who pays (Nov 10) ----------------
     A lesson is for a member (memberId) or a non-member (memberId null, guest: { name, phone, email, publicPlayerId? }).
     pays: 'account' (members only: the fee posts to the account when the lesson is completed, as before) or 'shop' (paid at
     the golf shop; always for non-members). A golf shop payment uses the tee sheet's till (Club.teeSheet.takePayment) and is
     kept on the lesson as paid: true, shopPay { id ('lsp_...'), at, by, lines, subtotal, total, discount, gift, method, rest,
     receiptId }. It makes a receipt (source 'lessons', refId the lesson, channel 'counter'); a refund makes the matching
     credit receipt (paymentId + '_r') and puts any gift card part back on the card. */
  function r2(v) { return Math.round((+v || 0) * 100) / 100; }
  function studentName(l) { return l && l.memberId ? memberName(l.memberId) : (l && l.guest && l.guest.name) || 'Non-member'; }
  function atShop(l) { return !!l && (!l.memberId || l.pays === 'shop'); }
  function staffName() { return Club.user ? (Club.user.firstName + ' ' + Club.user.lastName).trim() : 'Golf shop'; }
  function payWord(m) { return m === 'cash' ? 'cash' : m === 'gift' ? 'gift card' : 'card'; }
  function paidLine(sp) {
    if (Club.teeSheet && Club.teeSheet.payLine) return Club.teeSheet.payLine(sp);
    return 'Paid by ' + payWord(sp.method) + ' · ' + fmt.money(sp.total);
  }
  function payText(l) { return !atShop(l) ? 'Charged to the member\u2019s account' : l.paid ? 'Paid at the golf shop' : 'Pays at the golf shop'; }
  function lessonLines(l) { return [{ name: l.type + ' with ' + Club.staff.name(l.proId) + ' (' + l.duration + ' min)', qty: 1, price: r2(l.price) }]; }
  function lessonReceipt(l, sp, kind) {
    if (!Club.receipts) return null;
    const g = sp.gift && sp.gift.amount > 0 ? sp.gift : null, rest = r2(sp.rest), credit = kind === 'credit';
    const tenders = (g ? [{ method: 'gift', amount: g.amount, ref: g.id }] : []).concat(rest > 0 ? [{ method: sp.method === 'cash' ? 'cash' : 'card', amount: rest }] : []);
    const label = g ? 'Gift card ending ' + g.last4 + (rest > 0 ? ' and ' + (sp.method === 'cash' ? 'cash' : 'card') : '') : sp.method === 'cash' ? 'Cash' : 'Card';
    const pp = !l.memberId && l.guest && l.guest.publicPlayerId ? l.guest.publicPlayerId : null;
    return Club.receipts.create({
      memberId: l.memberId || null, publicPlayerId: pp, name: l.memberId || pp ? undefined : studentName(l), kind: credit ? 'credit' : 'sale',
      title: (credit ? 'Lesson refund, ' : 'Lesson, ') + fmt.dateShort(l.date), lines: sp.lines, total: sp.total,
      method: rest > 0 ? (sp.method === 'cash' ? 'cash' : 'card') : 'other', methodLabel: label,
      source: 'lessons', refId: l.id, paymentId: credit ? sp.id + '_r' : sp.id, tenders: tenders, channel: 'counter', fresh: true,
      note: (credit ? 'Refunded at the golf shop. ' : 'Paid at the golf shop. ') + l.type + ' with ' + Club.staff.name(l.proId) + ', ' + fmt.dateShort(l.date) + ' at ' + fmt.time(l.time) + '.' +
        (sp.discount && !credit ? ' Discount: ' + sp.discount.reason + '.' : '')
    });
  }
  /** Record a golf shop payment on a lesson (call inside Club.undo.track). */
  function recordPay(l, pay) {
    const sp = Object.assign({ id: S.uid('lsp'), at: new Date().toISOString(), by: staffName() }, pay);
    if (sp.gift && sp.gift.amount > 0 && Club.giftcards) Club.giftcards.redeem(sp.gift.id, sp.gift.amount, { where: 'proshop', refId: l.id, note: 'Lesson ' + fmt.dateShort(l.date) + ', ' + studentName(l), by: staffName() });
    const rc = lessonReceipt(l, sp, 'sale');
    sp.receiptId = rc ? rc.id : null;
    S.update('lessons', l.id, { paid: true, shopPay: sp });
    return sp;
  }
  /** Refund a lesson's golf shop payment (call inside Club.undo.track). Returns the amount refunded. */
  function refundPay(l) {
    const sp = l && l.shopPay; if (!l || !l.paid || !sp) return 0;
    if (sp.gift && sp.gift.amount > 0 && Club.giftcards) Club.giftcards.refund(sp.gift.id, sp.gift.amount, { where: 'proshop', refId: l.id, note: 'Lesson payment refunded, ' + studentName(l), by: staffName() });
    lessonReceipt(l, sp, 'credit');
    S.update('lessons', l.id, { paid: false, shopPay: null, refunds: (l.refunds || []).concat([{ id: sp.id, total: sp.total, at: new Date().toISOString(), by: staffName() }]) });
    return r2(sp.total);
  }
  /** Open the golf shop till for a lesson v (a saved lesson, or the form's values). */
  function takePay(v, onDone) {
    const T = Club.teeSheet && Club.teeSheet.takePayment;
    if (!T) { ui.toast('The golf shop till could not open. Reload the page and try again.', 'bad'); return; }
    T({ eyebrow: 'Lesson payment', name: studentName(v), kind: v.memberId ? 'Member, paying at the golf shop' : 'Non-member', lines: lessonLines(v), onDone: onDone });
  }

  /* ---------------- Student notes (Nov 17) ----------------
     lessonNotes on a lesson: the pro's notes from it (staff only; the members' portal and public site never show them).
     The lesson dialog shows the student's earlier notes (newest first, three, then "Show all"). */
  function sameStudent(a, b) {
    if (a.memberId || b.memberId) return !!a.memberId && a.memberId === b.memberId;
    const n = function (x) { return String((x.guest && x.guest.name) || '').trim().toLowerCase(); };
    return !!n(a) && n(a) === n(b);
  }
  function earlierNotes(l) {
    return S.where('lessons', function (x) { return x.id !== l.id && String(x.lessonNotes || '').trim() && sameStudent(x, l); })
      .sort(function (a, b) { return (b.date + b.time).localeCompare(a.date + a.time); });
  }
  function notesHTML(l) {
    const list = earlierNotes(l);
    return '<div class="field span-2 ls-lnotes"><label for="ls_lnotes">Notes from this lesson</label><textarea class="textarea" id="ls_lnotes" name="lessonNotes" maxlength="4000" placeholder="What you worked on and what to practise">' + esc(l.lessonNotes || '') + '</textarea>' +
      '<span class="field-hint ls-lock">Staff only. Members never see lesson notes.</span></div>' +
      (list.length ? '<div class="span-2 ls-earlier"><div class="ls-earlier-h">Earlier notes</div><ul class="ls-notes">' + list.map(function (x, i) {
        return '<li' + (i >= 3 ? ' hidden' : '') + '><span class="ls-note-meta">' + esc(fmt.dateShort(x.date) + ' · ' + Club.staff.name(x.proId) + ' · ' + x.type) + '</span><span class="ls-note-text">' + esc(String(x.lessonNotes).trim()) + '</span></li>';
      }).join('') + '</ul>' + (list.length > 3 ? '<button type="button" class="ls-notes-all" data-n="' + list.length + '" aria-expanded="false">Show all ' + list.length + ' notes</button>' : '') + '</div>' : '');
  }
  function wireNotes(root) {
    ui.on(root, 'click', '.ls-notes-all', function (e, b) {
      const open = b.getAttribute('aria-expanded') !== 'true';
      ui.$$('.ls-notes li', b.parentNode).forEach(function (li, i) { if (i >= 3) li.hidden = !open; });
      b.setAttribute('aria-expanded', open ? 'true' : 'false'); b.textContent = open ? 'Show fewer' : 'Show all ' + b.dataset.n + ' notes';
    });
  }

  /* ---------------- Lesson packages (Nov 17) ----------------
     Set up in the rate card, sold to a member (here, from the member page, or bought in the portal), used when booking. */
  function pkgLeft(mp) { return LP.remaining(mp) + ' of ' + mp.lessons + ' left' + (mp.expiresOn ? ', expires ' + fmt.dateShort(mp.expiresOn) : ', no expiry'); }
  function pkgBar(mp) { return '<span class="bar ls-pk-bar" aria-hidden="true"><span style="width:' + (mp.lessons ? LP.remaining(mp) / mp.lessons * 100 : 0) + '%"></span></span>'; }
  function pkgStateBadge(mp) { return LP.expired(mp) ? ui.badge('Expired', 'warn') : !LP.remaining(mp) ? ui.badge('Used up', 'plain') : ''; }
  /** Sell a package to a member: one account charge (Lessons) with a receipt, and Undo. o: { memberId, packageId, after } */
  function sellPackage(o) {
    o = o || {};
    const list = LP.defs().filter(function (p) { return p.onSale; });
    if (!list.length) { ui.toast('No lesson packages are on sale. Put one on sale in the rate card first.', 'bad'); return; }
    const pick = list.some(function (p) { return p.id === o.packageId; }) ? o.packageId : list[0].id;
    const body = '<form class="ls-form" novalidate><div class="ls-alert" role="alert" hidden></div><div class="form-grid">' +
      '<div class="field span-2"><label for="lp_mem">Member *</label><select class="select" id="lp_mem" name="memberId" required><option value="">Select a member</option>' + Club.members.options(o.memberId) + '</select></div>' +
      ui.field({ label: 'Package', name: 'packageId', type: 'select', options: ui.options(list.map(function (p) { return { value: p.id, label: p.name + ' · ' + fmt.money(p.price) }; }), pick), required: true, span2: true }) +
      '<div class="span-2 ls-sell-sum" aria-live="polite"></div></div></form>';
    const m = ui.modal({ eyebrow: 'Lesson packages', title: 'Sell to member', body: body, actions: [{ label: 'Cancel', kind: 'ghost' }, { label: 'Sell package', kind: 'primary', icon: 'check', onClick: function () {
      const form = ui.$('form', m.body), al = ui.$('.ls-alert', form); al.hidden = true;
      if (!ui.validate(form)) return false;
      const f = ui.formData(form);
      let res = null;
      const rec = Club.undo.track(function () { res = LP.sell(f.memberId, f.packageId, 'staff'); return res; });
      if (!res || res.error) { al.innerHTML = Club.icon('alert') + '<div>' + esc(res ? res.error : 'The package could not be sold.') + '</div>'; al.hidden = false; return false; }
      undoOffer(res.mp.name + ' sold to ' + memberName(f.memberId) + (res.charge ? '. ' + fmt.money(res.charge.amount) + ' posted to the account' : ''), rec, { after: o.after, undone: 'Package sale undone' });
      if (o.after) o.after();
    } }] });
    m.el.classList.add('ls-modal');
    const form = ui.$('form', m.body);
    function paint() {
      const p = LP.def(form.packageId.value), mem = form.memberId.value ? Club.members.get(form.memberId.value) : null;
      if (!p) { ui.$('.ls-sell-sum', form).innerHTML = ''; return; }
      const exp = LP.expiryFor(p.expiry, Club.date.today());
      ui.$('.ls-sell-sum', form).innerHTML = '<div class="ls-pk-sum"><strong>' + esc(p.name) + '</strong><span>' + esc(p.lessons + ' lessons · ' + LP.coversText(p.covers) + ' · ' + (exp ? 'expires ' + fmt.date(exp) : 'no expiry')) + '</span>' +
        '<span>' + esc(fmt.money(p.price) + ' is posted to ' + (mem ? mem.firstName + ' ' + mem.lastName + '’s' : 'the member’s') + ' account (Lessons), with a receipt.') + '</span></div>';
    }
    form.addEventListener('change', paint); paint();
  }
  /** A member's package: what it covers, lessons used (each opens its lesson) and the receipt. */
  function packageDetail(mpId) {
    const mp = LP.get(mpId); if (!mp) { ui.toast('That package is no longer on file.', 'bad'); return; }
    const used = (mp.used || []).map(function (id) { return S.find('lessons', id); }).filter(Boolean).sort(function (a, b) { return (b.date + b.time).localeCompare(a.date + a.time); });
    const rc = mp.chargeId ? S.where('receipts', function (r) { return r.chargeId === mp.chargeId; })[0] : null;
    const body = '<dl class="kv ls-detail"><dt>Member</dt><dd>' + esc(memberName(mp.memberId)) + '</dd><dt>Covers</dt><dd>' + esc(LP.coversText(mp.covers)) + '</dd>' +
      '<dt>Lessons</dt><dd><div class="ls-pk-left">' + pkgBar(mp) + '<span>' + esc(pkgLeft(mp)) + '</span>' + pkgStateBadge(mp) + '</div></dd>' +
      '<dt>Bought</dt><dd>' + esc(fmt.date(mp.purchasedOn || String(mp.purchasedAt).slice(0, 10)) + (mp.source === 'portal' ? ' in the members’ portal' : ' at the club')) + '</dd>' +
      '<dt>Price</dt><dd>' + esc(fmt.money(mp.price)) + (rc ? ' · <button type="button" class="ls-link" data-rc="' + esc(rc.id) + '">Receipt ' + esc(rc.no) + '</button>' : '') + '</dd></dl>' +
      (used.length ? '<div class="label-caps ls-fhead">Lessons used</div><ul class="ls-pk-used">' + used.map(function (l) {
        return '<li><a href="#/lessons/' + esc(l.date) + '/' + esc(l.id) + '" class="ls-pk-urow"><span>' + esc(fmt.dateShort(l.date) + ' · ' + fmt.time(l.time)) + '</span><span>' + esc(l.type + ' with ' + Club.staff.name(l.proId)) + '</span><span class="muted">' + esc(l.status === 'completed' ? 'Completed' : 'Booked') + '</span></a></li>';
      }).join('') + '</ul>' : '<p class="muted">No lessons used yet.</p>');
    const d = ui.modal({ eyebrow: 'Lesson package', title: mp.name, body: body, actions: [{ label: 'Close', kind: 'ghost' }] });
    ui.on(d.body, 'click', '[data-rc]', function (e, b) { if (Club.receipts) Club.receipts.open(b.dataset.rc); });
    ui.on(d.body, 'click', 'a', function () { d.close(); });
  }
  /* For the member page (js/modules/members.js) */
  Club.lessonsStaff = { sellPackage: sellPackage, packageDetail: packageDetail, pkgBar: pkgBar, pkgLeft: pkgLeft, pkgStateBadge: pkgStateBadge };

  /* ---------------- Undo (js/core/undo.js) ----------------
     Every staff action's toast offers Undo. undoOffer is Club.undo.offer plus check(), which may refuse first (a second
     guard for the rate card, saved with S.setObj). */
  const CHANGED = 'This has changed since, so it can no longer be undone here.';
  function undoOffer(msg, rec, o) {
    o = o || {};
    if (!rec || !rec.ops || !rec.ops.length) { ui.toast(msg, o.kind); return; }
    ui.toast(msg, o.kind, { action: { label: 'Undo', onClick: function () {
      const why = o.check && o.check(); if (why) { ui.toast(why, 'bad'); return; }
      const res = Club.undo.revert(rec);
      if (!res.ok) { ui.toast(res.msg, 'bad'); return; }
      try { if (o.after) o.after(res); } catch (e) { console.error(e); }
      const u = typeof o.undone === 'function' ? o.undone(res) : o.undone;
      ui.toast((u || 'Undone') + (res.credited > 0 ? '. ' + fmt.money(res.credited) + ' credited back' : ''));
    } } });
  }
  function undoRun(fn, o) { const rec = Club.undo.track(fn); const msg = typeof o.message === 'function' ? o.message(rec.result) : o.message; if (msg) undoOffer(msg, rec, o); return rec.result; }
  function objGuard(key) { const snap = JSON.stringify(S.getObj(key, null)); return function () { return JSON.stringify(S.getObj(key, null)) !== snap ? CHANGED : null; }; }
  function dayClosed() { return !!(Club.accounting && Club.accounting.isClosed && Club.accounting.isClosed(Club.date.today())); }
  function programState(p) {
    const today = Club.date.today(); const ss = programSessions(p);
    if (!ss.length) return { key: 'draft', label: 'No sessions' };
    if (today < ss[0]) return { key: 'upcoming', label: 'Starts ' + fmt.dateShort(ss[0]) };
    if (today > ss[ss.length - 1]) return { key: 'finished', label: 'Concluded ' + fmt.dateShort(ss[ss.length - 1]) };
    const wk = ss.filter(function (d) { return d <= today; }).length;
    return { key: 'running', label: 'Week ' + wk + ' of ' + ss.length };
  }
  function programOn(date, coach) {
    return S.where('programs', function (p) { return (!coach || p.coach === coach) && programSessions(p).indexOf(date) >= 0; });
  }

  /* ---------------- Module ---------------- */
  let proFilter = 'all';
  /* The schedule's view: 'day' (a column for each pro) or 'week' (a row for each pro). Remembered between visits. */
  const VIEW_KEY = 'stboniface.lessons.view';
  let schedView = 'day';
  try { if (localStorage.getItem(VIEW_KEY) === 'week') schedView = 'week'; } catch (e) { /* storage unavailable */ }
  let phonePro = null;                                           /* the pro shown in the day view on a phone (one at a time) */
  const accOpen = {};                                            /* secondary panels' open state, kept across weeks */
  let cxlOpen = false;                                           /* the week's cancelled lessons listed under the schedule */
  let nextFlash = null;                                          /* a lesson to highlight when the page is next drawn (Undo of a move) */

  Club.register({
    id: 'lessons', label: 'Lessons & Academy', icon: 'lesson', section: 'Golf', order: 20,
    badge: function () { const t = Club.date.today(); const n = S.where('lessons', function (l) { return l.date === t && l.status === 'scheduled'; }).length; return n || null; },
    search: function (q) {
      const out = [];
      S.all('programs').forEach(function (p) { if (String(p.name).toLowerCase().indexOf(q) >= 0) out.push({ label: p.name, sub: 'Academy program · ' + p.day + 's with ' + Club.staff.name(p.coach), href: 'lessons', icon: 'lesson' }); });
      const t = Club.date.today(), to = Club.date.fromToday(14);
      S.all('lessons').filter(function (l) { return l.status === 'scheduled' && l.date >= t && l.date <= to; }).sort(function (a, b) { return (a.date + a.time) < (b.date + b.time) ? -1 : 1; })
        .forEach(function (l) { if (studentName(l).toLowerCase().indexOf(q) >= 0) out.push({ label: studentName(l), sub: l.type + ' · ' + fmt.dateShort(l.date) + ' ' + fmt.time(l.time) + ' with ' + proFirst(l.proId), href: 'lessons/' + l.date, icon: 'lesson' }); });
      return out.slice(0, 6);
    },
    render: render
  });

  function render(view, params) {
    const today = Club.date.today();
    /* A link to a date that does not exist (2026-02-30, banana) opens this week and says so, never a rolled-over day. */
    const rd = routeDate(params);
    if (rd.bad) setTimeout(function () { ui.toast('There is no date ' + rd.bad + '. Showing this week.', 'bad'); }, 0);
    const anchor = rd.date || today;
    const week = Club.date.week(anchor);
    /* day: the day shown in the day view. A dated link (search results, a new booking, week arrows) opens on that day;
       with no date it is today. more: week view cells showing all their lessons ('proId|date'). */
    const state = { week: week, flash: nextFlash, day: anchor, more: {} };
    nextFlash = null;
    const P = pros();
    if (proFilter !== 'all' && !P.some(function (p) { return p.id === proFilter; })) proFilter = 'all';

    view.innerHTML =
      ui.pageHeader({
        eyebrow: 'CPGA professional staff', title: 'Lessons & Academy',
        subtitle: '<span class="ls-sub">' + esc(weekLabel(week)) + '</span> <span class="badge plain ls-rel">' + (week.indexOf(today) >= 0 ? 'This week' : (week[0] > today ? 'Upcoming' : 'Past week')) + '</span>',
        actions: ui.btn('New program', { icon: 'plus', action: 'new-program' })
      }) +
      '<div class="ls-stats"></div>' +
      '<section class="panel ls-sched-panel" data-view="' + schedView + '" data-reveal>' +
        '<div class="panel-head ls-sched-head">' +
          '<div class="ls-weeknav">' + ui.btn('', { icon: 'chevronLeft', kind: 'icon', sm: true, action: 'prev', title: 'Previous week' }) +
            ui.btn('This week', { sm: true, action: 'this-week' }) +
            ui.btn('', { icon: 'chevronRight', kind: 'icon', sm: true, action: 'next', title: 'Next week' }) + '</div>' +
          '<h2 class="ls-weektitle">Teaching schedule</h2>' +
          '<div class="ls-profilter"></div>' +
          '<div class="ls-viewsw"></div>' +
          ui.btn('Book lesson', { kind: 'primary', icon: 'plus', action: 'book' }) +
        '</div>' +
        '<div class="ls-sched"></div>' +
        '<div class="ls-legend"></div>' +
      '</section>' +
      '<div class="ls-lower">' +
        '<div class="ls-sec">' +
          secAcc('programs', 'lesson', 'Group programs') +
          secAcc('roster', 'members', 'Professionals') +
          secAcc('rates', 'tag', 'Rate card') +
        '</div>' +
        '<aside class="ls-side">' +
          '<section class="panel ls-today" data-reveal></section>' +
        '</aside>' +
      '</div>';

    function secAcc(id, icon, title) { return '<div class="ls-acc ls-acc-' + id + '" data-sec="' + id + '" data-reveal>' + Portal.accordion({ id: 'ls-acc-' + id, icon: icon, title: title, summary: ' ', body: '', open: !!accOpen[id] }) + '</div>'; }
    function setSec(id, summary, html) { const h = ui.$('[data-sec="' + id + '"]', view); if (!h) return; ui.$('.pk-acc-sum', h).textContent = summary; ui.$('.pk-acc-body', h).innerHTML = html; }
    ui.on(view, 'accordion', '.ls-acc', function (e, a) { accOpen[a.dataset.sec] = e.detail.open; });

    /* ---- data for the visible week ---- */
    function weekLessons() { return S.where('lessons', function (l) { return l.date >= week[0] && l.date <= week[6]; }); }

    function renderStats(animate) {
      const ls = weekLessons(); const live = ls.filter(function (l) { return l.status !== 'cancelled'; });
      const done = ls.filter(function (l) { return l.status === 'completed'; });
      const mins = live.reduce(function (a, l) { return a + (+l.duration || 0); }, 0);
      const rev = live.reduce(function (a, l) { return a + (+l.price || 0); }, 0);
      const doneRev = done.reduce(function (a, l) { return a + (+l.price || 0); }, 0);
      const active = S.all('programs').filter(function (p) { const k = programState(p).key; return k === 'running' || k === 'upcoming'; });
      const enrol = active.reduce(function (a, p) { return a + (p.enrolled || []).length; }, 0);
      const cancelled = ls.length - live.length;
      const host = ui.$('.ls-stats', view);
      host.innerHTML = ui.stats([
        { label: 'Lessons this week', value: live.length, meta: done.length + ' completed' },
        { label: 'Teaching hours', value: Math.round(mins / 6) / 10, decimals: 1, meta: 'Across ' + P.length + ' professionals' },
        { label: 'Lesson revenue', value: rev, prefix: '$', meta: fmt.money0(doneRev) + ' posted' },
        { label: 'Academy enrolment', value: enrol, meta: active.length + ' active programs' },
        { label: 'Cancellations', value: cancelled, meta: cancelled ? 'This week' : 'None this week' }
      ]);
      if (!animate) {
        ui.$$('[data-reveal]', host).forEach(function (n) { n.classList.add('revealed'); });
        ui.$$('[data-count]', host).forEach(function (n) { const dec = +(n.dataset.decimals || 0); n.setAttribute('data-counted', ''); n.textContent = (n.dataset.prefix || '') + Number(n.dataset.count).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }); });
      }
    }

    function renderRoster() {
      const ls = weekLessons().filter(function (l) { return l.status !== 'cancelled'; });
      const wkMins = ls.reduce(function (a, l) { return a + (+l.duration || 0); }, 0);
      setSec('roster', P.length + ' professionals · ' + hrs(wkMins) + ' teaching hours this week' + (proFilter !== 'all' ? ' · showing ' + proFirst(proFilter) : ''), '<div class="ls-roster">' + P.map(function (p) {
        const mine = ls.filter(function (l) { return l.proId === p.id; });
        const mins = mine.reduce(function (a, l) { return a + (+l.duration || 0); }, 0);
        const rev = mine.reduce(function (a, l) { return a + (+l.price || 0); }, 0);
        const sel = proFilter === p.id;
        return '<button type="button" class="panel ls-pro pc' + (proIndex(p.id) + 1) + (sel ? ' selected' : '') + (proFilter !== 'all' && !sel ? ' dim' : '') + '" data-action="pro" data-id="' + p.id + '" aria-pressed="' + sel + '">' +
          '<div class="ls-pro-top">' + ui.avatar(p.firstName + ' ' + p.lastName, '') + '<div class="ls-pro-id"><div class="ls-pro-name">' + esc(p.firstName + ' ' + p.lastName) + '</div><div class="ls-pro-role">' + esc(p.role) + '</div></div><i class="ls-swatch"></i></div>' +
          '<p class="ls-pro-spec">' + esc(SPECIALTY[p.id] || 'Private instruction for all abilities.') + '</p>' +
          '<div class="ls-pro-metrics"><div><span class="label-caps">Lessons</span><b>' + mine.length + '</b></div><div><span class="label-caps">Hours</span><b>' + hrs(mins) + '</b></div><div><span class="label-caps">Revenue</span><b>' + fmt.money0(rev) + '</b></div></div>' +
          '<div class="bar ls-pro-bar" title="' + hrs(mins) + ' of ' + WEEKLY_HOURS + ' teaching hours"><span style="width:' + Math.min(100, mins / 60 / WEEKLY_HOURS * 100) + '%"></span></div>' +
          '</button>';
      }).join('') + '</div><p class="muted ls-hint">Select a professional to show only their lessons in the schedule.</p>');
    }

    /* The toolbar's pro filter and Day | Week switch, and the legend under the schedule. */
    function pressed(host) { ui.$$('.segmented button', host).forEach(function (x) { x.setAttribute('aria-pressed', x.classList.contains('active') ? 'true' : 'false'); }); }
    function renderFilter() {
      const f = ui.$('.ls-profilter', view), v = ui.$('.ls-viewsw', view);
      f.innerHTML = ui.segmented([{ value: 'all', label: 'All pros' }].concat(P.map(function (p) { return { value: p.id, label: p.firstName }; })), proFilter, 'lspro');
      v.innerHTML = ui.segmented([{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }], schedView, 'lsview');
      ui.$('.segmented', f).setAttribute('aria-label', 'Professionals shown'); ui.$('.segmented', v).setAttribute('aria-label', 'Schedule view');
      ui.$('.segmented', f).setAttribute('role', 'group'); ui.$('.segmented', v).setAttribute('role', 'group');
      pressed(f); pressed(v);
      ui.$('.ls-sched-panel', view).dataset.view = schedView;
      ui.$('.ls-legend', view).innerHTML = '<span class="ls-leg-booked"><i></i>Booked</span><span class="ls-leg-done"><i></i>Completed</span><span class="ls-leg-prog"><i></i>Academy session</span>' +
        '<span class="ls-leg-hint">' + (schedView === 'day' ? 'Select a lesson to open it, drag it to move it, or select an open space to book' : 'Select a lesson to open it, drag it to another day, or select a day to see it hour by hour') + '</span>';
    }

    /* ---- what the schedule shows ---- */
    function shownPros() { return proFilter === 'all' ? P : P.filter(function (p) { return p.id === proFilter; }); }
    /* One pro's day as timed items in time order: their lessons that are not cancelled, and their academy sessions. */
    function itemsFor(proId, d) {
      return S.where('lessons', function (l) { return l.date === d && l.proId === proId && l.status !== 'cancelled'; })
        .map(function (l) { const s = toMin(l.time); return { lesson: l, s: s, e: s + (+l.duration || 60) }; })
        .concat(programOn(d, proId).map(function (pr) { const s = toMin(pr.time); return { prog: pr, s: s, e: s + (+pr.duration || 60) }; }))
        .sort(function (a, b) { return a.s - b.s || a.e - b.e; });
    }
    function lessonCount(items) { return items.filter(function (it) { return it.lesson; }).length; }
    function lessonMins(items) { return items.reduce(function (a, it) { return a + (it.lesson ? it.e - it.s : 0); }, 0); }
    /* Open teaching time in a day: the schedule's hours (DAY_START to DAY_END) less every minute taken by a lesson or
       an academy session. Minutes where two items overlap count once; time outside the schedule's hours does not count.
       The data has no hours of work or days off for a pro, so the schedule's hours are the whole basis. */
    function openMins(items) {
      let busy = 0, upTo = DAY_START;
      items.slice().sort(function (a, b) { return a.s - b.s; }).forEach(function (it) {
        const s = Math.max(it.s, upTo), e = Math.min(it.e, DAY_END);
        if (e > s) { busy += e - s; upTo = e; }
      });
      return SPAN - busy;
    }
    function lastName(l) {
      if (l.memberId) { const m = Club.members.get(l.memberId); return m ? m.lastName : 'Former member'; }
      const parts = l.guest && l.guest.name ? String(l.guest.name).trim().split(/\s+/) : [];
      return parts.length ? parts[parts.length - 1] : 'Non-member';
    }
    function places(pr) { return (pr.enrolled || []).length + ' of ' + (+pr.capacity || 0) + ' places'; }
    /* Tooltip and screen reader name for a lesson or an academy session: full name, type, pro, time range. */
    function tipAttrs(it) {
      let title, text;
      if (it.prog) { const pr = it.prog; title = pr.name; text = 'Academy session with ' + Club.staff.name(pr.coach) + ' · ' + range(pr.time, +pr.duration || 60) + ' · ' + places(pr); }
      else { const l = it.lesson, pk = l.packageId ? LP.get(l.packageId) : null; title = studentName(l) + (l.memberId ? '' : ', non-member'); text = l.type + ' with ' + Club.staff.name(l.proId) + ' · ' + range(l.time, +l.duration || 60) + (pk ? ' · From ' + pk.name : atShop(l) ? ' · ' + payText(l) : '') + (l.seriesId ? ' · Weekly series' : '') + (l.status === 'completed' ? ' · Completed' : l.status === 'scheduled' ? ' · Drag to move' : ''); }
      return ' data-tip-title="' + esc(title) + '" data-tip="' + esc(text) + '" aria-label="' + esc(title + '. ' + text) + '"';
    }

    /* ---- Day view: a strip of the week's days, then a time grid with a column for each pro ---- */
    const dayCols = {};                                           /* proId: the items in that pro's column of the day shown */
    /* The hours the day grid shows: 7 AM to 7 PM, stretched to whole hours on a day with a lesson or session outside
       them (older or imported bookings), so it is drawn at its real time. New bookings stay within 7 AM to 7 PM. */
    let gS = DAY_START, gE = DAY_END;
    function busyAt(pro, m, len) { return (dayCols[pro] || []).some(function (it) { return overlap(m, len, it.s, it.e - it.s); }); }
    function isPast(d, m) { return d < today || (d === today && m < nowMin()); }
    /* The longest usual lesson (an hour, then 45 or 30 minutes) that fits at minute m before the next lesson and by 7 PM. */
    function fitLen(busy, m) {
      for (let i = 0; i < FIT.length; i++) if (m + FIT[i] <= DAY_END && !busy(m, FIT[i])) return FIT[i];
      return 30;
    }
    /* The next time a lesson can still be booked with a pro on day d (any day, not only the one shown): { m, len } or null. */
    function openSlot(pro, d) {
      const its = itemsFor(pro, d);
      const busy = function (m, len) { return its.some(function (it) { return overlap(m, len, it.s, it.e - it.s); }); };
      for (let m = DAY_START; m <= DAY_END - 30; m += 15) if (!isPast(d, m) && !busy(m, 30)) return { m: m, len: fitLen(busy, m) };
      return null;
    }
    /* Book lesson in the toolbar: the next open time from the day shown (today if that day has passed), with the pro
       chosen in the filter or else the first pro free at that time. Never a past date or time. */
    function bookDefaults() {
      const d0 = schedView === 'day' && state.day >= today ? state.day : week.indexOf(today) >= 0 ? today : week[0] > today ? week[0] : today;
      const cand = proFilter !== 'all' ? P.filter(function (p) { return p.id === proFilter; }) : P;
      for (let i = 0, d = d0; i < 28; i++, d = Club.date.addDays(d, 1)) {
        let best = null;
        cand.forEach(function (p) { const sl = openSlot(p.id, d); if (sl && (!best || sl.m < best.m)) best = { pro: p.id, m: sl.m, len: sl.len }; });
        if (best) return { date: d, time: toHM(best.m), proId: best.pro, duration: best.len };
      }
      return { date: d0, proId: proFilter !== 'all' ? proFilter : null };
    }
    /* The first open slot a lesson could still be booked in: a free hour if there is one, or else a free half hour. */
    function firstFree(pro, d) {
      for (let len = 60; len >= 30; len -= 30) for (let m = DAY_START; m <= DAY_END - len; m += 15) if (!isPast(d, m) && !busyAt(pro, m, len)) return m;
      return null;
    }
    function blockHTML(it, pc) {
      const span = gE - gS, top = Math.max(0, Math.min(span - 15, it.s - gS)), bottom = Math.max(top + 15, Math.min(span, it.e - gS)), mins = it.e - it.s;
      const attrs = ' style="top:' + (top / span * 100) + '%;height:calc(' + ((bottom - top) / span * 100) + '% - 2px);--col:' + it.col + ';--span:' + it.span + ';--cols:' + it.cols + '"' +
        ' data-fit="' + (mins <= 30 ? 2 : mins <= 45 ? 1 : 0) + '"' + tipAttrs(it);
      const time = '<span class="ls-b-time">' + clock(it.s) + '<span class="ls-b-end"> to ' + clock(it.e) + '</span></span>';
      if (it.prog) {
        const pr = it.prog;
        return '<button type="button" class="ls-block ls-progblock' + pc + '" data-action="program" data-id="' + esc(pr.id) + '"' + attrs + '>' +
          '<span class="ls-b-top">' + time + '</span><span class="ls-b-who">' + esc(pr.name) + '</span><span class="ls-b-sub">Academy session · ' + places(pr) + '</span></button>';
      }
      const l = it.lesson;
      return '<button type="button" class="ls-block' + pc + ' st-' + esc(l.status) + (l.status === 'scheduled' ? ' ls-movable' : '') + (state.flash === l.id ? ' ls-new' : '') + '" data-action="lesson" data-id="' + esc(l.id) + '"' + attrs + '>' +
        '<span class="ls-b-top">' + time + (l.status === 'completed' ? '<span class="ls-b-st">Completed</span>' : '') + '</span>' +
        '<span class="ls-b-who">' + esc(studentName(l)) + '</span><span class="ls-b-sub">' + esc(l.type) + '</span></button>';
    }
    function renderDay() {
      const d = state.day, shown = shownPros();
      /* The first time, a phone opens on the first pro teaching that day. */
      if (!P.some(function (p) { return p.id === phonePro; })) { const busy = P.find(function (p) { return itemsFor(p.id, d).length; }) || P[0]; phonePro = busy ? busy.id : null; }
      const onPhone = proFilter !== 'all' ? proFilter : phonePro;
      const strip = '<div class="ls-strip" role="group" aria-label="Days of the week">' + week.map(function (dt) {
        const n = shown.reduce(function (a, p) { return a + lessonCount(itemsFor(p.id, dt)); }, 0), txt = n ? plural(n, 'lesson') : 'No lessons';
        return '<button type="button" class="ls-dpill' + (dt === d ? ' on' : '') + (dt === today ? ' today' : '') + '" data-action="day" data-date="' + dt + '" aria-pressed="' + (dt === d) + '" aria-label="' + esc(fmt.dateLong(dt) + ', ' + txt.toLowerCase()) + '">' +
          '<span class="ls-dp-wk">' + esc(fmt.weekday(dt)) + '</span><span class="ls-dp-n serif">' + fmt.toDate(dt).getDate() + '</span><span class="ls-dp-c">' + txt + '</span></button>';
      }).join('') + '</div>';
      /* Phones show one pro at a time: this picker chooses which (hidden on wider screens, where every column shows). */
      const pick = '<div class="ls-propick">' + ui.segmented(P.map(function (p) { return { value: p.id, label: p.firstName }; }), onPhone, 'lsphone') + '</div>';
      gS = DAY_START; gE = DAY_END;
      shown.forEach(function (p) { itemsFor(p.id, d).forEach(function (it) { gS = Math.min(gS, Math.floor(it.s / 60) * 60); gE = Math.max(gE, Math.ceil(it.e / 60) * 60); }); });
      gS = Math.max(0, gS); gE = Math.min(24 * 60, gE);
      const span = gE - gS;
      let hours = '';
      for (let h = gS; h < gE; h += 60) hours += '<span data-m="' + h + '" style="top:' + ((h - gS) / span * 100) + '%">' + fmt.time(toHM(h)).replace(':00', '') + '</span>';
      /* Hours outside 7 AM to 7 PM, shown only for a lesson there: shaded, and not offered for booking. */
      const off = (gS < DAY_START ? '<i class="ls-offhrs" style="top:0;height:' + ((DAY_START - gS) / span * 100) + '%"></i>' : '') +
        (gE > DAY_END ? '<i class="ls-offhrs" style="bottom:0;height:' + ((gE - DAY_END) / span * 100) + '%"></i>' : '');
      Object.keys(dayCols).forEach(function (k) { delete dayCols[k]; });
      let heads = '', cols = '';
      shown.forEach(function (p, i) {
        const items = layoutDay(itemsFor(p.id, d)); dayCols[p.id] = items;
        const pc = ' pc' + (proIndex(p.id) + 1), on = p.id === onPhone ? ' ls-pon' : '', sel = proFilter === p.id, name = p.firstName + ' ' + p.lastName;
        heads += '<button type="button" class="ls-ph' + pc + on + '" data-action="pro" data-id="' + esc(p.id) + '" aria-pressed="' + sel + '" title="' + esc(sel ? 'Show all professionals' : 'Show only ' + p.firstName) + '"><span class="ls-ph-in">' +
          ui.avatar(name, '') + '<span class="ls-ph-id"><b>' + esc(name) + '</b><small>' + tally(lessonCount(items), lessonMins(items)) + '</small></span>' +
          '<span class="ls-open">' + hrs(openMins(items)) + ' h open</span></span></button>';
        const free = firstFree(p.id, d);
        cols += '<div class="ls-col' + pc + on + (i % 2 ? ' alt' : '') + (free == null ? ' full' : '') + '" data-date="' + d + '" data-pro="' + esc(p.id) + '" role="group" aria-label="' + esc(name + ', ' + fmt.dateLong(d)) + '">' +
          items.map(function (it) { return blockHTML(it, pc); }).join('') +
          off + (free == null ? '' : '<button type="button" class="ls-ghost"></button>') + '</div>';
      });
      const now = d === today ? '<span class="ls-now" role="img" hidden><span class="ls-now-t"></span></span>' : '';
      ui.$('.ls-sched', view).innerHTML = strip + (P.length > 1 ? pick : '') +
        '<div class="ls-daygrid" style="--n:' + Math.max(1, shown.length) + ';--hours:' + (span / 60) + '"><div class="ls-dhead"><div class="ls-corner"></div>' + heads + '</div>' +
        '<div class="ls-dbody"><div class="ls-hours" aria-hidden="true">' + hours + '</div>' + cols + now + '</div></div>';
      const pk = ui.$('.ls-propick', view); if (pk) pressed(pk);
      /* The slot each column offers to the keyboard starts at its first open time. */
      ui.$$('.ls-col', view).forEach(function (col) { const m = firstFree(col.dataset.pro, d); if (m != null) setGhost(col, m); });
      placeNow(); fitBlocks();
      /* Keep the chosen day in sight where the strip scrolls sideways (phones). */
      const st = ui.$('.ls-strip', view), cur = ui.$('.ls-dpill.on', view);
      if (st && cur && st.scrollWidth > st.clientWidth + 1) st.scrollLeft = cur.offsetLeft - (st.clientWidth - cur.offsetWidth) / 2;
    }
    /* Lesson blocks do not show cut-off text: a long name wraps to two lines at most (the tooltip has it in full). When
       a block is too short for its lines (time, name, type) the type goes first (1), then the name keeps to one line
       (data-clamp), then the block becomes one line, start time and name (2); if the name still does not fit that
       line, the time steps aside for it (3: the hour scale and the tooltip still give it).
       Run after drawing and when the width changes. */
    function fitBlocks() {
      ui.$$('.ls-block', view).forEach(function (b) {
        let lvl = 0; b.setAttribute('data-fit', lvl); b.removeAttribute('data-clamp');
        const over = function () { return b.scrollHeight > b.clientHeight + 1; };
        if (over()) { lvl = 1; b.setAttribute('data-fit', 1); }
        if (over()) { b.setAttribute('data-clamp', '1'); if (over()) { b.removeAttribute('data-clamp'); lvl = 2; b.setAttribute('data-fit', 2); } }
        const who = lvl === 2 ? ui.$('.ls-b-who', b) : null;
        if (who && who.scrollWidth > who.clientWidth + 1) b.setAttribute('data-fit', 3);
      });
    }
    /* The red line at the time now (today only). The hour label it would sit on steps aside. */
    function placeNow() {
      const n = ui.$('.ls-now', view); if (!n) return;
      const v = nowMin(), on = v > gS && v < gE;
      n.hidden = !on;
      ui.$$('.ls-hours span', view).forEach(function (s) { s.classList.toggle('ls-h-off', on && Math.abs(+s.dataset.m - v) < 13); });
      if (!on) return;
      n.style.top = ((v - gS) / (gE - gS) * 100) + '%';
      ui.$('.ls-now-t', n).textContent = clock(v);
      n.setAttribute('aria-label', 'Now, ' + fmt.time(toHM(v)));
    }
    /* The dashed "+ Book 2:00 PM with Steve" slot of a column, placed at minute m. Its height is the length the booking
       form fills in: an hour, or 45 or 30 minutes where only that fits before the next lesson or 7 PM. */
    function setGhost(col, m) {
      const g = ui.$('.ls-ghost', col); if (!g) return null;
      const pro = col.dataset.pro, span = gE - gS;
      const len = fitLen(function (a, b) { return busyAt(pro, a, b); }, m);
      g.style.top = ((m - gS) / span * 100) + '%'; g.style.height = 'calc(' + (len / span * 100) + '% - 2px)';
      g.dataset.m = m; g.dataset.len = len;
      g.textContent = '+ Book ' + fmt.time(toHM(m)) + ' with ' + proFirst(pro);
      g.setAttribute('aria-label', 'Book ' + fmt.time(toHM(m)) + ' with ' + Club.staff.name(pro) + ', ' + fmt.dateLong(col.dataset.date) + '. The up and down arrow keys change the time');
      return g;
    }

    /* ---- Week view: a row for each pro, a cell for each day listing that pro's lessons in time order ---- */
    function chipHTML(it) {
      const t = '<span class="ls-c-t">' + clock(it.s) + '</span>';
      if (it.prog) return '<button type="button" class="ls-chip ls-chip-prog" data-action="program" data-id="' + esc(it.prog.id) + '"' + tipAttrs(it) + '>' + t + '<span class="ls-c-w">' + esc(it.prog.name) + '</span></button>';
      const l = it.lesson;
      return '<button type="button" class="ls-chip st-' + esc(l.status) + (l.status === 'scheduled' ? ' ls-movable' : '') + (state.flash === l.id ? ' ls-new' : '') + '" data-action="lesson" data-id="' + esc(l.id) + '"' + tipAttrs(it) + '>' + t + '<span class="ls-c-w">' + esc(lastName(l)) + '</span></button>';
    }
    function renderWeek() {
      const shown = shownPros();
      let h = '<div class="ls-wscroll"><div class="ls-wgrid"><div class="ls-wcorner"></div>' + week.map(function (d) {
        return '<button type="button" class="ls-wh' + (d === today ? ' today' : '') + '" data-action="day" data-date="' + d + '" aria-label="' + esc(fmt.dateLong(d) + '. Show this day hour by hour') + '">' + esc(fmt.weekday(d)) + ' <b class="serif">' + fmt.toDate(d).getDate() + '</b></button>';
      }).join('');
      shown.forEach(function (p) {
        const pc = ' pc' + (proIndex(p.id) + 1), sel = proFilter === p.id, name = p.firstName + ' ' + p.lastName;
        let n = 0, mins = 0;
        const cells = week.map(function (d) {
          const items = itemsFor(p.id, d), nl = lessonCount(items), ns = items.length - nl, key = p.id + '|' + d, open = !!state.more[key];
          n += nl; mins += lessonMins(items);
          const vis = open || items.length <= 3 ? items : items.slice(0, 3);
          const total = nl || ns ? [nl ? plural(nl, 'lesson') : '', ns ? plural(ns, 'session') : ''].filter(Boolean).join(', ') : 'No lessons';
          return '<div class="ls-wc' + pc + (d === today ? ' today' : '') + '" data-action="day" data-date="' + d + '" data-pro="' + esc(p.id) + '">' +
            '<button type="button" class="ls-wc-day" data-action="day" data-date="' + d + '" aria-label="' + esc(fmt.dateLong(d) + '. Show this day hour by hour') + '">' + esc(fmt.weekday(d)) + ' <b class="serif">' + fmt.toDate(d).getDate() + '</b></button>' +
            (items.length ? '<div class="ls-wc-items">' + vis.map(chipHTML).join('') +
              (items.length > 3 ? '<button type="button" class="ls-more" data-action="more" data-key="' + esc(key) + '" aria-expanded="' + open + '">' + (open ? 'Show fewer' : (items.length - 3) + ' more') + '</button>' : '') + '</div>' : '') +
            '<div class="ls-wc-tot' + (items.length ? '' : ' ls-wc-none') + '">' + total + '</div></div>';
        }).join('');
        h += '<button type="button" class="ls-wp' + pc + '" data-action="pro" data-id="' + esc(p.id) + '" aria-pressed="' + sel + '" title="' + esc(sel ? 'Show all professionals' : 'Show only ' + p.firstName) + '">' + ui.avatar(name, '') +
          '<span class="ls-wp-id"><b>' + esc(name) + '</b><small>' + esc(p.role) + '</small><small>' + tally(n, mins) + '</small></span></button>' + cells;
      });
      ui.$('.ls-sched', view).innerHTML = h + '</div></div>';
    }

    function renderSchedule() {
      if (week.indexOf(state.day) < 0) state.day = week.indexOf(today) >= 0 ? today : week[0];
      if (schedView === 'week') renderWeek(); else renderDay();
      /* The week's cancelled lessons are kept off the schedule; the note under it lists them on request, and each opens
         its detail (with Restore lesson while it is still ahead). */
      const cx = weekLessons().filter(function (l) { return l.status === 'cancelled'; }).sort(function (a, b) { return (a.date + a.time) < (b.date + b.time) ? -1 : 1; });
      if (cx.length) ui.$('.ls-sched', view).insertAdjacentHTML('beforeend', '<div class="ls-cxl"><p class="muted">' + cx.length + ' cancelled lesson' + (cx.length === 1 ? ' this week is' : 's this week are') + ' hidden from the schedule. ' +
        '<button type="button" class="ls-cxl-btn" data-action="cxl" aria-expanded="' + cxlOpen + '">' + (cxlOpen ? 'Hide' : (cx.length === 1 ? 'Show it' : 'Show them')) + '</button></p>' +
        (cxlOpen ? '<ul class="ls-cxl-list">' + cx.map(function (l) {
          return '<li><button type="button" class="ls-cxl-row" data-action="lesson" data-id="' + esc(l.id) + '" aria-label="' + esc('Cancelled: ' + studentName(l) + ', ' + fmt.dateLong(l.date) + ' at ' + fmt.time(l.time) + ', ' + l.type + ' with ' + Club.staff.name(l.proId)) + '">' +
            '<span class="ls-cxl-when">' + esc(fmt.weekday(l.date) + ' ' + fmt.toDate(l.date).getDate() + ' · ' + fmt.time(l.time)) + '</span>' +
            '<span class="ls-cxl-who">' + esc(studentName(l)) + '</span>' +
            '<span class="ls-cxl-sub">' + esc(l.type + ' with ' + proFirst(l.proId)) + '</span></button></li>';
        }).join('') + '</ul>' : '') + '</div>');
      state.flash = null;
    }
    function setView(v) {
      schedView = v === 'week' ? 'week' : 'day';
      try { localStorage.setItem(VIEW_KEY, schedView); } catch (e) { /* storage unavailable */ }
      renderFilter(); renderSchedule();
    }
    /* After a control is redrawn, put the keyboard back on it without moving the page. Only when the keyboard pressed it
       (a click event's detail is 0 then): a pointer click leaves the focus alone, so no focus ring appears under the pointer. */
    function refocus(e, sel) { const n = e.detail === 0 ? ui.$(sel, view) : null; if (n) { try { n.focus({ preventScroll: true }); } catch (err) { n.focus(); } } }
    function showDay(d) { state.day = d; if (schedView !== 'day') setView('day'); else renderSchedule(); }

    function renderToday() {
      const el = ui.$('.ls-today', view);
      const ls = S.where('lessons', function (l) { return l.date === today && l.status !== 'cancelled'; }).sort(function (a, b) { return a.time < b.time ? -1 : 1; });
      const sess = programOn(today).map(function (p) { return { prog: p, time: p.time }; });
      const items = ls.map(function (l) { return { lesson: l, time: l.time }; }).concat(sess).sort(function (a, b) { return a.time < b.time ? -1 : 1; });
      const n = nowMin();
      el.innerHTML = '<div class="panel-head"><div><div class="eyebrow">' + esc(fmt.dateLong(today)) + '</div><h3>On the lesson tee today</h3></div></div>' +
        (items.length ? '<ul class="ls-agenda">' + items.map(function (it) {
          if (it.prog) {
            const p = it.prog;
            return '<li><span class="ls-ag-time serif">' + fmt.time(p.time).replace(' ', '<small>') + '</small></span><div class="ls-ag-main"><div class="ls-ag-name">' + esc(p.name) + '</div><div class="ls-ag-sub">' + (p.enrolled || []).length + ' enrolled · ' + esc(Club.staff.name(p.coach)) + '</div></div><span class="badge dark">Academy</span></li>';
          }
          const l = it.lesson; const due = toMin(l.time) + (+l.duration || 60) <= n;
          return '<li><span class="ls-ag-time serif">' + fmt.time(l.time).replace(' ', '<small>') + '</small></span><div class="ls-ag-main"><div class="ls-ag-name">' + esc(studentName(l)) + '</div><div class="ls-ag-sub">' + esc(l.type) + ' · ' + l.duration + ' min · ' + esc(proFirst(l.proId)) + (atShop(l) ? ' · ' + (l.paid ? 'Paid at the shop' : 'Pays at the shop') : '') + '</div></div>' +
            (l.status === 'completed' ? '<span class="ls-ag-done">' + Club.icon('check') + '</span>' : '<button type="button" class="btn btn-sm ls-dark-btn' + (due ? ' due' : '') + '" data-action="complete" data-id="' + esc(l.id) + '">Complete</button>') + '</li>';
        }).join('') + '</ul>' : '<div class="panel-body"><p class="muted ls-quiet">No lessons are booked for today. The teaching bays are free for walk-ins.</p></div>');
    }

    function renderRates() {
      const r = rates();
      const npk = LP.defs().length;
      setSec('rates', 'Private lesson ' + fmt.money0(r.rates['Private lesson']) + ' per hour · ' + TYPES.length + ' lesson types' + (npk ? ' · ' + plural(npk, 'package') : ''),
        '<div class="ls-rates-body"><table class="table ls-ratetable"><thead><tr><th>Lesson type</th><th class="num">Rate</th></tr></thead><tbody>' +
        TYPES.map(function (t) { return '<tr><td>' + esc(t) + '</td><td class="num">' + fmt.money0(r.rates[t]) + '</td></tr>'; }).join('') +
        '</tbody></table><div class="ls-prem">' + P.map(function (p) { const v = r.premium[p.id] || 1; return '<div class="row between"><span class="ink-2">' + esc(p.firstName + ' ' + p.lastName) + '</span><span class="num">' + (v === 1 ? 'Standard' : '+' + Math.round((v - 1) * 100) + '%') + '</span></div>'; }).join('') + '</div>' +
        '<div class="ls-acc-acts">' + ui.btn('Edit rate card', { sm: true, icon: 'edit', action: 'rates' }) + '</div>' + packagesHTML() + '</div>');
    }
    /* Lesson packages in the rate card: each row opens the package; Hide or Show takes it off sale or puts it back. */
    function packagesHTML() {
      const list = LP.defs();
      return '<section class="ls-pks" aria-labelledby="ls-pks-h"><div class="ls-pks-head"><div><div class="eyebrow">Rate card</div><h4 id="ls-pks-h">Lesson packages</h4></div>' +
        (list.some(function (p) { return p.onSale; }) ? ui.btn('Sell to member', { sm: true, icon: 'tag', action: 'pk-sell' }) : '') + '</div>' +
        (list.length ? '<div class="ls-pktable" role="table" aria-label="Lesson packages"><div class="ls-pkrow ls-pkhead" role="row"><span role="columnheader">Package</span><span role="columnheader">Covers</span><span role="columnheader" class="num">Lessons</span><span role="columnheader" class="num">Price</span><span role="columnheader">Expires</span><span role="columnheader"><span class="ls-sr">On sale</span></span></div>' +
          list.map(function (p) {
            return '<div class="ls-pkrow" role="row" data-action="pk-edit" data-id="' + esc(p.id) + '" tabindex="0" aria-label="' + esc(p.name + ', edit package') + '">' +
              '<span role="cell" class="ls-pk-name">' + esc(p.name) + '</span><span role="cell" class="ls-pk-cov">' + esc(LP.coversText(p.covers)) + '</span>' +
              '<span role="cell" class="num" data-l="Lessons">' + esc(p.lessons) + '</span><span role="cell" class="num" data-l="Price">' + esc(fmt.money(p.price)) + (p.placeholder ? '<small class="ls-pk-ph">Placeholder</small>' : '') + '</span>' +
              '<span role="cell" data-l="Expires">' + esc(LP.expiryText(p.expiry)) + '</span>' +
              '<span role="cell" class="ls-pk-st"><button type="button" class="ls-pk-pill' + (p.onSale ? '' : ' off') + '" data-action="pk-sale" data-id="' + esc(p.id) + '" aria-label="' + esc((p.onSale ? 'On sale. Hide ' : 'Hidden. Put on sale: ') + p.name) + '">' + (p.onSale ? 'On sale' : 'Hidden') + '</button></span></div>';
          }).join('') + '</div>' : '<p class="muted ls-pks-empty">No packages yet. A package sells a number of lessons at one price, charged to the member’s account.</p>') +
        '<div class="ls-pks-acts">' + ui.btn('New package', { sm: true, icon: 'plus', action: 'pk-new' }) + '</div></section>';
    }

    function programCard(p) {
      const st = programState(p); const n = (p.enrolled || []).length; const cap = +p.capacity || 0; const left = cap - n;
      const pct = cap ? Math.min(100, n / cap * 100) : 0;
      const capBadge = left <= 0 ? ui.badge('Full', 'bad') : left <= 2 ? ui.badge(left + ' place' + (left === 1 ? '' : 's') + ' left', 'warn') : ui.badge(left + ' places open', 'good');
      const coach = Club.staff.get(p.coach);
      return '<article class="ls-prog st-' + st.key + '" data-id="' + esc(p.id) + '">' +
        '<div class="row between ls-prog-top"><span class="label-caps">' + esc(st.label) + '</span>' + (st.key === 'finished' ? ui.badge('Concluded', 'plain') : capBadge) + '</div>' +
        '<h4 class="ls-prog-name">' + esc(p.name) + '</h4>' +
        '<p class="ls-prog-desc">' + esc(p.description || '') + '</p>' +
        '<dl class="ls-prog-kv"><dt>When</dt><dd>' + esc(p.day) + 's, ' + fmt.time(p.time) + ' · ' + (p.duration || 60) + ' min</dd><dt>Coach</dt><dd>' + esc(coach ? coach.firstName + ' ' + coach.lastName : 'Unassigned') + '</dd><dt>Level</dt><dd>' + esc(p.level || 'All abilities') + '</dd><dt>Fee</dt><dd>' + fmt.money0(p.price) + ' for ' + p.weeks + ' weeks</dd></dl>' +
        '<div class="ls-cap"><div class="row between"><span class="ink-2">' + n + ' of ' + cap + ' enrolled</span><span class="muted">' + Math.round(pct) + '%</span></div><div class="bar' + (left <= 0 ? ' brass' : '') + '"><span style="width:' + pct + '%"></span></div></div>' +
        '<div class="ls-prog-acts">' + ui.btn('Enroll member', { sm: true, kind: left > 0 && st.key !== 'finished' ? 'primary' : '', icon: 'plus', action: 'enroll', id: p.id }) + ui.btn('Roster', { sm: true, icon: 'members', action: 'roster', id: p.id }) + ui.btn('', { sm: true, kind: 'ghost', icon: 'edit', action: 'edit-program', id: p.id, title: 'Edit program' }) + '</div>' +
        '</article>';
    }
    function renderPrograms() {
      const progs = S.all('programs').slice().sort(function (a, b) {
        const o = { running: 0, upcoming: 1, finished: 2, draft: 3 };
        return (o[programState(a).key] - o[programState(b).key]) || (a.startDate < b.startDate ? -1 : 1);
      });
      const live = progs.filter(function (p) { const k = programState(p).key; return k === 'running' || k === 'upcoming'; });
      const enr = live.reduce(function (a, p) { return a + (p.enrolled || []).length; }, 0);
      const openPl = live.reduce(function (a, p) { return a + Math.max(0, (+p.capacity || 0) - (p.enrolled || []).length); }, 0);
      setSec('programs', progs.length ? live.length + ' active · ' + enr + ' enrolled · ' + openPl + ' places open' : 'No programs yet',
        (progs.length ? '<div class="ls-proggrid">' + progs.map(programCard).join('') + '</div><div class="ls-acc-acts">' + ui.btn('New program', { sm: true, icon: 'plus', action: 'new-program' }) + '</div>' :
          ui.empty({ icon: 'lesson', title: 'No academy programs yet', text: 'Create a clinic or school to start taking enrolments.', action: ui.btn('New program', { kind: 'primary', icon: 'plus', action: 'new-program' }) })));
    }

    function refresh() { renderStats(false); renderRoster(); renderFilter(); renderSchedule(); renderToday(); renderPrograms(); renderRates(); }
    /* After an Undo: redraw this page if it is still showing, or the lessons page staff moved to. */
    function again() { if (document.body.contains(view)) refresh(); else if (/^#\/lessons/.test(location.hash)) Club.app.render(); }
    /* After an Undo that puts a lesson back on another day: the schedule follows it to that day (and, on a phone, its
       pro), redrawing this page when that day is in its week or opening its week otherwise. Only while staff are on Lessons. */
    function follow(to) {
      if (!/^#\/lessons/.test(location.hash)) return;
      phonePro = to.proId;
      if (proFilter !== 'all' && proFilter !== to.proId) proFilter = 'all';
      if (document.body.contains(view) && week.indexOf(to.date) >= 0) { state.day = to.date; state.flash = to.id; refresh(); return; }
      nextFlash = to.id;
      const h = '#/lessons/' + to.date;
      if (location.hash === h) Club.app.render(); else Club.app.go(h);
    }
    /* A link to one lesson (#/lessons/<date>/<lessonId>, from a member's Activity tab) opens it on its day, cancelled and
       completed ones included. The address then drops the lesson id, so drawing the page again does not reopen it. */
    const linkId = params && params[1] ? String(params[1]) : '';
    const linked = linkId ? S.find('lessons', linkId) : null;
    if (linked && week.indexOf(linked.date) >= 0) {
      state.day = linked.date; state.flash = linked.id; phonePro = linked.proId;
      if (proFilter !== 'all' && proFilter !== linked.proId) proFilter = 'all';
    }
    renderStats(true); renderRoster(); renderFilter(); renderSchedule(); renderToday(); renderPrograms(); renderRates();
    if (linkId) setTimeout(function () {
      if (!document.body.contains(view)) return;
      if (history.replaceState) history.replaceState(null, '', '#/lessons/' + (linked ? linked.date : anchor));
      if (linked) openLesson({ lesson: linked }); else ui.toast('That lesson is no longer on file.', 'bad');
    }, 0);

    /* ---- events ---- */
    function setPro(id) { proFilter = id; renderRoster(); renderFilter(); renderSchedule(); }
    ui.on(view, 'click', '[data-action]', function (e, b) {
      const a = b.dataset.action, id = b.dataset.id;
      if (a === 'prev' || a === 'next') {
        /* The week with today in it opens on today; any other week opens on its first day. */
        const to = Club.date.addDays(week[0], a === 'prev' ? -7 : 7);
        Club.app.go('lessons/' + (Club.date.week(to).indexOf(today) >= 0 ? today : to));
      }
      else if (a === 'this-week') { if (week.indexOf(today) >= 0) { state.day = today; renderSchedule(); } else Club.app.go('lessons/' + today); }
      else if (a === 'book') openLesson(bookDefaults());
      else if (a === 'lesson') { e.stopPropagation(); const l = S.find('lessons', id); if (l) openLesson({ lesson: l }); }
      else if (a === 'program') { e.stopPropagation(); openRoster(id); }
      else if (a === 'pro') { const inSched = !!b.closest('.ls-sched'); setPro(proFilter === id ? 'all' : id); if (inSched) refocus(e, '.ls-sched [data-action=pro][data-id="' + id + '"]'); }
      else if (a === 'day') { showDay(b.dataset.date); refocus(e, '.ls-dpill.on'); }
      else if (a === 'more') { const k = b.dataset.key; state.more[k] = !state.more[k]; renderSchedule(); refocus(e, '.ls-more[data-key="' + k + '"]'); }
      else if (a === 'cxl') { cxlOpen = !cxlOpen; renderSchedule(); refocus(e, '.ls-cxl-btn'); }
      else if (a === 'complete') completeLesson(id);
      else if (a === 'rates') openRates();
      else if (a === 'pk-new') openPackage(null);
      else if (a === 'pk-edit') openPackage(LP.def(id));
      else if (a === 'pk-sale') { e.stopPropagation(); togglePackage(id); }
      else if (a === 'pk-sell') sellPackage({ after: again });
      else if (a === 'new-program') openProgram(null);
      else if (a === 'edit-program') openProgram(S.find('programs', id));
      else if (a === 'enroll') openEnroll(id);
      else if (a === 'roster') openRoster(id);
    });
    ui.on(view, 'click', '.segmented[data-name=lspro] button', function (e, b) { setPro(b.dataset.value); refocus(e, '.segmented[data-name=lspro] button.active'); });
    ui.on(view, 'click', '.segmented[data-name=lsview] button', function (e, b) { setView(b.dataset.value); refocus(e, '.segmented[data-name=lsview] button.active'); });
    /* Phones: the pro whose column shows in the day view. With one pro filtered, the filter follows the choice. */
    ui.on(view, 'click', '.segmented[data-name=lsphone] button', function (e, b) {
      phonePro = b.dataset.value;
      if (proFilter !== 'all') setPro(phonePro); else renderSchedule();
      refocus(e, '.segmented[data-name=lsphone] button.active');
    });
    /* Open time in a pro's column books with that pro at that time: the slot under the pointer, in quarter hours.
       A slot needs half an hour free; in the last quarter hour before a lesson the slot starts a quarter hour earlier.
       Returns null where nothing can start (a lesson is there, or the gap is too short). */
    function slotAt(col, e) {
      const r = col.getBoundingClientRect(), pro = col.dataset.pro;
      const at = gS + (e.clientY - r.top) / r.height * (gE - gS);
      if (at < DAY_START || at >= DAY_END) return null;            /* the shaded hours outside 7 AM to 7 PM */
      let m = Math.floor(at / 15) * 15;
      m = Math.max(DAY_START, Math.min(DAY_END - 30, m));
      if (busyAt(pro, m, 30)) {
        if (busyAt(pro, m, 15) || m - 15 < DAY_START || busyAt(pro, m - 15, 30)) return null;
        m -= 15;
      }
      return m;
    }
    ui.on(view, 'click', '.ls-col', function (e, col) {
      if (e.target.closest('.ls-block')) return;
      /* From the keyboard the click lands on the dashed slot itself, which knows its time. */
      const g = e.target.closest('.ls-ghost'), d = col.dataset.date, m = g ? +g.dataset.m : slotAt(col, e);
      if (m == null) return;
      if (isPast(d, m)) { ui.toast('That time has passed. Choose a later slot', 'bad'); return; }
      openLesson({ date: d, time: toHM(m), proId: col.dataset.pro, duration: fitLen(function (a, b) { return busyAt(col.dataset.pro, a, b); }, m) });
    });
    view.addEventListener('mousemove', function (e) {
      const col = e.target.closest && e.target.closest('.ls-col');
      ui.$$('.ls-ghost.on', view).forEach(function (g) { if (!col || g.parentNode !== col) g.classList.remove('on'); });
      if (!col) return;
      const g = ui.$('.ls-ghost', col); if (!g) return;
      const m = e.target.closest('.ls-block') ? null : slotAt(col, e);
      if (m == null || isPast(col.dataset.date, m)) { g.classList.remove('on'); return; }
      if (+g.dataset.m !== m) setGhost(col, m);
      g.classList.add('on');
    });
    view.addEventListener('mouseleave', function () { ui.$$('.ls-ghost.on', view).forEach(function (g) { g.classList.remove('on'); }); });
    /* Keyboard: Tab reaches each column's dashed slot; the up and down arrows move it to the next open time; Enter books. */
    view.addEventListener('keydown', function (e) {
      const g = e.target.closest && e.target.closest('.ls-ghost'); if (!g || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
      e.preventDefault();
      const col = g.parentNode, pro = col.dataset.pro, d = col.dataset.date, step = e.key === 'ArrowDown' ? 15 : -15;
      for (let m = +g.dataset.m + step; m >= DAY_START && m <= DAY_END - 30; m += step) {
        if (!isPast(d, m) && !busyAt(pro, m, 30)) { setGhost(col, m); break; }
      }
    });

    /* ---- Drag to move (Nov 17) ----
       Press and drag a booked lesson (Day view block, or Week view chip) to another time and/or pro, or in the Week
       view to another day. A dashed target shows where it lands: snapped to the quarter hour, the lesson's own length,
       or the reason it cannot go there. Dropping runs the same checks as the lesson dialog's Save (hours, the past,
       clashes, a suspended member, the package it uses) and the same write, with Undo; a refused drop snaps back.
       A press that moves less than DRAG_PX is a click (it opens the lesson). On touch, the lesson is picked up only
       after a still press of HOLD_MS, so a swipe still scrolls. Academy sessions, completed and cancelled lessons stay put. */
    const DRAG_PX = 5, HOLD_MS = 400, TOUCH_SLOP = 8, EDGE = 56;
    let drag = null, eatClickUntil = 0;
    /** Why lesson l cannot move to `to` ({ date, time, proId }): { text, short }, or null. 'same' when nothing changes. */
    function moveWhy(l, to) {
      if (to.date === l.date && to.time === l.time && to.proId === l.proId) return 'same';
      const d = Object.assign({}, l, to), s = toMin(to.time), dur = +l.duration || 60;
      if (!validDate(to.date)) return { text: 'Choose a valid date.', short: 'Not a date' };
      if (s < DAY_START || s + dur > DAY_END) return { text: 'Lessons are booked between ' + fmt.time(toHM(DAY_START)) + ' and ' + fmt.time(toHM(DAY_END)) + '. ' + fmt.time(to.time) + ' to ' + fmt.time(toHM(s + dur)) + ' is outside those hours.', short: 'Outside hours' };
      if (to.date < today || (to.date === today && s < nowMin())) return { text: 'That time has already passed. Choose a later slot.', short: 'In the past' };
      const mem = l.memberId ? Club.members.get(l.memberId) : null;
      if (mem && mem.status === 'suspended') return { text: memberName(l.memberId) + ' is suspended and cannot book lessons.', short: 'Member suspended' };
      if (l.packageId) { const why = LP.whyNot(LP.get(l.packageId), d, l.id); if (why) return { text: why + ' Open the lesson to change how it is paid.', short: 'Not on the package' }; }
      const c = clashes(d, l.id)[0];
      return c ? { text: c.text, short: c.short } : null;
    }
    /** Move a lesson through the lesson dialog's write: one update, the schedule follows it, Undo puts it back. */
    function moveLesson(l, to) {
      const was = { id: l.id, date: l.date, proId: l.proId };
      const sameDay = to.date === l.date;
      undoRun(function () { return S.update('lessons', l.id, { date: to.date, time: to.time, proId: to.proId }); }, {
        message: studentName(l) + ' moved to ' + (sameDay ? '' : fmt.weekday(to.date) + ', ' + fmt.dateShort(to.date) + ' at ') + fmt.time(to.time) + ' with ' + Club.staff.name(to.proId),
        after: function () { follow(was); }, undone: 'Move undone'
      });
      state.flash = l.id; state.day = to.date; phonePro = to.proId;
      if (proFilter !== 'all' && proFilter !== to.proId) proFilter = 'all';
      refresh();
    }
    view.addEventListener('pointerdown', function (e) {
      if (drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const b = e.target.closest && e.target.closest('.ls-block, .ls-chip'); if (!b || !view.contains(b)) return;
      const l = b.dataset.action === 'lesson' ? S.find('lessons', b.dataset.id) : null;
      const r = b.getBoundingClientRect();
      /* fixed: an academy session, or a completed or cancelled lesson. It does not move, but a press dragged away from
         it is not a click either (it would otherwise land on the open time under the pointer and offer a booking). */
      drag = { el: b, l: l, pid: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, offX: e.clientX - r.left, offY: e.clientY - r.top, w: r.width, h: r.height,
        week: b.classList.contains('ls-chip'), touch: e.pointerType !== 'mouse', on: false, timer: null, to: null, why: null, scroll: 0,
        fixed: !l || l.status !== 'scheduled' || !b.classList.contains('ls-movable'), moved: false };
      if (drag.touch && !drag.fixed) drag.timer = setTimeout(function () { if (drag && !drag.on) startDrag(); }, HOLD_MS);
      document.addEventListener('pointermove', onMove, { passive: false });
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onCancel);
    });
    /* While a lesson is held on a touch screen the page must not scroll (or show the long-press menu). */
    view.addEventListener('touchmove', function (e) { if (drag && drag.on) e.preventDefault(); }, { passive: false });
    view.addEventListener('contextmenu', function (e) { if (drag && drag.touch) e.preventDefault(); });
    view.addEventListener('click', function (e) { if (Date.now() < eatClickUntil) { e.stopPropagation(); e.preventDefault(); eatClickUntil = 0; } }, true);
    function unlisten() {
      document.removeEventListener('pointermove', onMove, { passive: false });
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onCancel);
    }
    function onMove(e) {
      if (!drag || e.pointerId !== drag.pid) return;
      drag.x = e.clientX; drag.y = e.clientY;
      const dist = Math.hypot(drag.x - drag.x0, drag.y - drag.y0);
      if (drag.fixed) { if (dist >= DRAG_PX) drag.moved = true; if (drag.touch && dist > TOUCH_SLOP) end(false); return; }
      if (!drag.on) {
        if (drag.touch) { if (dist > TOUCH_SLOP) end(false); return; }   /* a swipe: let the page scroll */
        if (dist < DRAG_PX) return;
        startDrag();
      }
      e.preventDefault();
      track();
    }
    function onUp(e) { if (!drag || e.pointerId !== drag.pid) return; if (drag.on || (drag.fixed && drag.moved && !drag.touch)) eatClickUntil = Date.now() + 500; end(drag.on); }
    function onCancel(e) { if (!drag || e.pointerId !== drag.pid) return; end(false); }
    function startDrag() {
      const b = drag.el;
      if (!document.body.contains(b)) { end(false); return; }
      drag.on = true;
      if (drag.timer) { clearTimeout(drag.timer); drag.timer = null; }
      const f = b.cloneNode(true);
      f.classList.add('ls-float'); f.classList.remove('ls-new'); f.removeAttribute('data-action'); f.removeAttribute('id'); f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
      f.style.width = drag.w + 'px'; f.style.height = drag.h + 'px';
      document.body.appendChild(f); drag.float = f;
      b.classList.add('ls-drag-src');
      document.body.classList.add('ls-dragging');
      try { if (drag.touch && navigator.vibrate) navigator.vibrate(10); } catch (err) { /* no vibration */ }
      track();
    }
    function track() {
      if (!drag || !drag.on) return;
      drag.float.style.transform = 'translate(' + (drag.x - drag.offX) + 'px,' + (drag.y - drag.offY) + 'px) rotate(-1.2deg)';
      if (drag.week) weekTarget(); else dayTarget();
      autoScroll();
    }
    /* The page scrolls while a lesson is held near the top or bottom of the window. */
    function autoScroll() {
      const v = drag.y < EDGE ? -1 : drag.y > window.innerHeight - EDGE ? 1 : 0;
      if (!v) { if (drag.scroll) { cancelAnimationFrame(drag.scroll); drag.scroll = 0; } return; }
      if (drag.scroll) return;
      const step = function () {
        if (!drag || !drag.on) return;
        const dir = drag.y < EDGE ? -1 : drag.y > window.innerHeight - EDGE ? 1 : 0;
        if (!dir) { drag.scroll = 0; return; }
        window.scrollBy(0, dir * 12);
        if (drag.week) weekTarget(); else dayTarget();
        drag.scroll = requestAnimationFrame(step);
      };
      drag.scroll = requestAnimationFrame(step);
    }
    function clearTarget() {
      ui.$$('.ls-target', view).forEach(function (t) { t.remove(); });
      ui.$$('.ls-wc-target', view).forEach(function (c) { c.classList.remove('ls-wc-target', 'bad'); });
    }
    function dayTarget() {
      const cols = ui.$$('.ls-col', view).filter(function (c) { return c.offsetParent; });
      if (!cols.length) return;
      let col = cols.find(function (c) { const r = c.getBoundingClientRect(); return drag.x >= r.left && drag.x < r.right; });
      if (!col) col = drag.x < cols[0].getBoundingClientRect().left ? cols[0] : cols[cols.length - 1];
      const r = col.getBoundingClientRect(), span = gE - gS, dur = +drag.l.duration || 60;
      const top = drag.y - drag.offY, m = Math.round((gS + (top - r.top) / r.height * span) / 15) * 15;
      const to = { date: col.dataset.date, time: toHM(Math.max(0, m)), proId: col.dataset.pro };
      const why = m < 0 ? { text: 'Lessons are booked between ' + fmt.time(toHM(DAY_START)) + ' and ' + fmt.time(toHM(DAY_END)) + '.', short: 'Outside hours' } : moveWhy(drag.l, to);
      drag.to = to; drag.why = why;
      let t = ui.$('.ls-target', col);
      if (!t) { clearTarget(); t = document.createElement('div'); t.className = 'ls-target'; t.setAttribute('aria-hidden', 'true'); col.appendChild(t); }
      const shown = Math.max(gS, Math.min(gE - dur, m));
      t.style.top = ((shown - gS) / span * 100) + '%'; t.style.height = 'calc(' + (dur / span * 100) + '% - 2px)';
      t.classList.toggle('bad', !!why && why !== 'same');
      t.textContent = why && why !== 'same' ? why.short : fmt.time(to.time) + ' with ' + proFirst(to.proId);
    }
    function weekTarget() {
      if (drag.float) drag.float.style.visibility = 'hidden';
      const hit = document.elementFromPoint(drag.x, drag.y);
      if (drag.float) drag.float.style.visibility = '';
      const cell = hit && hit.closest ? hit.closest('.ls-wc[data-pro]') : null;
      if (!cell || !view.contains(cell)) { clearTarget(); drag.to = null; drag.why = null; return; }
      const to = { date: cell.dataset.date, time: drag.l.time, proId: cell.dataset.pro }, why = moveWhy(drag.l, to);
      drag.to = to; drag.why = why;
      if (!cell.classList.contains('ls-wc-target')) clearTarget();
      cell.classList.add('ls-wc-target'); cell.classList.toggle('bad', !!why && why !== 'same');
      let t = ui.$('.ls-target', cell);
      if (!t) { t = document.createElement('div'); t.className = 'ls-target ls-wtarget'; t.setAttribute('aria-hidden', 'true'); cell.appendChild(t); }
      t.classList.toggle('bad', !!why && why !== 'same');
      t.textContent = why && why !== 'same' ? why.short : fmt.weekday(to.date) + ' ' + fmt.toDate(to.date).getDate() + ' · ' + fmt.time(to.time) + ' with ' + proFirst(to.proId);
    }
    /** End a press: drop (move or refuse with the reason and snap back), or just tidy up. */
    function end(drop) {
      const d = drag; drag = null; unlisten();
      if (!d) return;
      if (d.timer) clearTimeout(d.timer);
      if (d.scroll) cancelAnimationFrame(d.scroll);
      document.body.classList.remove('ls-dragging');
      clearTarget();
      if (!d.on) return;
      const tidy = function () { if (d.float) d.float.remove(); d.el.classList.remove('ls-drag-src'); };
      const ok = drop && d.to && d.why === null;
      if (ok) { tidy(); moveLesson(d.l, d.to); return; }
      if (drop && d.why && d.why !== 'same') ui.toast(d.why.text, 'bad');
      /* Snap back: the lifted copy glides to where the lesson still is */
      const r = d.el.getBoundingClientRect(), f = d.float;
      if (!f || !document.body.contains(d.el) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { tidy(); return; }
      f.classList.add('ls-float-back');
      f.style.transform = 'translate(' + r.left + 'px,' + r.top + 'px)';
      setTimeout(tidy, 220);
    }

    /* ---- lesson modal ---- */
    function memberFirst(id) { const mm = Club.members.get(id); return mm ? mm.firstName : 'The member'; }
    /** Every clash for a lesson at data's time: [{ kind: 'hours'|'pro'|'member'|'program', text (full sentence),
        short (a few words for a week chip or a drop target), phrase (what it clashes with) }]. */
    function clashes(data, selfId) {
      const out = [];
      const s = toMin(data.time), d = +data.duration;
      if (s + d > DAY_END) out.push({ kind: 'hours', text: 'Lessons must finish by ' + fmt.time(toHM(DAY_END)) + '.', short: 'Outside hours' });
      S.where('lessons', function (l) { return l.date === data.date && l.status !== 'cancelled' && l.id !== selfId; }).forEach(function (l) {
        if (!overlap(s, d, toMin(l.time), +l.duration || 60)) return;
        if (l.proId === data.proId) out.push({ kind: 'pro', text: Club.staff.name(l.proId) + ' is already teaching ' + range(l.time, l.duration) + ' (' + l.type.toLowerCase() + ' with ' + studentName(l) + ').', short: proFirst(l.proId) + ' busy', phrase: proFirst(l.proId) + '’s ' + fmt.time(l.time) + ' lesson' });
        else if (data.memberId && l.memberId === data.memberId) out.push({ kind: 'member', text: memberName(l.memberId) + ' already has a lesson ' + range(l.time, l.duration) + ' with ' + proFirst(l.proId) + '.', short: memberFirst(l.memberId) + ' busy', phrase: memberFirst(l.memberId) + '’s ' + fmt.time(l.time) + ' lesson with ' + proFirst(l.proId) });
      });
      programOn(data.date, data.proId).forEach(function (p) { if (overlap(s, d, toMin(p.time), p.duration || 60)) out.push({ kind: 'program', text: Club.staff.name(p.coach) + ' is coaching ' + p.name + ' ' + range(p.time, p.duration || 60) + '.', short: proFirst(p.coach) + ' busy', phrase: proFirst(p.coach) + '’s ' + p.name + ' at ' + fmt.time(p.time) }); });
      return out;
    }
    function conflicts(data, selfId) { return clashes(data, selfId).map(function (c) { return c.text; }); }
    /** Why a week of a repeat booking cannot be booked at w.time: { short, text } or null. */
    function weekWhy(w, memberId, proId, dur) {
      const s = toMin(w.time);
      if (w.date < today || (w.date === today && s < nowMin())) return { short: 'Past', text: fmt.dateShort(w.date) + ' has already passed.' };
      if (s < DAY_START || s + dur > DAY_END) return { short: 'Outside hours', text: fmt.dateShort(w.date) + ' at ' + fmt.time(w.time) + ' is outside teaching hours (' + fmt.time(toHM(DAY_START)) + ' to ' + fmt.time(toHM(DAY_END)) + ').' };
      const c = clashes({ date: w.date, time: w.time, duration: dur, proId: proId, memberId: memberId }, null)[0];
      return c ? { short: c.short, text: fmt.dateShort(w.date) + ' clashes with ' + (c.phrase || 'another booking') + '.' } : null;
    }

    function openLesson(o) {
      const l = o.lesson || null; const isEdit = !!l;
      if (isEdit && l.status !== 'scheduled') return openLessonDetail(l);
      const data = isEdit ? l : { date: o.date || today, time: o.time || '09:00', proId: o.proId || (P[0] && P[0].id), memberId: '', type: 'Private lesson', duration: DURATIONS.indexOf(o.duration) >= 0 ? o.duration : 60, notes: '' };
      const who0 = isEdit && !l.memberId ? 'guest' : 'member', pays0 = isEdit && l.pays === 'shop' ? 'shop' : 'account', g0 = (isEdit && l.guest) || {};
      const times = []; for (let m = DAY_START; m <= DAY_END - 30; m += 15) times.push({ value: toHM(m), label: fmt.time(toHM(m)) });
      if (times.every(function (t) { return t.value !== data.time; })) times.push({ value: data.time, label: fmt.time(data.time) });
      /* Repeat weekly (new bookings): a row of the weeks, each Free or the clash; a clashing week is skipped, or booked
         at another time picked for it. The lessons share a seriesId. */
      const repeatHTML = isEdit ? '' : '<div class="span-2 ls-rep">' +
        '<div class="ls-rep-top"><label class="check ls-rep-check"><input type="checkbox" name="repeat"><span class="ls-rep-lab"><b>Repeat weekly</b><small class="ls-rep-sub"></small></span></label>' +
        '<div class="ls-rep-n" hidden>' + ui.segmented(['4', '6', '8', '10'].map(function (v) { return { value: v, label: v }; }), '6', 'weeks') + '<span class="ls-rep-wk">weeks</span><input type="hidden" name="weeks" value="6"></div></div>' +
        '<div class="ls-rep-body" hidden><div class="ls-rep-weeks" role="list" aria-label="Weeks in the series"></div><div class="ls-rep-warn" aria-live="polite"></div><div class="ls-rep-pick" hidden></div>' +
        '<p class="ls-rep-foot">Cancelling one of these later asks: “Just this lesson” or “This and the rest of the series”.</p></div></div>';
      const body = '<form class="ls-form" novalidate><div class="ls-alert" role="alert" hidden></div><div class="form-grid">' +
        '<div class="field span-2 ls-f-who"><label id="ls_who_l">Who is the lesson for?</label>' + ui.segmented([{ value: 'member', label: 'Member' }, { value: 'guest', label: 'Non-member' }], who0, 'who') + '<input type="hidden" name="who" value="' + who0 + '"></div>' +
        '<div class="field span-2" data-for-who="member"><label for="ls_member">Member *</label><select class="select" id="ls_member" name="memberId"' + (who0 === 'member' ? ' required' : '') + '><option value="">Select a member</option>' + Club.members.options(data.memberId) + '</select></div>' +
        '<div class="field span-2" data-for-who="guest"><label for="ls_gname">Name *</label><input class="input" id="ls_gname" name="gname" maxlength="80" autocomplete="off" placeholder="First and last name" value="' + esc(g0.name || '') + '"' + (who0 === 'guest' ? ' required' : '') + '></div>' +
        '<div class="field" data-for-who="guest"><label for="ls_gphone">Phone</label><input class="input" id="ls_gphone" name="gphone" type="tel" autocomplete="off" placeholder="(204) 555-0100" value="' + esc(g0.phone || '') + '"></div>' +
        '<div class="field" data-for-who="guest"><label for="ls_gemail">Email</label><input class="input" id="ls_gemail" name="gemail" type="email" autocomplete="off" placeholder="name@example.com" value="' + esc(g0.email || '') + '"></div>' +
        '<div class="field span-2 ls-f-pays" data-for-who="member"><label>How will they pay?</label>' + ui.segmented([{ value: 'account', label: 'Charge to account' }, { value: 'shop', label: 'Pay at the golf shop' }], pays0, 'pays') + '<input type="hidden" name="pays" value="' + pays0 + '"></div>' +
        '<div class="span-2 ls-paybox" aria-live="polite"></div>' +
        ui.field({ label: 'Professional', name: 'proId', type: 'select', options: ui.options(P.map(function (p) { return { value: p.id, label: p.firstName + ' ' + p.lastName + ' · ' + p.role }; }), data.proId), required: true }) +
        ui.field({ label: 'Lesson type', name: 'type', type: 'select', options: ui.options(TYPES, data.type), required: true }) +
        ui.field({ label: 'Date', name: 'date', type: 'date', value: data.date, required: true }) +
        ui.field({ label: 'Start time', name: 'time', type: 'select', options: ui.options(times, data.time), required: true }) +
        '<div class="field"><label>Duration</label>' + ui.segmented(DURATIONS.map(function (d) { return { value: String(d), label: d + ' min' }; }), String(data.duration), 'duration') + '<input type="hidden" name="duration" value="' + data.duration + '"></div>' +
        ui.field({ label: 'Price', name: 'price', type: 'number', value: isEdit ? l.price : priceFor(data.type, data.proId, data.duration), min: 0, step: 5, required: true, hint: 'From the rate card. Adjust for courtesy lessons.' }) +
        '<div class="span-2 ls-pkbox" aria-live="polite" hidden></div>' +
        repeatHTML +
        ui.field({ label: 'Notes', name: 'notes', type: 'textarea', value: data.notes, placeholder: 'Focus areas, equipment, follow-ups', span2: true }) +
        (isEdit ? notesHTML(l) : '') +
        '</div></form>';
      const actions = [];
      if (isEdit) actions.push({ label: 'Cancel lesson', kind: 'danger', icon: 'trash', onClick: function (api) { cancelLesson(l, api); return false; } });
      actions.push({ label: isEdit ? 'Close' : 'Cancel', kind: 'ghost' });
      if (isEdit) actions.push({ label: 'Mark completed', kind: 'brass', icon: 'check', onClick: function () { const v = check(); if (!v) return false; return completeLesson(l.id, function () { return save(true); }, v); } });
      actions.push({ label: isEdit ? 'Save changes' : 'Book lesson', kind: 'primary', icon: 'check', onClick: function () { return save(false); } });
      const m = ui.modal({ eyebrow: isEdit ? 'Scheduled · ' + fmt.dateShort(l.date) + (l.seriesId ? ' · Weekly series' : '') : 'Academy booking', title: isEdit ? l.type + ' with ' + proFirst(l.proId) : 'Book lesson', size: 'lg', body: body, actions: actions });
      m.el.classList.add('ls-modal');
      const form = ui.$('form', m.body);
      wireNotes(m.body);
      let priceTouched = isEdit;
      /* Package state: pkChecked is the "Use <package>" box (on by default for a new booking; an edit keeps what the
         lesson has); pkPick the package chosen when more than one covers the lesson; pricePrev the price the field had
         before a package set it to zero, put back when the package is not used. */
      let pkChecked = isEdit ? !!l.packageId : true, pkPick = isEdit ? l.packageId || null : null, pricePrev = null, lastBase = null;
      const overrides = {}; let pickFor = null;
      function pkActive() { return form.classList.contains('ls-pk-on'); }
      function reprice() {
        const p = priceFor(form.type.value, form.proId.value, +form.duration.value);
        if (pkActive()) { if (!priceTouched) pricePrev = p; return; }
        if (!priceTouched) form.price.value = p;
      }
      function repaint() { if (isEdit) paintPkg(); else paintRep(); }
      ui.on(form, 'click', '.segmented button', function (e, b) {
        const seg = b.closest('.segmented'); ui.$$('button', seg).forEach(function (x) { x.classList.toggle('active', x === b); });
        form[seg.dataset.name].value = b.dataset.value; reprice();
        if (seg.dataset.name === 'who' || seg.dataset.name === 'pays') syncWho(); else repaint();
      });
      form.price.addEventListener('input', function () { priceTouched = true; });
      form.addEventListener('change', function (e) {
        const n = e.target.name;
        if (n === 'type' && !isEdit) { const d = TYPE_DUR[form.type.value] || 60; form.duration.value = d; ui.$$('.segmented[data-name=duration] button', form).forEach(function (x) { x.classList.toggle('active', +x.dataset.value === d); }); }
        if (n === 'type' || n === 'proId') reprice();
        if (n === 'usePkg') { pkChecked = e.target.checked; paintPkg(); return; }
        if (n === 'repeat') { if (e.target.checked && !pickFor) pickFor = null; paintRep(); return; }
        if (['memberId', 'type', 'proId', 'date', 'time'].indexOf(n) >= 0) repaint();
      });
      /* Member or non-member, and how a member pays: show the matching fields and the payment box. */
      function curWho() { return form.who.value === 'guest' ? 'guest' : 'member'; }
      function curShop() { return curWho() === 'guest' || (form.pays.value === 'shop' && !pkActive()); }
      function syncWho() {
        const w = curWho();
        ui.$$('[data-for-who]', form).forEach(function (x) { x.hidden = x.dataset.forWho !== w; });
        form.memberId.required = w === 'member'; form.gname.required = w === 'guest';
        ui.$$('[data-for-who] .invalid', form).forEach(function (x) { x.classList.remove('invalid'); });
        ui.$$('[data-for-who] .field-error', form).forEach(function (x) { x.remove(); });
        repaint();
      }
      function repOn() { return !isEdit && !!form.repeat && form.repeat.checked; }
      function paintPay() {
        const box = ui.$('.ls-paybox', form); let h = '';
        if (isEdit && l.paid && l.shopPay) {
          const rc = l.shopPay.receiptId ? S.find('receipts', l.shopPay.receiptId) : null;
          h = '<div class="ls-pay-state is-paid">' + Club.icon('check') + '<div><strong>Paid at the golf shop</strong><span>' + esc(paidLine(l.shopPay) + (rc ? ' · Receipt ' + rc.no : '')) + '</span></div>' +
            '<button type="button" class="btn btn-sm btn-ghost" data-lsp="refund">Refund payment</button></div>';
        } else if (pkActive()) {
          h = '<p class="field-hint ls-pay-hint">Nothing to pay: the lesson comes out of the member’s package.</p>';
        } else if (curShop()) {
          h = '<div class="ls-pay-state">' + Club.icon('card') + '<div><strong>' + (curWho() === 'guest' ? 'Non-members pay at the golf shop' : 'Paid at the golf shop') + '</strong><span>' + (repOn() ? 'Card, cash or gift card, paid for each lesson when it is completed.' : 'Card, cash or gift card. Take it now, or when the lesson is completed.') + '</span></div>' +
            (repOn() ? '' : '<button type="button" class="btn btn-sm" data-lsp="take">' + (isEdit ? 'Take payment' : 'Book and take payment') + '</button>') + '</div>';
        } else h = '<p class="field-hint ls-pay-hint">The lesson fee posts to the member’s account when the lesson is marked completed.</p>';
        box.innerHTML = h;
      }

      /* ---- Use a package: the member's packages that cover this lesson (type, length, pro, date, lessons left) ---- */
      function pkShape() { return { type: form.type.value, duration: +form.duration.value, proId: form.proId.value, date: form.date.value }; }
      function pkList() {
        if (curWho() !== 'member' || !form.memberId.value || (isEdit && l.paid)) return [];
        return LP.usable(form.memberId.value, pkShape(), isEdit ? l.id : null);
      }
      function paintPkg() {
        const box = ui.$('.ls-pkbox', form), list = pkList();
        if (!list.some(function (x) { return x.id === pkPick; })) pkPick = list.length ? list[0].id : null;
        if (!list.length) { box.hidden = true; box.innerHTML = ''; applyPkg(null); return; }
        const mp = LP.get(pkPick);
        let note = 'Uses one lesson instead of charging the price. Cancelling the lesson gives it back to the package.';
        const ws = repOn() ? repWeeks().filter(function (w) { return !w.why; }) : null;
        if (ws && ws.length > 1) {
          const k = Math.min(LP.remaining(mp), ws.filter(function (w) { return !LP.whyNot(mp, Object.assign(pkShape(), { date: w.date }), null); }).length);
          note = k >= ws.length ? 'Uses ' + ws.length + ' lessons from the package, one for each week.' : 'Uses the package for ' + plural(k, 'lesson') + ' of these ' + ws.length + '; the rest are charged at the rate card price.';
        }
        box.hidden = false;
        box.innerHTML = '<label class="check ls-pk-use"><input type="checkbox" name="usePkg"' + (pkChecked ? ' checked' : '') + '><span class="ls-pk-lab"><b>Use ' + esc(mp.name) + '</b><span class="ls-pk-left">' + pkgBar(mp) + '<span>' + esc(pkgLeft(mp)) + '</span></span></span></label>' +
          (list.length > 1 ? '<div class="ls-pk-choose" role="group" aria-label="Package to use">' + list.map(function (x) { return '<button type="button" class="ls-pk-opt' + (x.id === pkPick ? ' on' : '') + '" data-pk="' + esc(x.id) + '" aria-pressed="' + (x.id === pkPick) + '">' + esc(x.name) + '</button>'; }).join('') + '</div>' : '') +
          '<p class="field-hint">' + esc(note) + '</p>';
        applyPkg(pkChecked ? mp : null);
      }
      function applyPkg(mp) {
        const was = pkActive(), price = form.price;
        form.classList.toggle('ls-pk-on', !!mp);
        if (mp && !was) { pricePrev = price.value; price.value = 0; price.readOnly = true; price.setAttribute('aria-readonly', 'true'); }
        else if (!mp && was) {
          price.readOnly = false; price.removeAttribute('aria-readonly');
          price.value = pricePrev != null && +pricePrev > 0 ? pricePrev : priceFor(form.type.value, form.proId.value, +form.duration.value); pricePrev = null;
        }
        const pf = ui.$('.ls-f-pays', form); if (pf) pf.hidden = curWho() !== 'member' || !!mp;
        paintPay();
      }
      ui.on(form, 'click', '.ls-pk-opt', function (e, b) { pkPick = b.dataset.pk; pkChecked = true; paintPkg(); });

      /* ---- Repeat weekly ---- */
      function repWeeks() {
        const n = +(form.weeks && form.weeks.value) || 6, base = form.date.value, t0 = form.time.value, dur = +form.duration.value, pro = form.proId.value;
        const mid = curWho() === 'member' ? form.memberId.value || null : null;
        const out = [];
        if (!validDate(base)) return out;
        for (let k = 0; k < n; k++) {
          const date = Club.date.addDays(base, 7 * k), time = overrides[date] || t0;
          out.push({ date: date, time: time, moved: time !== t0, why: weekWhy({ date: date, time: time }, mid, pro, dur) });
        }
        return out;
      }
      function openTimes(date) {
        const dur = +form.duration.value, pro = form.proId.value, mid = curWho() === 'member' ? form.memberId.value || null : null, out = [];
        for (let mm = DAY_START; mm + dur <= DAY_END; mm += 15) if (!weekWhy({ date: date, time: toHM(mm) }, mid, pro, dur)) out.push(toHM(mm));
        return out;
      }
      function setBookLabel() {
        const b = ui.$('.modal-foot .btn-primary span', m.el); if (!b || isEdit) return;
        if (!repOn()) { b.textContent = 'Book lesson'; return; }
        const n = repWeeks().filter(function (w) { return !w.why; }).length;
        b.textContent = 'Book ' + plural(n, 'lesson');
      }
      function paintRep() {
        if (isEdit) { paintPkg(); return; }
        const on = repOn(), box = ui.$('.ls-rep', form), pro = Club.staff.get(form.proId.value);
        box.classList.toggle('on', on);
        ui.$('.ls-rep-n', form).hidden = !on; ui.$('.ls-rep-body', form).hidden = !on;
        ui.$('.ls-rep-sub', form).textContent = validDate(form.date.value) ? 'Every ' + dayName(form.date.value) + ' at ' + fmt.time(form.time.value) + ' with ' + (pro ? pro.firstName : 'the professional') : 'Every week at the same time';
        if (!on) { pickFor = null; setBookLabel(); paintPkg(); return; }
        const ws = repWeeks();
        ui.$('.ls-rep-weeks', form).innerHTML = ws.map(function (w) {
          const state = w.why ? w.why.short : w.moved ? fmt.time(w.time) : 'Free';
          return '<button type="button" role="listitem" class="ls-rep-w' + (w.why ? ' clash' : '') + (w.moved && !w.why ? ' moved' : '') + (pickFor === w.date ? ' picking' : '') + '" data-rep="' + w.date + '" aria-label="' + esc(fmt.dateLong(w.date) + ': ' + (w.why ? w.why.short + ', skipped. Pick another time' : (w.moved ? 'booked at ' + fmt.time(w.time) : 'free') + '. Pick another time')) + '"><b>' + esc(fmt.dateShort(w.date)) + '</b><span>' + esc(state) + '</span></button>';
        }).join('');
        ui.$('.ls-rep-warn', form).innerHTML = ws.filter(function (w) { return w.why; }).map(function (w) {
          return '<p>' + esc(w.why.text + ' It will be skipped, or ') + '<button type="button" class="ls-link" data-rep-pick="' + w.date + '">pick another time for ' + esc(fmt.dateShort(w.date)) + '</button>.</p>';
        }).join('');
        const pk = ui.$('.ls-rep-pick', form);
        if (pickFor && ws.some(function (w) { return w.date === pickFor; })) {
          const opts = openTimes(pickFor), t0 = form.time.value;
          pk.hidden = false;
          pk.innerHTML = '<div class="ls-rep-pick-h"><span>' + esc('Open times with ' + (pro ? pro.firstName : 'the professional') + ' on ' + fmt.dateLong(pickFor)) + '</span><button type="button" class="ls-link" data-rep-close>Done</button></div>' +
            (opts.length ? '<div class="ls-rep-times" role="group" aria-label="Open times">' + opts.map(function (t) { const on2 = (overrides[pickFor] || t0) === t; return '<button type="button" class="ls-rep-t' + (on2 ? ' on' : '') + '" data-rep-time="' + t + '" aria-pressed="' + on2 + '">' + esc(fmt.time(t)) + '</button>'; }).join('') + '</div>'
              : '<p class="muted">No open time that day for a ' + (+form.duration.value) + '-minute lesson. The week will be skipped.</p>');
        } else { pickFor = null; pk.hidden = true; pk.innerHTML = ''; }
        setBookLabel(); paintPkg();
      }
      if (!isEdit) {
        ui.on(form, 'click', '[data-rep], [data-rep-pick]', function (e, b) { const d = b.dataset.rep || b.dataset.repPick; pickFor = pickFor === d && b.dataset.rep ? null : d; paintRep(); const t = ui.$('.ls-rep-t.on, .ls-rep-t', form); if (t && e.detail === 0) t.focus(); });
        ui.on(form, 'click', '[data-rep-time]', function (e, b) { if (b.dataset.repTime === form.time.value) delete overrides[pickFor]; else overrides[pickFor] = b.dataset.repTime; paintRep(); });
        ui.on(form, 'click', '[data-rep-close]', function () { pickFor = null; paintRep(); });
      }

      ui.on(form, 'click', '[data-lsp]', function (e, b) {
        if (b.dataset.lsp === 'take') {
          const doc = check(); if (!doc) return;
          m.close();
          takePay(doc, function (pay) {
            let saved = null;
            const rec = Club.undo.track(function () { saved = write(doc); recordPay(saved, pay); return saved; });
            state.flash = saved.id; state.day = saved.date; phonePro = saved.proId;
            undoOffer((isEdit ? 'Payment of ' : 'Lesson booked and ') + (isEdit ? fmt.money(pay.total) + ' recorded for ' + studentName(saved) : fmt.money(pay.total) + ' paid at the golf shop'), rec, { after: afterUndo, undone: isEdit ? 'Payment undone' : 'Booking and payment undone' });
            if (week.indexOf(saved.date) < 0) Club.app.go('lessons/' + saved.date); else refresh();
          });
        } else if (b.dataset.lsp === 'refund') {
          if (dayClosed()) { ui.toast('Today is closed in Accounting. Reopen the day to refund the lesson payment.', 'bad'); return; }
          ui.confirm({ title: 'Refund this payment?', text: fmt.money(l.shopPay.total) + ' paid at the golf shop for ' + studentName(l) + '’s lesson. A credit receipt is made' + (l.shopPay.gift && l.shopPay.gift.amount > 0 ? ' and the gift card part goes back on the card' : '') + '. The lesson stays booked.', confirmLabel: 'Refund payment', danger: true }).then(function (ok) {
            if (!ok) return;
            m.close();
            let back = 0;
            const rec = Club.undo.track(function () { back = refundPay(S.find('lessons', l.id)); });
            state.flash = l.id;
            undoOffer(fmt.money(back) + ' refunded to ' + studentName(l), rec, { after: again, undone: 'Refund undone' });
            refresh();
          });
        }
      });
      syncWho();
      /** Validate the form; returns the lesson's values, or false (errors shown). */
      function check() {
        const al = ui.$('.ls-alert', form); al.hidden = true;
        ui.$$('.invalid', form).forEach(function (x) { x.classList.remove('invalid'); });
        if (!ui.validate(form)) return false;
        const f = ui.formData(form); f.duration = +f.duration;
        const guest = f.who === 'guest';
        if (guest) f.memberId = null;
        const errs = [];
        const mem = guest ? null : Club.members.get(f.memberId);
        if (mem && mem.status === 'suspended') errs.push(memberName(f.memberId) + ' is suspended and cannot book lessons.');
        const gname = String(f.gname || '').replace(/\s+/g, ' ').trim(), gemail = String(f.gemail || '').trim().toLowerCase();
        if (guest && gname.length < 2) { errs.push('Enter the non-member’s name.'); form.gname.classList.add('invalid'); }
        if (guest && gemail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(gemail)) { errs.push('Check the email address.'); form.gemail.classList.add('invalid'); }
        const pk = !guest && pkActive() ? LP.get(pkPick) : null;
        const pays = guest ? 'shop' : pk ? 'account' : (f.pays === 'shop' ? 'shop' : 'account');
        if (isEdit && l.paid) {
          if (pays === 'account') errs.push('This lesson is already paid at the golf shop. Refund the payment before charging it to the account.');
          if (r2(f.price) !== r2(l.price)) errs.push('This lesson is already paid at the golf shop. Refund the payment before changing the price.');
        }
        const rep = repOn();
        if (!validDate(f.date)) errs.push('Choose a valid date.');
        else if (!rep && (!isEdit || f.date !== l.date || f.time !== l.time) && (f.date < today || (f.date === today && toMin(f.time) < nowMin()))) errs.push('That time has already passed. Choose a later slot.');
        if (f.price == null || f.price < 0) { errs.push('Enter a price of zero or more.'); form.price.classList.add('invalid'); }
        if (pk && !rep) { const why = LP.whyNot(pk, { type: f.type, duration: f.duration, proId: f.proId, date: f.date }, isEdit ? l.id : null); if (why) errs.push(why); }
        if (rep && validDate(f.date) && !repWeeks().some(function (w) { return !w.why; })) errs.push('Every week in the series clashes. Pick other times, or turn off Repeat weekly.');
        const c = rep ? [] : conflicts(f, isEdit ? l.id : null);
        if (c.length) { form.time.classList.add('invalid'); }
        const all = errs.concat(c);
        if (all.length) { al.innerHTML = Club.icon('alert') + '<div>' + all.map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('') + '</div>'; al.hidden = false; al.scrollIntoView({ block: 'nearest' }); return false; }
        /* A non-member with an online golfer account (same email) gets the receipt there too. */
        const pp = guest && gemail ? (S.all('publicPlayers') || []).find(function (x) { return x && String(x.email || '').toLowerCase() === gemail; }) : null;
        /* The price for a week of a series that the package cannot cover (it ran out or expired). */
        lastBase = pk ? (pricePrev != null && +pricePrev > 0 ? +pricePrev : priceFor(f.type, f.proId, f.duration)) : f.price;
        const doc = { date: f.date, time: f.time, duration: f.duration, proId: f.proId, memberId: guest ? null : f.memberId, type: f.type, price: pk ? 0 : f.price, notes: f.notes, pays: pays,
          packageId: pk ? pk.id : null, guest: guest ? { name: gname, phone: String(f.gphone || '').trim(), email: gemail, publicPlayerId: pp ? pp.id : null } : null };
        if (isEdit) doc.lessonNotes = String(f.lessonNotes || '').trim();
        return doc;
      }
      /* A lesson on a package is counted in its `used` list: a new booking takes one, an edit that changes the package
         (or stops using one) gives the old one back. Call inside the save's Undo record. */
      function write(doc) {
        if (isEdit) {
          const oldPk = (S.find('lessons', l.id) || l).packageId || null;   /* read before the update changes the record */
          const saved = S.update('lessons', l.id, doc);
          if (oldPk && oldPk !== doc.packageId) LP.giveBack(oldPk, l.id);
          if (doc.packageId) LP.take(doc.packageId, l.id);
          return saved;
        }
        const saved = S.insert('lessons', Object.assign({}, doc, { status: 'scheduled', charged: false }));
        if (doc.packageId) LP.take(doc.packageId, saved.id);
        return saved;
      }
      /* Undo of a change to a booked lesson shows it back where it was (its old day and pro), even in another week. */
      const was = isEdit ? { id: l.id, date: l.date, proId: l.proId } : null;
      const afterUndo = isEdit ? function () { follow(was); } : again;
      function save(quiet) {
        const doc = check(); if (!doc) return false;
        if (repOn()) return saveSeries(doc);
        const f = doc;
        /* quiet: Mark completed saves first, inside the completion's own Undo record. */
        const saved = quiet ? write(doc) : undoRun(function () { return write(doc); }, { message: isEdit ? 'Lesson updated' : 'Lesson booked with ' + proFirst(f.proId) + ' on ' + fmt.dateShort(f.date) + ' at ' + fmt.time(f.time) + (f.packageId ? ', from ' + LP.get(f.packageId).name : ''),
          after: afterUndo, undone: isEdit ? 'Lesson changes undone' : 'Booking removed' });
        state.flash = saved.id; state.day = f.date; phonePro = f.proId;   /* the day view follows the lesson to its day (and, on a phone, its pro) */
        if (week.indexOf(f.date) < 0) { m.close(); Club.app.go('lessons/' + f.date); return; }
        if (proFilter !== 'all' && proFilter !== f.proId) proFilter = 'all';
        refresh();
      }
      /** Book every free week of the series (each at its own time where one was picked) in one Undo record. */
      function saveSeries(doc) {
        const all = repWeeks(), ws = all.filter(function (w) { return !w.why; }), skipped = all.length - ws.length;
        const sid = S.uid('lsr'), pkName = doc.packageId ? LP.get(doc.packageId).name : '', base = lastBase;
        let fromPk = 0;
        const list = undoRun(function () {
          return ws.map(function (w) {
            const d = Object.assign({}, doc, { date: w.date, time: w.time, seriesId: sid });
            if (d.packageId && LP.whyNot(LP.get(d.packageId), d, null)) { d.packageId = null; d.price = base; }
            if (d.packageId) fromPk++;
            return write(d);
          });
        }, { message: function (res) {
          return plural(res.length, 'lesson') + ' booked with ' + proFirst(doc.proId) + ', ' + dayName(ws[0].date) + 's from ' + fmt.dateShort(ws[0].date) +
            (skipped ? ' (' + plural(skipped, 'week') + ' skipped)' : '') + (fromPk ? '. ' + fromPk + ' from ' + pkName : '');
        }, after: again, undone: 'Series booking removed' });
        const first = list[0];
        state.flash = first.id; state.day = first.date; phonePro = first.proId;
        if (week.indexOf(first.date) < 0) { m.close(); Club.app.go('lessons/' + first.date); return; }
        if (proFilter !== 'all' && proFilter !== first.proId) proFilter = 'all';
        refresh();
      }
    }

    function openLessonDetail(l) {
      const g = l.guest || {};
      const pk = l.packageId ? LP.get(l.packageId) : null;
      const whoHTML = l.memberId ? '<dt>Member</dt><dd><a href="#/members/' + esc(l.memberId) + '">' + esc(memberName(l.memberId)) + '</a></dd>'
        : '<dt>Non-member</dt><dd>' + esc(studentName(l)) + ([g.phone, g.email].filter(Boolean).length ? '<div class="muted">' + esc([g.phone, g.email].filter(Boolean).join(' · ')) + '</div>' : '') + '</dd>';
      const rc = l.paid && l.shopPay && l.shopPay.receiptId ? S.find('receipts', l.shopPay.receiptId) : null;
      const payHTML = '<dt>Payment</dt><dd>' + (l.packageId ? 'From a lesson package' : !atShop(l) ? 'Charged to the member’s account' : l.paid && l.shopPay ? esc(paidLine(l.shopPay) + (rc ? ' · Receipt ' + rc.no : '')) : l.status === 'cancelled' ? 'Nothing paid' : ui.badge('Still to pay at the golf shop', 'warn')) + '</dd>';
      const priceHTML = l.packageId ? (pk ? '<button type="button" class="ls-link" data-pk-open="' + esc(pk.id) + '">Covered by ' + esc(pk.name) + '</button>' : 'Covered by a lesson package') : fmt.money(l.price);
      const note = l.packageId ? (l.status === 'completed' ? 'This lesson came out of a lesson package, so nothing was charged for it. Back to booked keeps it on the package.' : 'This lesson was cancelled and went back to the package.')
        : l.status === 'completed' ? (atShop(l) ? 'This lesson is paid at the golf shop. Back to booked keeps the payment; refund it here if needed.' : 'The lesson fee was posted to the member’s account when it was completed. Back to booked reverses it with a credit.') : 'This lesson was cancelled and no fee was charged.';
      const body = '<dl class="kv ls-detail">' + whoHTML + '<dt>Professional</dt><dd>' + esc(Club.staff.name(l.proId)) + '</dd><dt>When</dt><dd>' + esc(fmt.dateLong(l.date)) + ', ' + range(l.time, l.duration) + '</dd><dt>Price</dt><dd>' + priceHTML + '</dd>' + payHTML + '<dt>Status</dt><dd>' + (l.status === 'completed' ? ui.badge('Completed', 'good') : ui.badge('Cancelled', 'bad')) + '</dd>' + (l.notes ? '<dt>Notes</dt><dd>' + esc(l.notes) + '</dd>' : '') + '</dl>' +
        '<p class="muted ls-detail-note">' + note + '</p>' +
        '<form class="ls-form ls-notes-form" novalidate><div class="form-grid">' + notesHTML(l) + '</div></form>';
      const actions = [{ label: 'Close', kind: 'ghost' }];
      let primary = false;
      if (l.paid && l.shopPay) actions.push({ label: 'Refund payment', kind: 'ghost', onClick: function () {
        if (dayClosed()) { ui.toast('Today is closed in Accounting. Reopen the day to refund the lesson payment.', 'bad'); return false; }
        ui.confirm({ title: 'Refund this payment?', text: fmt.money(l.shopPay.total) + ' paid at the golf shop for ' + studentName(l) + '’s lesson. A credit receipt is made.', confirmLabel: 'Refund payment', danger: true }).then(function (ok) {
          if (!ok) return; let back = 0;
          const rec = Club.undo.track(function () { back = refundPay(S.find('lessons', l.id)); });
          state.flash = l.id; undoOffer(fmt.money(back) + ' refunded to ' + studentName(l), rec, { after: again, undone: 'Refund undone' }); refresh();
        });
      } });
      if (l.status === 'completed' && atShop(l) && !l.paid && +l.price > 0) { primary = true; actions.push({ label: 'Take payment', kind: 'primary', icon: 'check', onClick: function () {
        takePay(l, function (pay) {
          const rec = Club.undo.track(function () { recordPay(S.find('lessons', l.id), pay); });
          state.flash = l.id; undoOffer('Payment of ' + fmt.money(pay.total) + ' recorded for ' + studentName(l), rec, { after: again, undone: 'Payment undone' }); refresh();
        });
      } }); }
      /* Step back for later corrections: a completed lesson returns to booked and its posted fee is reversed. */
      if (l.status === 'completed') actions.push({ label: 'Back to booked', kind: 'ghost', icon: 'refresh', onClick: function () { return uncompleteLesson(l.id); } });
      if (l.status === 'cancelled' && (l.date > today || (l.date === today && toMin(l.time) > nowMin()))) { primary = true; actions.push({ label: 'Restore lesson', kind: 'primary', onClick: function () {
        const c = conflicts(l, l.id); if (c.length) { ui.toast(c[0], 'bad'); return false; }
        /* A lesson on a package takes one from it again; when it no longer can (used up, expired), it is restored at the rate card price. */
        let why = '', price = 0;
        undoRun(function () {
          const cur = S.find('lessons', l.id), patch = { status: 'scheduled' };
          if (cur.packageId) { why = LP.whyNot(LP.get(cur.packageId), cur, null) || ''; if (why) { price = priceFor(cur.type, cur.proId, cur.duration); patch.packageId = null; patch.price = price; } }
          const res = S.update('lessons', l.id, patch);
          if (res.packageId) LP.take(res.packageId, res.id);
          return res;
        }, { message: function (res) { return 'Lesson restored' + (res && res.packageId ? '. It uses ' + LP.get(res.packageId).name + ' again' : why ? '. ' + why + ' It is charged at ' + fmt.money(price) : ''); }, after: again, undone: 'Lesson cancelled again' });
        state.flash = l.id; refresh();
      } }); }
      actions.push({ label: 'Save notes', kind: primary ? '' : 'primary', icon: 'check', onClick: function (api) {
        const ta = ui.$('textarea[name=lessonNotes]', api.body), v = String(ta.value || '').trim(), cur = S.find('lessons', l.id);
        if (!cur) return;
        if (v === String(cur.lessonNotes || '').trim()) { ui.toast('No changes to the notes'); return; }
        undoRun(function () { return S.update('lessons', l.id, { lessonNotes: v }); }, { message: v ? 'Lesson notes saved' : 'Lesson notes cleared', after: again, undone: 'Lesson notes restored' });
      } });
      const md = ui.modal({ eyebrow: l.status === 'completed' ? 'Completed lesson' : 'Cancelled lesson', title: l.type, body: body, size: 'lg', actions: actions });
      md.el.classList.add('ls-modal');
      wireNotes(md.body);
      ui.on(md.body, 'click', '[data-pk-open]', function (e, b) { packageDetail(b.dataset.pkOpen); });
    }

    /** Complete a lesson and post its fee. pre: a save to run first in the same Undo record (false stops); v: the values
        that save will write (the form's), so a golf shop lesson is paid for at its new price.
        A lesson paid at the golf shop and not paid yet opens the till first: completing it takes the payment. */
    function completeLesson(id, pre, v) {
      const l0 = S.find('lessons', id); if (!l0 || l0.status !== 'scheduled') return;
      const val = v || l0;
      if (atShop(val) && !l0.paid && +val.price > 0) {
        takePay(Object.assign({}, l0, val), function (pay) { finishComplete(id, pre, pay); });
        return;
      }
      /* Credit policy: a late account needs the GM's OK (or the GM's PIN) before the fee goes on it (Club.billing.staffChargeGuard). */
      if (!atShop(val) && !l0.charged && +val.price > 0 && Club.billing && Club.billing.staffChargeGuard && !Club.billing.staffChargeGuard(l0.memberId, function () { completeLesson(id, pre, v); })) return;
      return finishComplete(id, pre, null);
    }
    function finishComplete(id, pre, pay) {
      const l0 = S.find('lessons', id); if (!l0 || l0.status !== 'scheduled') return;
      let posted = null;
      const rec = Club.undo.track(function () {
        if (pre && pre() === false) return false;
        const l = S.find('lessons', id); if (!l || l.status !== 'scheduled') return false;
        if (pay) recordPay(l, pay);
        else if (!atShop(l) && !l.charged && +l.price > 0) posted = Club.chargeMember(l.memberId, { description: l.type + ' with ' + Club.staff.name(l.proId) + ' (' + l.duration + ' min)', category: 'Lessons', amount: l.price, source: 'lessons', refId: l.id, date: l.date, title: 'Lesson' });
        S.update('lessons', id, { status: 'completed', charged: !!posted || !!l.charged });
        return true;
      });
      if (rec.result !== true) return false;
      state.flash = id; refresh();
      undoOffer('Lesson completed' + (posted ? '. ' + fmt.money(posted.amount) + ' posted to ' + memberName(l0.memberId) : pay ? '. ' + fmt.money(pay.total) + ' paid at the golf shop' : ''), rec, { after: again, undone: 'Lesson back to booked' });
    }
    /** Completed back to booked: the fee posted for it is reversed with a credit receipt (nothing is deleted). */
    function uncompleteLesson(id) {
      const l = S.find('lessons', id); if (!l || l.status !== 'completed') return;
      const fees = S.where('charges', function (c) { return c.source === 'lessons' && c.refId === id && +c.amount > 0 && !c.reversedBy; });
      if (fees.length && dayClosed()) { ui.toast('Today is closed in Accounting. Reopen the day to reverse the lesson fee.', 'bad'); return false; }
      let credited = 0;
      const rec = Club.undo.track(function () {
        fees.forEach(function (c) { if (Club.undo.reverseCharge(c.id, { title: 'Lesson correction' })) credited += +c.amount; });
        /* Older lessons were marked charged without a ledger entry: they stay marked so completing again does not bill twice. */
        S.update('lessons', id, { status: 'scheduled', charged: fees.length ? false : !!l.charged });
      });
      state.flash = id; refresh();
      undoOffer(studentName(l) + '’s lesson is back to booked' + (credited ? '. ' + fmt.money(credited) + ' credited back' : ''), rec, { after: again, undone: 'Lesson completed again' });
    }
    /** Cancel a lesson. One in a weekly series with lessons booked after it asks "Just this lesson" or "This and the
        rest of the series". One Undo restores everything the cancel did (refunds, package lessons given back). */
    function cancelLesson(l, api) {
      const cur0 = S.find('lessons', l.id) || l;
      const rest = cur0.seriesId ? S.where('lessons', function (x) { return x.seriesId === cur0.seriesId && x.id !== cur0.id && x.status === 'scheduled' && (x.date + x.time) > (cur0.date + cur0.time); })
        .sort(function (a, b) { return (a.date + a.time).localeCompare(b.date + b.time); }) : [];
      const paidOf = function (list) { return list.reduce(function (a, x) { return a + (x.paid && x.shopPay ? r2(x.shopPay.total) : 0); }, 0); };
      const what = l.type + ' for ' + studentName(l) + ' with ' + Club.staff.name(l.proId) + ', ' + fmt.dateShort(l.date) + ' at ' + fmt.time(l.time) + '. ';
      if (!rest.length) {
        const paid = paidOf([cur0]);
        if (paid && dayClosed()) { ui.toast('Today is closed in Accounting. Reopen the day to refund the lesson payment.', 'bad'); return; }
        const pk = cur0.packageId ? LP.get(cur0.packageId) : null;
        ui.confirm({ title: 'Cancel this lesson?', text: what + (paid ? 'The ' + fmt.money(paid) + ' paid at the golf shop is refunded with a credit receipt.' : pk ? 'The lesson goes back to ' + pk.name + '.' : 'No fee will be charged.'), confirmLabel: 'Cancel lesson', danger: true }).then(function (ok) {
          if (ok) cancelSet([cur0], api);
        });
        return;
      }
      const all = [cur0].concat(rest), last = rest[rest.length - 1];
      function go(list) {
        if (paidOf(list) && dayClosed()) { ui.toast('Today is closed in Accounting. Reopen the day to refund the lesson payment.', 'bad'); return false; }
        cancelSet(list, api);
      }
      const q = ui.modal({ eyebrow: 'Weekly series', title: 'Cancel this lesson?', body: '<p class="ink-2">' + esc(what + 'It is part of a weekly series with ' + plural(rest.length, 'more lesson') + ' booked after it, to ' + fmt.dateShort(last.date) + '.') + '</p>' +
        (paidOf(all) ? '<p class="muted">' + esc('Lessons paid at the golf shop are refunded with a credit receipt.') + '</p>' : '') + (all.some(function (x) { return x.packageId; }) ? '<p class="muted">Lessons from a package go back to the package.</p>' : ''),
        actions: [
          { label: 'Keep lessons', kind: 'ghost' },
          { label: 'Just this lesson', onClick: function () { return go([cur0]); } },
          { label: 'This and the rest of the series', kind: 'danger', onClick: function () { return go(all); } }
        ] });
      q.el.classList.add('ls-modal', 'ls-series-q');
    }
    function cancelSet(list, api) {
      let paid = 0, back = 0, n = 0;
      undoRun(function () {
        list.forEach(function (x) {
          const cur = S.find('lessons', x.id); if (!cur || cur.status !== 'scheduled') return;
          if (cur.paid) paid += refundPay(cur);
          if (cur.packageId) { LP.giveBack(cur.packageId, cur.id); back++; }
          S.update('lessons', cur.id, { status: 'cancelled' }); n++;
        });
      }, { message: function () {
        return (n > 1 ? plural(n, 'lesson') + ' cancelled' : 'Lesson cancelled') + (paid ? ' and ' + fmt.money(paid) + ' refunded' : '') +
          (back ? '. ' + (back === 1 ? 'One lesson goes' : back + ' lessons go') + ' back to the package' : '');
      }, after: again, undone: function () { return n > 1 ? plural(n, 'lesson') + ' restored' : 'Lesson restored'; } });
      if (api) api.close(); refresh();
    }

    /* ---- rate card ---- */
    function openRates() {
      const r = rates();
      const body = '<form class="ls-form" novalidate><div class="label-caps ls-fhead">Hourly rate by lesson type</div><div class="form-grid">' +
        TYPES.map(function (t, i) { return ui.field({ label: t, name: 'rate_' + i, type: 'number', value: r.rates[t], min: 0, step: 5, required: true }); }).join('') +
        '</div><div class="label-caps ls-fhead">Professional premium</div><div class="form-grid">' +
        P.map(function (p) { return ui.field({ label: p.firstName + ' ' + p.lastName, name: 'prem_' + p.id, type: 'number', value: Math.round(((r.premium[p.id] || 1) - 1) * 100), min: 0, max: 200, step: 5, hint: 'Percent above the base rate' }); }).join('') +
        '</div><p class="muted ls-hint">New rates apply to lessons booked from now on. Existing bookings keep their price.</p></form>';
      const m = ui.modal({ eyebrow: 'Academy pricing', title: 'Rate card', body: body, size: 'lg', actions: [{ label: 'Cancel', kind: 'ghost' }, { label: 'Save rate card', kind: 'primary', icon: 'check', onClick: function () {
        const form = ui.$('form', m.body); if (!ui.validate(form)) return false;
        const f = ui.formData(form); const out = { rates: {}, premium: {} };
        let bad = false;
        TYPES.forEach(function (t, i) { const v = f['rate_' + i]; if (v == null || v < 0) bad = true; out.rates[t] = v; });
        P.forEach(function (p) { const v = f['prem_' + p.id] || 0; if (v < 0) bad = true; out.premium[p.id] = Math.round((1 + v / 100) * 100) / 100; });
        if (bad) { ui.toast('Rates must be zero or more', 'bad'); return false; }
        const rec = Club.undo.track(function () { S.setObj('lessonRates', out); });
        renderRates(); undoOffer('Rate card saved', rec, { check: objGuard('lessonRates'), after: again, undone: 'Rate card changes undone' });
      } }] });
    }

    /* ---- lesson packages (rate card) ---- */
    view.addEventListener('keydown', function (e) {
      const row = e.target.closest && e.target.closest('.ls-pkrow[data-action]');
      if (row && e.target === row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); row.click(); }
    });
    function togglePackage(id) {
      const p = LP.def(id); if (!p) return;
      undoRun(function () { return S.update('lessonPackages', id, { onSale: !p.onSale }); }, { message: p.onSale ? p.name + ' is hidden. Members can no longer buy it' : p.name + ' is on sale', after: again, undone: p.onSale ? p.name + ' is on sale again' : p.name + ' is hidden again' });
      renderRates();
    }
    function openPackage(p) {
      const isEdit = !!p;
      const d = p || { name: '', covers: { type: 'Private lesson', duration: 60, proId: null }, lessons: 5, price: '', expiry: { kind: 'seasonEnd' }, onSale: true };
      const c = d.covers || {}, ex = d.expiry || { kind: 'none' };
      const body = '<form class="ls-form" novalidate><div class="ls-alert" role="alert" hidden></div><div class="form-grid">' +
        ui.field({ label: 'Package name', name: 'name', value: d.name, required: true, span2: true, placeholder: 'e.g. Five private lessons' }) +
        ui.field({ label: 'Lesson type', name: 'type', type: 'select', options: ui.options(TYPES, c.type), required: true }) +
        ui.field({ label: 'Professional', name: 'proId', type: 'select', options: ui.options([{ value: '', label: 'Any professional' }].concat(P.map(function (x) { return { value: x.id, label: x.firstName + ' ' + x.lastName }; })), c.proId || '') }) +
        '<div class="field span-2"><label>Lesson length</label>' + ui.segmented([{ value: '', label: 'Any length' }].concat(DURATIONS.map(function (x) { return { value: String(x), label: x + ' min' }; })), c.duration ? String(c.duration) : '', 'duration') + '<input type="hidden" name="duration" value="' + (c.duration || '') + '"></div>' +
        ui.field({ label: 'Lessons in the package', name: 'lessons', type: 'number', value: d.lessons, min: 1, max: 50, step: 1, required: true }) +
        ui.field({ label: 'Price', name: 'price', type: 'number', value: d.price, min: 0, step: 0.01, required: true, hint: isEdit && d.placeholder ? 'Placeholder price for the demo. Enter the club’s price.' : 'The whole package, in dollars and cents.' }) +
        '<div class="field span-2"><label>Expires</label>' + ui.segmented([{ value: 'none', label: 'No expiry' }, { value: 'seasonEnd', label: 'End of season' }, { value: 'months', label: 'After some months' }], ex.kind, 'expKind') + '<input type="hidden" name="expKind" value="' + esc(ex.kind) + '"></div>' +
        '<div class="field ls-f-months"' + (ex.kind === 'months' ? '' : ' hidden') + '><label for="lp_months">Months after purchase</label><input class="input" id="lp_months" name="months" type="number" min="1" max="24" step="1" value="' + esc(ex.months || 6) + '"></div>' +
        '<div class="field span-2"><label class="check"><input type="checkbox" name="onSale"' + (d.onSale ? ' checked' : '') + '> On sale: members can buy it in the portal and staff can sell it</label></div>' +
        '<p class="span-2 muted ls-hint">A package bought earlier keeps what it covered, its lessons and its expiry date. Changes apply to packages sold from now on.</p>' +
        '</div></form>';
      const actions = [];
      if (isEdit) actions.push({ label: 'Delete package', kind: 'danger', icon: 'trash', onClick: function (api) {
        const held = S.where('memberPackages', function (mp) { return mp.packageId === p.id; }).length;
        ui.confirm({ title: 'Delete ' + p.name + '?', text: 'It comes off the rate card and off sale.' + (held ? ' The ' + plural(held, 'member') + ' who bought it keep their remaining lessons.' : ''), confirmLabel: 'Delete package', danger: true }).then(function (ok) {
          if (!ok) return;
          undoRun(function () { S.remove('lessonPackages', p.id); }, { message: p.name + ' deleted', after: again, undone: p.name + ' restored' });
          api.close(); renderRates();
        });
        return false;
      } });
      actions.push({ label: 'Cancel', kind: 'ghost' });
      if (isEdit && p.onSale) actions.push({ label: 'Sell to member', kind: 'ghost', icon: 'tag', onClick: function () { setTimeout(function () { sellPackage({ packageId: p.id, after: again }); }, 200); } });
      actions.push({ label: isEdit ? 'Save package' : 'Create package', kind: 'primary', icon: 'check', onClick: function () {
        const form = ui.$('form', m.body), al = ui.$('.ls-alert', form); al.hidden = true;
        ui.$$('.invalid', form).forEach(function (x) { x.classList.remove('invalid'); });
        if (!ui.validate(form)) return false;
        const f = ui.formData(form), errs = [];
        const name = String(f.name || '').replace(/\s+/g, ' ').trim();
        if (name.length > 60) { errs.push('Keep the name to 60 characters or fewer.'); form.name.classList.add('invalid'); }
        else if (LP.defs().some(function (x) { return x.id !== (p && p.id) && x.name.toLowerCase() === name.toLowerCase(); })) { errs.push('A package called ' + name + ' already exists.'); form.name.classList.add('invalid'); }
        if (!(f.lessons >= 1) || !Number.isInteger(f.lessons) || f.lessons > 50) { errs.push('Lessons must be a whole number from 1 to 50.'); form.lessons.classList.add('invalid'); }
        if (f.price == null || !(f.price >= 0)) { errs.push('Enter a price of zero or more.'); form.price.classList.add('invalid'); }
        else if (Math.abs(f.price * 100 - Math.round(f.price * 100)) > 1e-6) { errs.push('Enter the price in dollars and cents, such as 475 or 474.50.'); form.price.classList.add('invalid'); }
        const kind = ['none', 'seasonEnd', 'months'].indexOf(f.expKind) >= 0 ? f.expKind : 'none';
        if (kind === 'months' && (!(f.months >= 1) || !Number.isInteger(f.months) || f.months > 24)) { errs.push('Months must be a whole number from 1 to 24.'); form.months.classList.add('invalid'); }
        if (errs.length) { al.innerHTML = Club.icon('alert') + '<div>' + errs.map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('') + '</div>'; al.hidden = false; al.scrollIntoView({ block: 'nearest' }); return false; }
        const doc = { name: name, covers: { type: f.type, duration: f.duration ? +f.duration : null, proId: f.proId || null }, lessons: f.lessons, price: Math.round(f.price * 100) / 100,
          expiry: kind === 'months' ? { kind: 'months', months: f.months } : { kind: kind }, onSale: !!f.onSale, placeholder: false };
        undoRun(function () { return isEdit ? S.update('lessonPackages', p.id, doc) : S.insert('lessonPackages', Object.assign({ id: S.uid('lpk') }, doc)); },
          { message: isEdit ? name + ' saved' : name + ' created' + (doc.onSale ? '. Members can buy it in the portal' : ''), after: again, undone: isEdit ? 'Package changes undone' : 'Package removed' });
        accOpen.rates = true; renderRates();
      } });
      const m = ui.modal({ eyebrow: 'Rate card', title: isEdit ? 'Edit package' : 'New package', body: body, size: 'lg', actions: actions });
      m.el.classList.add('ls-modal');
      const form = ui.$('form', m.body);
      ui.on(form, 'click', '.segmented button', function (e, b) {
        const seg = b.closest('.segmented'); ui.$$('button', seg).forEach(function (x) { x.classList.toggle('active', x === b); });
        form[seg.dataset.name].value = b.dataset.value;
        if (seg.dataset.name === 'expKind') ui.$('.ls-f-months', form).hidden = b.dataset.value !== 'months';
      });
    }

    /* ---- programs ---- */
    function openProgram(p) {
      const isEdit = !!p;
      const d = p || { name: '', coach: P[0] && P[0].id, day: 'Saturday', time: '09:00', duration: 60, weeks: 6, startDate: alignTo(Club.date.fromToday(7), 'Saturday'), capacity: 10, price: 400, level: '', description: '', enrolled: [] };
      const times = []; for (let m = DAY_START; m <= DAY_END - 60; m += 15) times.push({ value: toHM(m), label: fmt.time(toHM(m)) });
      const body = '<form class="ls-form" novalidate><div class="ls-alert" role="alert" hidden></div><div class="form-grid">' +
        ui.field({ label: 'Program name', name: 'name', value: d.name, required: true, span2: true, placeholder: 'e.g. Spring Junior Golf clinic' }) +
        ui.field({ label: 'Coach', name: 'coach', type: 'select', options: ui.options(P.map(function (x) { return { value: x.id, label: x.firstName + ' ' + x.lastName }; }), d.coach), required: true }) +
        ui.field({ label: 'Level', name: 'level', value: d.level, placeholder: 'e.g. Ages 8 to 14' }) +
        ui.field({ label: 'Day', name: 'day', type: 'select', options: ui.options(DAYS.slice(1).concat(['Sunday']), d.day), required: true }) +
        ui.field({ label: 'Start time', name: 'time', type: 'select', options: ui.options(times, d.time), required: true }) +
        ui.field({ label: 'Session length (min)', name: 'duration', type: 'select', options: ui.options(['60', '90', '120'], String(d.duration || 60)) }) +
        ui.field({ label: 'First session', name: 'startDate', type: 'date', value: d.startDate, required: true }) +
        ui.field({ label: 'Weeks', name: 'weeks', type: 'number', value: d.weeks, min: 1, max: 52, step: 1, required: true }) +
        ui.field({ label: 'Capacity', name: 'capacity', type: 'number', value: d.capacity, min: 1, max: 60, step: 1, required: true }) +
        ui.field({ label: 'Program fee', name: 'price', type: 'number', value: d.price, min: 0, step: 5, required: true }) +
        ui.field({ label: 'Description', name: 'description', type: 'textarea', value: d.description, span2: true }) +
        '</div></form>';
      const actions = [];
      if (isEdit) actions.push({ label: 'Delete program', kind: 'danger', icon: 'trash', onClick: function (api) {
        ui.confirm({ title: 'Delete ' + p.name + '?', text: 'The program and its roster of ' + (p.enrolled || []).length + ' members will be removed. Fees already posted stay on member accounts.', confirmLabel: 'Delete program', danger: true }).then(function (ok) {
          if (!ok) return;
          undoRun(function () { S.remove('programs', p.id); }, { message: 'Program deleted', after: again, undone: p.name + ' restored with its roster' });
          api.close(); refresh();
        });
        return false;
      } });
      actions.push({ label: 'Cancel', kind: 'ghost' });
      actions.push({ label: isEdit ? 'Save program' : 'Create program', kind: 'primary', icon: 'check', onClick: function () {
        const form = ui.$('form', m.body); const al = ui.$('.ls-alert', form); al.hidden = true;
        if (!ui.validate(form)) return false;
        const f = ui.formData(form); const errs = [];
        f.duration = +f.duration || 60;
        if (!validDate(f.startDate)) errs.push('Choose a valid first session date.');
        else if (dayName(f.startDate) !== f.day) { errs.push('The first session falls on a ' + dayName(f.startDate) + '. Choose a ' + f.day + ', such as ' + fmt.dateShort(alignTo(f.startDate, f.day)) + '.'); form.startDate.classList.add('invalid'); }
        /* Weeks and places are whole numbers (as the fields' limits say); the fee is dollars and cents. */
        if (!(f.weeks >= 1)) { errs.push('Run the program for at least one week.'); form.weeks.classList.add('invalid'); }
        else if (!Number.isInteger(f.weeks) || f.weeks > 52) { errs.push('Weeks must be a whole number from 1 to 52.'); form.weeks.classList.add('invalid'); }
        if (!(f.capacity >= 1)) { errs.push('Capacity must be at least one place.'); form.capacity.classList.add('invalid'); }
        else if (!Number.isInteger(f.capacity) || f.capacity > 60) { errs.push('Capacity must be a whole number of places from 1 to 60.'); form.capacity.classList.add('invalid'); }
        else if (isEdit && f.capacity < (p.enrolled || []).length) { errs.push('Capacity cannot be below the ' + p.enrolled.length + ' members already enrolled.'); form.capacity.classList.add('invalid'); }
        if (f.price == null || !(f.price >= 0)) { errs.push('Enter a fee of zero or more.'); form.price.classList.add('invalid'); }
        else if (Math.abs(f.price * 100 - Math.round(f.price * 100)) > 1e-6) { errs.push('Enter the fee in dollars and cents, such as 400 or 399.50.'); form.price.classList.add('invalid'); }
        if (toMin(f.time) + f.duration > DAY_END) errs.push('Sessions must finish by ' + fmt.time(toHM(DAY_END)) + '.');
        if (errs.length) { al.innerHTML = Club.icon('alert') + '<div>' + errs.map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('') + '</div>'; al.hidden = false; return false; }
        const doc = { name: f.name, coach: f.coach, day: f.day, time: f.time, duration: f.duration, weeks: f.weeks, startDate: f.startDate, capacity: f.capacity, price: f.price, level: f.level, description: f.description };
        undoRun(function () { return isEdit ? S.update('programs', p.id, doc) : S.insert('programs', Object.assign(doc, { enrolled: [] })); },
          { message: isEdit ? 'Program saved' : 'Program created. Enrolment is open', after: again, undone: isEdit ? 'Program changes undone' : 'Program removed' });
        refresh();
      } });
      const m = ui.modal({ eyebrow: 'Academy', title: isEdit ? 'Edit program' : 'New program', body: body, size: 'lg', actions: actions });
      m.el.classList.add('ls-modal');
    }

    function openEnroll(id) {
      const p = S.find('programs', id); if (!p) return;
      const n = (p.enrolled || []).length; const full = n >= p.capacity; const done = programState(p).key === 'finished';
      const opts = Club.store.all('members').filter(function (mm) { return (p.enrolled || []).indexOf(mm.id) < 0 && mm.status === 'active'; })
        .sort(function (a, b) { return a.lastName.localeCompare(b.lastName); })
        .map(function (mm) { return '<option value="' + mm.id + '">' + esc(mm.lastName + ', ' + mm.firstName) + ' · #' + mm.memberNo + '</option>'; }).join('');
      const body = '<form class="ls-form" novalidate>' +
        (full || done ? '<div class="ls-alert" role="alert">' + Club.icon('alert') + '<div>' + (done ? 'This program has concluded. Enrolment is closed.' : 'All ' + p.capacity + ' places are taken. Raise the capacity in the program settings to add more members.') + '</div></div>' : '') +
        '<div class="ls-enroll-sum"><span class="label-caps">' + esc(p.day) + 's · ' + fmt.time(p.time) + '</span><span class="serif">' + (p.capacity - n) + ' of ' + p.capacity + ' places open</span></div>' +
        '<div class="field"><label for="ls_enr">Member *</label><select class="select" id="ls_enr" name="memberId" required' + (full || done ? ' disabled' : '') + '><option value="">Select a member</option>' + opts + '</select></div>' +
        '<label class="check"><input type="checkbox" name="charge" checked' + (full || done ? ' disabled' : '') + '> Post the ' + fmt.money0(p.price) + ' program fee to the member’s account</label></form>';
      const actions = [{ label: 'Cancel', kind: 'ghost' }];
      if (!full && !done) actions.push({ label: 'Enroll member', kind: 'primary', icon: 'check', onClick: function () {
        const form = ui.$('form', m.body); if (!ui.validate(form)) return false;
        const f = ui.formData(form); const cur = S.find('programs', id);
        if ((cur.enrolled || []).indexOf(f.memberId) >= 0) { ui.toast('Already enrolled', 'bad'); return false; }
        if ((cur.enrolled || []).length >= cur.capacity) { ui.toast('The program is full', 'bad'); return false; }
        /* Credit policy: posting the fee to a late account needs the GM's OK first; after it, the enrolment runs. */
        if (f.charge && +cur.price > 0 && Club.billing && Club.billing.staffChargeGuard && !Club.billing.staffChargeGuard(f.memberId, enrol)) return;
        enrol();
        function enrol() {
        const cur = S.find('programs', id); if (!cur || (cur.enrolled || []).indexOf(f.memberId) >= 0) return;
        undoRun(function () {
          S.update('programs', id, { enrolled: (cur.enrolled || []).concat([f.memberId]) });
          if (f.charge && +cur.price > 0) Club.chargeMember(f.memberId, { description: 'Academy: ' + cur.name, category: 'Lessons', amount: cur.price, source: 'lessons', refId: cur.id, title: 'Academy program', lines: [{ name: cur.name, qty: 1, price: +cur.price }] });
        }, { message: memberName(f.memberId) + ' enrolled in ' + cur.name + (f.charge && +cur.price > 0 ? '. ' + fmt.money0(cur.price) + ' posted' : ''), after: again, undone: memberName(f.memberId) + ' taken off the roster' });
        refresh();
        }
      } });
      const m = ui.modal({ eyebrow: p.name, title: 'Enroll member', body: body, actions: actions });
    }

    function openRoster(id) {
      const p = S.find('programs', id); if (!p) return;
      const d = ui.drawer({ eyebrow: 'Academy roster', title: p.name, body: '', actions: [{ label: 'Close', kind: 'ghost' }, { label: 'Enroll member', kind: 'primary', icon: 'plus', onClick: function () { setTimeout(function () { openEnroll(id); }, 200); } }] });
      function draw() {
        const cur = S.find('programs', id); if (!cur) { d.close(); return; }
        const st = programState(cur); const list = cur.enrolled || [];
        d.body.innerHTML = '<div class="ls-r-sum"><div><span class="label-caps">Coach</span><div>' + esc(Club.staff.name(cur.coach)) + '</div></div><div><span class="label-caps">Schedule</span><div>' + esc(cur.day) + 's, ' + fmt.time(cur.time) + '</div></div><div><span class="label-caps">Status</span><div>' + esc(st.label) + '</div></div></div>' +
          '<div class="ls-cap"><div class="row between"><span class="ink-2">' + list.length + ' of ' + cur.capacity + ' places filled</span></div><div class="bar"><span style="width:' + Math.min(100, list.length / cur.capacity * 100) + '%"></span></div></div>' +
          (list.length ? '<ul class="list ls-r-list">' + list.map(function (mid) {
            const mem = Club.members.get(mid); const tier = Club.members.tier(mem);
            return '<li>' + ui.person(memberName(mid), mem ? '#' + mem.memberNo + (tier ? ' · ' + esc(tier.name) : '') : 'No longer on the roll') + '<span style="flex:1"></span>' + ui.btn('Remove', { sm: true, kind: 'ghost', action: 'unenroll', id: mid }) + '</li>';
          }).join('') + '</ul>' : ui.empty({ icon: 'members', title: 'Nobody enrolled yet', text: 'Enroll members to fill this program.' }));
      }
      draw();
      ui.on(d.body, 'click', '[data-action=unenroll]', function (e, b) {
        const mid = b.dataset.id;
        ui.confirm({ title: 'Remove ' + memberName(mid) + '?', text: 'They will be taken off the ' + p.name + ' roster. Any program fee already posted is not refunded automatically.', confirmLabel: 'Remove member', danger: true }).then(function (ok) {
          if (!ok) return;
          const cur = S.find('programs', id); if (!cur) return;
          undoRun(function () { S.update('programs', id, { enrolled: (cur.enrolled || []).filter(function (x) { return x !== mid; }) }); },
            { message: memberName(mid) + ' removed from ' + cur.name, after: function () { if (document.body.contains(d.body)) draw(); again(); }, undone: memberName(mid) + ' is back on the roster' });
          draw(); refresh();
        });
      });
    }

    const timer = setInterval(function () { if (document.body.contains(view)) placeNow(); }, 60000);
    /* Block text is refitted when the schedule's width changes (window, sidebar) and once the web fonts are in. */
    const ro = window.ResizeObserver ? new ResizeObserver(function () { fitBlocks(); }) : null;
    if (ro) ro.observe(ui.$('.ls-sched', view));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (document.body.contains(view)) fitBlocks(); });
    return function () { clearInterval(timer); if (ro) ro.disconnect(); if (drag) end(false); };
  }

  function weekLabel(week) {
    const a = fmt.toDate(week[0]), b = fmt.toDate(week[6]);
    const m1 = a.toLocaleDateString('en-US', { month: 'long' }), m2 = b.toLocaleDateString('en-US', { month: 'long' });
    return 'Week of ' + m1 + ' ' + a.getDate() + ' to ' + (m1 === m2 ? '' : m2 + ' ') + b.getDate() + ', ' + b.getFullYear();
  }
})();
