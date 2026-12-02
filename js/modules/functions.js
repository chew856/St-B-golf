/* Weddings & Events: weddings and special events for the Banquet Hall, meeting room and the Gallery.
   Owns collections: functions, functionPackages. Coordinator: Carly Dalmyn (stf_1).
   Reads diningReservations (Banquet Hall) for the date availability check.
   Plain-words redesign (Dec 2, 2026): the main page is a To do list ("Your turn" and "Waiting on them"), a Booked list
   and the calendar; an event is four steps (Tour, Send the price, Deposit and contract, Plan the day) with one "Next"
   panel. The stored stage names stay as they are ('Enquiry' ... 'Lost'); only how they are shown changed (PLAIN). */
(function () {
  'use strict';
  const S = Club.store, ui = Club.ui, esc = ui.esc, fmt = Club.fmt;
  /* Data helpers shared with the members' portal and public site: js/shared/functions-data.js */
  const { FLOW, COORDINATOR, ROOM_RATE, today, addDays, daysBetween, round2, totals, paid, pkgOf, defaultLines, makeQuote } = Club.shared.functions;

  const OPEN = ['Enquiry', 'Tour booked', 'Proposal sent'];
  const BOOKED = ['Deposit paid', 'Confirmed', 'Completed'];
  /* How each stored stage reads on screen */
  const PLAIN = { 'Enquiry': 'New', 'Tour booked': 'Tour booked', 'Proposal sent': 'Price sent', 'Deposit paid': 'Deposit paid', 'Confirmed': 'Contract signed', 'Completed': 'Completed', 'Lost': 'Lost' };
  const TYPES = ['Wedding', 'Social', 'Corporate', 'Celebration of life', 'Holiday party', 'Meeting'];
  const SPACES = [{ value: 'Banquet Hall', seats: 220 }, { value: 'Meeting room', seats: 30 }, { value: 'Gallery Taphouse & Grill', seats: null }];
  const MAX_GUESTS = 220;
  const LOST_REASONS = ['Chose another venue', 'Date not available', 'Over budget', 'Guest count changed', 'Event postponed or cancelled', 'No response after follow-up', 'Other'];
  const METHODS = ['Card', 'E-transfer', 'Cheque', 'Debit', 'Cash'];
  const SAMPLE_NOTE = 'Sample pricing for planning only. Confirm current packages and rates with the special events team before sending.';
  const FOLLOW_UP_DAYS = 14;   /* waiting longer than this: time to follow up */
  function money(v) { return fmt.money(v); }
  function plain(s) { return PLAIN[s] || s; }
  function plainLow(s) { return plain(s).toLowerCase(); }
  /** Local date and time, 'YYYY-MM-DDTHH:MM:SS' (toISOString is UTC, which made evening entries in Winnipeg read as tomorrow). */
  function localStamp() { const d = new Date(), p = function (n) { return String(n).padStart(2, '0'); }; return S.iso(d) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }
  function taxLabel() { const r = Club.taxRate(); return Math.abs(r - 0.12) < 0.0001 ? 'GST 5% + PST 7%' : 'Taxes (' + (r * 100).toFixed(1).replace(/\.0$/, '') + '%)'; }
  function balance(f) { return f.quote ? round2(f.quote.total - paid(f)) : 0; }
  function stageSince(f) {
    const h = (f.history || []).filter(function (x) { return x.stage === f.stage; }).pop();
    return h ? String(h.at).slice(0, 10) : String(f.createdAt || today()).slice(0, 10);
  }
  function daysInStage(f) { return Math.max(0, daysBetween(stageSince(f), today())); }
  function firstName(n) { return String(n || '').trim().split(/\s+/)[0] || 'there'; }
  function clock(t) { return t === '23:59' ? 'midnight' : fmt.time(t); }
  function timeRange(f) { return f.start ? clock(f.start) + (f.end ? ' to ' + clock(f.end) : '') : 'Time to be confirmed'; }
  function all() { return S.all('functions'); }
  function validEmail(e) { return !e || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  /* Undo: every staff change runs through Club.accounting.undoRun (Club.undo; deposit receipts are reversed with a credit
     on the day they were taken). Nothing about it is stored. */
  function undoRun(fn, o) { if (Club.accounting && Club.accounting.undoRun) return Club.accounting.undoRun(fn, o); const r = fn(); const m = typeof o.message === 'function' ? o.message(r) : o.message; if (m) ui.toast(m); return r; }
  function rerenderAfterUndo() { if (/^#\/functions(\/|$)/.test(location.hash)) Club.app.render(); if (Club.app.refreshNav) Club.app.refreshNav(); }
  function undoOpts(message, undone, after) { return { message: message, undone: undone, after: function () { if (after) after(); else rerenderAfterUndo(); } }; }
  function putBack(f) { return f.name + ' put back as it was'; }

  /* ---------------- Availability ---------------- */
  function conflicts(date, space, excludeId) {
    if (!date) return { functions: [], dining: [] };
    const fns = all().filter(function (f) { return f.id !== excludeId && f.date === date && f.stage !== 'Lost' && f.space === space; });
    const dining = space === 'Gallery Taphouse & Grill' ? [] : S.where('diningReservations', function (r) {
      if (r.date !== date || r.venue !== 'Banquet Hall' || r.status === 'cancelled' || r.status === 'no-show') return false;
      return space === 'Meeting room' ? r.table === 'Meeting room' : r.table !== 'Meeting room';
    });
    return { functions: fns, dining: dining };
  }
  function conflictHtml(c) {
    const items = c.functions.map(function (f) { return '<li><strong>' + esc(f.name) + '</strong>, ' + esc(plainLow(f.stage)) + ', ' + esc(timeRange(f)) + '</li>'; })
      .concat(c.dining.map(function (r) { return '<li><strong>' + esc(r.name || 'Banquet reservation') + '</strong>, dining reservation at ' + esc(fmt.time(r.time)) + ' for ' + (r.partySize || 0) + '</li>'; }));
    if (!items.length) return '';
    return '<div class="fn-warn" role="status">' + Club.icon('alert') + '<div><strong>This date is already in use.</strong> Check with the team before promising it.<ul>' + items.join('') + '</ul></div></div>';
  }

  /* ---------------- Stage changes ---------------- */
  function setStage(f, stage, note, extra) {
    const hist = (f.history || []).concat([{ at: localStamp(), stage: stage, note: note || '' }]);
    S.update('functions', f.id, Object.assign({ stage: stage, history: hist }, extra || {}));
  }
  /** Move to a new stage, collecting what that stage needs (tour, deposit, lost reason). Calls done() after saving. */
  function moveTo(f, stage, done) {
    if (stage === f.stage) return;
    if (stage === 'Completed' && f.date > today()) return ui.toast('This event has not happened yet. Mark it completed after ' + fmt.date(f.date), 'bad');
    if (stage === 'Lost') return markLost(f, done);
    if (stage === 'Tour booked' && FLOW.indexOf(f.stage) < 1) return bookTour(f, done);
    if (stage === 'Deposit paid' && !(f.deposits || []).length) return recordDeposit(f, done);
    const msg = { 'Proposal sent': 'Price sent to ' + f.contactName, 'Confirmed': 'Contract signed for ' + f.name, 'Completed': f.name + ' marked completed' }[stage] || f.name + ' moved to ' + plainLow(stage);
    undoRun(function () {
      if (stage === 'Proposal sent' && !f.quote) { S.update('functions', f.id, { quote: makeQuote(f, defaultLines(f)) }); f = S.find('functions', f.id); }
      const back = FLOW.indexOf(stage) < FLOW.indexOf(f.stage);
      const note = back ? 'Moved back from ' + plainLow(f.stage) : f.stage === 'Lost' ? 'Reopened' : { 'Proposal sent': 'Price sent to ' + f.contactName, 'Confirmed': 'Contract signed', 'Completed': 'Event completed', 'Tour booked': 'Tour booked', 'Enquiry': 'Back to new', 'Deposit paid': 'Deposit on file' }[stage];
      setStage(f, stage, note, f.stage === 'Lost' ? { lostReason: null } : null);
    }, undoOpts(msg, putBack(f)));
    if (done) done(f.id);
  }
  /** The stage an event steps back to: the one before it, or for a lost event the stage it was lost from. */
  function prevStage(f) {
    if (f.stage === 'Lost') { const h = (f.history || []).filter(function (x) { return x.stage !== 'Lost'; }).pop(); return h && FLOW.indexOf(h.stage) >= 0 ? h.stage : 'Enquiry'; }
    const i = FLOW.indexOf(f.stage); return i > 0 ? FLOW[i - 1] : null;
  }
  /** Move back one stage (the "..." menu). Deposits, the quote and the tour stay on file. */
  function stepBack(f, done) {
    const to = prevStage(f); if (!to) return;
    const was = f.stage;
    undoRun(function () { setStage(f, to, 'Moved back from ' + plainLow(was), was === 'Lost' ? { lostReason: null } : null); },
      undoOpts(f.name + ' moved back a step', putBack(f)));
    if (done) done(f.id);
  }
  /** Reopen a lost event where it was when it was lost. */
  function reopen(f, done) {
    if (f.stage !== 'Lost') return;
    const to = prevStage(f);
    undoRun(function () { setStage(f, to, 'Reopened', { lostReason: null }); }, undoOpts(f.name + ' reopened', putBack(f)));
    if (done) done(f.id);
  }
  function markLost(f, done) {
    const body = '<form novalidate><p class="ink-2">Close <strong>' + esc(f.name) + '</strong> and keep it on file. You can reopen it later.</p>' +
      ui.field({ label: 'Reason', name: 'reason', type: 'select', required: true, options: '<option value="">Choose a reason</option>' + ui.options(LOST_REASONS) }) +
      ui.field({ label: 'Note', name: 'note', type: 'textarea', placeholder: 'Anything worth remembering for next time' }) + '</form>';
    const m = ui.modal({ eyebrow: 'Weddings & Events', title: 'Mark as lost', body: body, actions: [{ label: 'Cancel', kind: 'ghost' }, { label: 'Mark lost', kind: 'danger', onClick: function () {
      const form = ui.$('form', m.body); if (!ui.validate(form)) return false;
      const d = ui.formData(form);
      undoRun(function () { setStage(f, 'Lost', d.reason + (d.note ? '. ' + d.note : ''), { lostReason: d.reason }); }, undoOpts(f.name + ' marked as lost', putBack(f)));
      if (done) done(f.id);
    } }] });
  }
  function bookTour(f, done) {
    const tr = f.tour || {}, moving = !!(f.tour && f.tour.date >= today());
    const body = '<form novalidate><p class="ink-2">Show ' + esc(firstName(f.contactName)) + ' the ' + esc(f.space) + ' and talk through the day.</p><div class="form-grid">' +
      ui.field({ label: 'Tour date', name: 'date', type: 'date', value: tr.date && tr.date >= today() ? tr.date : addDays(today(), 3), required: true }) +
      ui.field({ label: 'Time', name: 'time', type: 'time', value: tr.time || '17:00', required: true }) +
      ui.field({ label: 'Hosted by', name: 'host', type: 'select', options: Club.staff.options(tr.hostId || f.coordinatorId || COORDINATOR), span2: true }) +
      ui.field({ label: 'Note', name: 'note', placeholder: 'e.g. Bringing parents, interested in the ceremony setup', span2: true, value: tr.note || '' }) + '</div></form>';
    const m = ui.modal({ eyebrow: f.name, title: moving ? 'Move the tour' : 'Book a tour', body: body, actions: [{ label: 'Cancel', kind: 'ghost' }, { label: moving ? 'Save tour' : 'Book tour', kind: 'primary', icon: 'calendar', onClick: function () {
      const form = ui.$('form', m.body); if (!ui.validate(form)) return false;
      const d = ui.formData(form);
      if (d.date < today()) { form.date.classList.add('invalid'); form.date.insertAdjacentHTML('afterend', '<span class="field-error">Choose today or a later date.</span>'); return false; }
      const tour = { date: d.date, time: d.time, hostId: d.host, note: d.note };
      const label = 'Tour on ' + fmt.dateShort(d.date) + ' at ' + fmt.time(d.time) + ' with ' + Club.staff.name(d.host);
      const moved = FLOW.indexOf(f.stage) < 1 || f.stage === 'Lost';
      undoRun(function () {
        if (moved) setStage(f, 'Tour booked', label, { tour: tour, lostReason: null });
        else S.update('functions', f.id, { tour: tour, history: (f.history || []).concat([{ at: localStamp(), stage: f.stage, note: label }]) });
      }, undoOpts('Tour booked for ' + fmt.dateShort(d.date), moved ? 'Tour cancelled. ' + putBack(f) : 'Tour put back as it was'));
      if (done) done(f.id);
    } }] });
  }
  /** The final guest count (the kitchen plans from it). Saves the number and the day it was confirmed. */
  function finalGuests(f, done) {
    const nd = numbersDue(f);
    const body = '<form novalidate class="fw-guests-form">' + (nd ? '<p class="ink-2">Due ' + esc(wdDate(nd.date)) + '. The kitchen plans from this number.</p>' : '<p class="ink-2">The kitchen plans from this number.</p>') +
      ui.field({ label: 'Final guest count', name: 'guests', type: 'number', min: 1, max: MAX_GUESTS, value: f.guests, required: true, hint: 'Seating for up to 220' }) + '</form>';
    const m = ui.modal({ eyebrow: f.name, title: 'Final guest count', body: body, actions: [{ label: 'Cancel', kind: 'ghost' }, { label: 'Save guest count', kind: 'primary', icon: 'check', onClick: function () {
      const form = ui.$('form', m.body); if (!ui.validate(form)) return false;
      const g = ui.formData(form).guests;
      if (!(g >= 1 && g <= MAX_GUESTS)) { form.guests.classList.add('invalid'); form.guests.insertAdjacentHTML('afterend', '<span class="field-error">Guests must be between 1 and 220.</span>'); return false; }
      const fresh = S.find('functions', f.id);
      undoRun(function () { S.update('functions', f.id, { guests: g, finalGuestsAt: today(), history: (fresh.history || []).concat([{ at: localStamp(), stage: fresh.stage, note: 'Final guest count: ' + g }]) }); },
        undoOpts('Final guest count saved: ' + g, 'Guest count put back as it was'));
      if (done) done(f.id);
    } }] });
    const inp = ui.$('[name=guests]', m.body); if (inp && !ui.touchUI()) setTimeout(function () { inp.focus(); inp.select(); }, 120);
  }

  /* ---------------- Deposits and payments ---------------- */
  function isPayment(f) { return (f.deposits || []).length > 0 && FLOW.indexOf(f.stage) >= 3; }
  function recordDeposit(f, done) {
    /* Once a deposit is on a booked event, the next money in is a payment towards the balance. */
    const isPay = isPayment(f);
    const word = isPay ? 'payment' : 'deposit', Word = isPay ? 'Payment' : 'Deposit';
    const suggested = isPay && f.quote ? Math.max(0, balance(f)) : f.quote ? Math.min(Math.max(0, balance(f)), f.type === 'Wedding' ? 1500 : 500) : (f.type === 'Wedding' ? 1500 : 500);
    const body = '<form novalidate class="fn-dep-form"><div class="form-grid">' +
      ui.field({ label: 'Amount', name: 'amount', type: 'number', min: 1, step: 0.01, value: suggested || '', required: true }) +
      ui.field({ label: 'Date received', name: 'date', type: 'date', value: today(), required: true }) +
      '</div><div class="field"><label>Payment method</label>' + ui.segmented(METHODS.map(function (x) { return { value: x, label: x }; }), 'Card', 'method') + '</div>' +
      '<div class="fn-dep-card"></div><div class="fn-dep-ref" hidden>' + ui.field({ label: 'Reference', name: 'reference', placeholder: 'Cheque number or transfer reference' }) + '</div>' +
      '<p class="muted fn-note">Only the card brand and last four digits are kept on file.</p></form>';
    const m = ui.modal({ eyebrow: f.name, title: isPay ? 'Take a payment' : 'Take a deposit', size: 'lg', body: body, actions: [{ label: 'Cancel', kind: 'ghost' }, { label: 'Record ' + word, kind: 'primary', icon: 'check', onClick: function () { return save(); } }] });
    const form = ui.$('form', m.body); let method = 'Card';
    const card = Club.cards.mount(ui.$('.fn-dep-card', form));
    ui.on(form, 'click', '.segmented button', function (e, b) {
      method = b.dataset.value; ui.$$('.segmented button', form).forEach(function (x) { x.classList.toggle('active', x === b); });
      ui.$('.fn-dep-card', form).hidden = method !== 'Card'; ui.$('.fn-dep-ref', form).hidden = method === 'Card';
    });
    function save() {
      if (!ui.validate(form)) return false;
      const d = ui.formData(form);
      if (!(d.amount > 0)) { form.amount.classList.add('invalid'); form.amount.insertAdjacentHTML('afterend', '<span class="field-error">Enter an amount above zero.</span>'); return false; }
      /* More than the balance would leave the client in credit and hide it (the letter would print a negative balance). */
      const owing = balance(S.find('functions', f.id) || f);
      if (f.quote && round2(d.amount) > owing + 0.004) { form.amount.classList.add('invalid'); form.amount.insertAdjacentHTML('afterend', '<span class="field-error">' + esc(owing > 0 ? 'Only ' + money(owing) + ' is left to pay on this quote.' : 'Nothing is left to pay on this quote.') + '</span>'); return false; }
      const dep = { id: S.uid('dep'), date: d.date, amount: round2(d.amount), method: method, last4: '' };
      if (method === 'Card') {
        const r = card.validate(); if (!r.ok) return false;
        dep.brand = r.card.brand; dep.last4 = r.card.last4;   /* no saved cards: brand and last four only */
      } else if (d.reference) dep.reference = d.reference;
      const fresh = S.find('functions', f.id);
      const deps = (fresh.deposits || []).map(noCardDetails).concat([dep]);
      const note = money(dep.amount) + ' received by ' + (method === 'Card' ? brandName(dep.brand) + ' ending ' + dep.last4 : method.toLowerCase());
      const moved = FLOW.indexOf(fresh.stage) < 3 || fresh.stage === 'Lost', was = fresh.stage;
      undoRun(function () {
        if (moved) setStage(fresh, 'Deposit paid', note, { deposits: deps, lostReason: null });
        else S.update('functions', f.id, { deposits: deps, history: (fresh.history || []).concat([{ at: localStamp(), stage: fresh.stage, note: note }]) });
        depositReceipt(S.find('functions', f.id), dep);
      }, undoOpts(Word + ' of ' + money(dep.amount) + ' recorded' + (moved ? '. The date is held' : ''), Word + ' taken off with a credit receipt' + (moved ? '. Back to ' + plainLow(was) : '')));
      if (done) done(f.id);
    }
  }
  /** A deposit without the cardholder name or expiry (older card deposits kept them); brand and last four stay. */
  function noCardDetails(d) {
    if (!d || (d.name === undefined && d.expMonth === undefined && d.expYear === undefined)) return d;
    const o = Object.assign({}, d); delete o.name; delete o.expMonth; delete o.expYear; return o;
  }
  function brandName(b) { const x = (Club.cards.brands || []).find(function (y) { return y.id === b; }); return x ? x.name : 'Card'; }
  /* Receipts for deposits (source 'functions', refId the function): made by Club.accounting (js/modules/accounting.js) so
     they count in that day's close; removing a payment record makes a credit receipt. */
  function depositReceipt(fn, dep) {
    if (!Club.accounting || !Club.accounting.depositReceipt) return null;
    try { return Club.accounting.depositReceipt('functions', fn, dep); } catch (e) { console.error('Deposit receipt failed for ' + (fn && fn.id), e); return null; }
  }
  function depositReceiptOf(fn, dep) { return Club.accounting && Club.accounting.depositReceiptFor ? Club.accounting.depositReceiptFor('functions', fn.id, dep.id) : null; }
  function depositLabel(d) {
    if (d.method === 'Card' && d.last4) return '<span class="fn-cardmark">' + Club.cards.mark(d.brand, 16) + '</span>' + esc(brandName(d.brand) + ' ending ' + d.last4);
    return esc(d.method + (d.reference ? ' · ' + d.reference : ''));
  }

  /* ---------------- New event / details form ---------------- */
  /** focus: optional field name to put the cursor in. */
  function openForm(existing, preset, done, focus) {
    const f = existing || Object.assign({ type: 'Wedding', space: 'Banquet Hall', start: '17:00', end: '23:59', guests: '' }, preset || {});
    const pkgs = S.all('functionPackages');
    const pkgOpts = '<option value="">No package yet</option>' + pkgs.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === f.packageId ? ' selected' : '') + '>' + esc(p.name + ' · ' + money(p.perGuest) + ' per guest') + '</option>'; }).join('');
    const body = '<form novalidate class="fn-form"><div class="form-grid">' +
      ui.field({ label: 'Event type', name: 'type', type: 'select', options: ui.options(TYPES, f.type) }) +
      ui.field({ label: 'Room', name: 'space', type: 'select', options: ui.options(SPACES.map(function (s) { return { value: s.value, label: s.value + (s.seats ? ' · seats ' + s.seats : '') }; }), f.space) }) +
      ui.field({ label: 'Event name', name: 'name', value: f.name || '', required: true, span2: true, placeholder: 'e.g. Sofia Marchetti and Liam Ng, or Red River Engineering holiday party' }) +
      ui.field({ label: 'Couple or organizer', name: 'contactName', value: f.contactName || '', required: true }) +
      ui.field({ label: 'Phone', name: 'phone', type: 'tel', value: f.phone || '', placeholder: '(204) 555-0123' }) +
      ui.field({ label: 'Email', name: 'email', type: 'email', value: f.email || '', required: true, span2: true }) +
      ui.field({ label: 'Event date', name: 'date', type: 'date', value: f.date || '', required: true }) +
      ui.field({ label: 'Guests', name: 'guests', type: 'number', min: 1, max: MAX_GUESTS, value: f.guests, required: true, hint: 'Seating for up to 220' }) +
      ui.field({ label: 'Start', name: 'start', type: 'time', value: f.start || '' }) +
      ui.field({ label: 'End', name: 'end', type: 'time', value: f.end || '' }) +
      ui.field({ label: 'Package', name: 'packageId', type: 'select', options: pkgOpts, span2: true }) +
      ui.field({ label: 'What they asked about', name: 'notes', type: 'textarea', value: f.notes || '', span2: true, placeholder: 'Ceremony on site, dietary needs, how they heard about us' }) +
      '</div><div class="fn-avail" aria-live="polite"></div></form>';
    const m = ui.modal({ eyebrow: 'Weddings & Events', title: existing ? 'Edit details' : 'New event', size: 'lg', body: body, actions: [{ label: 'Cancel', kind: 'ghost' }, { label: existing ? 'Save details' : 'Save new event', kind: 'primary', icon: 'check', onClick: function () { return save(); } }] });
    const form = ui.$('form', m.body);
    function check() {
      const d = form.date.value, sp = form.space.value, g = +form.guests.value || 0;
      const seats = (SPACES.find(function (s) { return s.value === sp; }) || {}).seats;
      let html = conflictHtml(conflicts(d, sp, existing && existing.id));
      if (seats && g > seats) html += '<div class="fn-warn">' + Club.icon('alert') + '<div>The ' + esc(sp) + ' seats ' + seats + '. Consider the Banquet Hall for ' + g + ' guests.</div></div>';
      if (d && !html) html = '<div class="fn-ok">' + Club.icon('check') + '<div>' + esc(fmt.dateLong(d)) + ' is open in the ' + esc(sp) + '.</div></div>';
      ui.$('.fn-avail', form).innerHTML = html;
    }
    form.addEventListener('change', check); form.addEventListener('input', function (e) { if (e.target.name === 'guests') check(); });
    // Suggest a package from the event type.
    form.type.addEventListener('change', function () {
      if (form.packageId.value) return;
      const map = { 'Wedding': 'fpk_wedding', 'Social': 'fpk_celebration', 'Corporate': 'fpk_meeting', 'Celebration of life': 'fpk_reception', 'Holiday party': 'fpk_holiday', 'Meeting': 'fpk_meeting' };
      if (S.find('functionPackages', map[form.type.value])) form.packageId.value = map[form.type.value];
      if (['Corporate', 'Meeting'].indexOf(form.type.value) >= 0 && form.space.value === 'Banquet Hall' && !(+form.guests.value > 30)) form.space.value = 'Meeting room';
      check();
    });
    check();
    if (focus && form[focus] && !ui.touchUI()) setTimeout(function () { form[focus].focus(); if (form[focus].select) form[focus].select(); }, 120);
    function err(input, msg) { input.classList.add('invalid'); input.insertAdjacentHTML('afterend', '<span class="field-error">' + esc(msg) + '</span>'); }
    function save() {
      if (!ui.validate(form)) return false;
      const d = ui.formData(form); let ok = true;
      if (!validEmail(d.email)) { err(form.email, 'Enter a valid email address.'); ok = false; }
      if (!(d.guests >= 1 && d.guests <= MAX_GUESTS)) { err(form.guests, 'Guests must be between 1 and 220.'); ok = false; }
      if (!existing && d.date < today()) { err(form.date, 'Choose today or a later date.'); ok = false; }
      if (d.start && d.end && d.end <= d.start) { err(form.end, 'The event must end after it starts.'); ok = false; }
      if (!ok) { const first = ui.$('.invalid', form); if (first) first.focus(); return false; }
      const doc = { type: d.type, name: d.name, contactName: d.contactName, email: d.email, phone: d.phone, date: d.date, start: d.start, end: d.end, guests: d.guests, space: d.space, packageId: d.packageId || null, notes: d.notes };
      let id;
      if (existing) { undoRun(function () { S.update('functions', existing.id, doc); }, undoOpts('Details saved', 'Details put back as they were')); id = existing.id; }
      else {
        const n = undoRun(function () {
          return S.insert('functions', Object.assign(doc, { stage: 'Enquiry', coordinatorId: COORDINATOR, menuNotes: '', quote: null, deposits: [], runSheet: [], tour: null, history: [{ at: localStamp(), stage: 'Enquiry', note: 'New event taken by the front desk' }] }));
        }, undoOpts('New event saved for ' + d.name, 'New event removed', function () { if (location.hash.indexOf('#/functions/') === 0) Club.app.go('functions'); else rerenderAfterUndo(); }));
        id = n.id;
      }
      if (done) done(id);
    }
  }

  /* ---------------- The quote builder ---------------- */
  function quoteLinesHtml(lines) {
    const t = totals(lines);
    return (lines.length ? '<div class="table-wrap"><table class="table fn-q"><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Amount</th><th><span class="sr-only">Remove</span></th></tr></thead><tbody>' +
      lines.map(function (l, i) {
        return '<tr><td><input class="input" data-i="' + i + '" data-k="label" value="' + esc(l.label) + '" aria-label="Item"></td>' +
          '<td class="num"><input class="input num fn-q-qty" type="number" min="0" step="1" data-i="' + i + '" data-k="qty" value="' + esc(l.qty) + '" aria-label="Quantity"></td>' +
          '<td class="num"><input class="input num fn-q-price" type="number" min="0" step="0.01" data-i="' + i + '" data-k="unitPrice" value="' + esc(l.unitPrice) + '" aria-label="Unit price"></td>' +
          '<td class="num nowrap fn-q-amt" data-amt="' + i + '">' + money((+l.qty || 0) * (+l.unitPrice || 0)) + '</td>' +
          '<td><button type="button" class="btn btn-ghost btn-sm btn-icon" data-q-del="' + i + '" title="Remove line" aria-label="Remove line">' + Club.icon('close') + '</button></td></tr>';
      }).join('') + '</tbody><tfoot>' +
      '<tr><td colspan="3" class="right">Subtotal</td><td class="num nowrap" data-t="subtotal">' + money(t.subtotal) + '</td><td></td></tr>' +
      '<tr class="fn-q-tax"><td colspan="3" class="right">' + esc(taxLabel()) + '</td><td class="num nowrap" data-t="tax">' + money(t.tax) + '</td><td></td></tr>' +
      '<tr class="fn-q-total"><td colspan="3" class="right">Total</td><td class="num nowrap serif" data-t="total">' + money(t.total) + '</td><td></td></tr></tfoot></table></div>'
      : '<p class="fw-empty-line">No lines yet. Add the package, room rental, bar and any extras.</p>');
  }
  function pkgLine(pkg, guests) { return { label: pkg.name + ' package', qty: Math.max(+guests || 0, pkg.minimumGuests || 0), unitPrice: pkg.perGuest }; }
  /** Build or change the quote: package, guests and the lines, with live totals. Saves packageId and guests with it. */
  function quoteModal(f, done) {
    let lines = f.quote ? f.quote.lines.map(function (l) { return Object.assign({}, l); }) : defaultLines(f);
    let pkgId = f.packageId || '', guests = f.guests;
    const pkgs = S.all('functionPackages');
    const body = '<div class="fw-qm"><div class="form-grid">' +
      ui.field({ label: 'Package', name: 'packageId', type: 'select', options: '<option value="">No package</option>' + pkgs.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === pkgId ? ' selected' : '') + '>' + esc(p.name + ' · ' + money(p.perGuest) + ' per guest') + '</option>'; }).join('') }) +
      ui.field({ label: 'Guests', name: 'guests', type: 'number', min: 1, max: MAX_GUESTS, value: guests, hint: 'Seating for up to 220' }) +
      '</div><div class="fw-qm-lines"></div>' +
      '<div class="fw-q-add"><span class="fw-faint">Add a line</span>' + ui.btn('Package', { sm: true, icon: 'plus', action: 'q-pkg' }) + ui.btn('Room rental', { sm: true, icon: 'plus', action: 'q-room' }) + ui.btn('Bar', { sm: true, icon: 'plus', action: 'q-bar' }) + ui.btn('Extra', { sm: true, icon: 'plus', action: 'q-extra' }) +
      (f.quote ? ui.btn('Start again from the package', { sm: true, kind: 'ghost', icon: 'refresh', action: 'q-reset' }) : '') + '</div>' +
      '<p class="muted fn-note">' + esc(SAMPLE_NOTE) + '</p></div>';
    const m = ui.modal({ eyebrow: f.name, title: f.quote ? 'Change the quote' : 'Build the quote', size: 'lg', body: body, actions: [{ label: 'Cancel', kind: 'ghost' }, { label: 'Save quote', kind: 'primary', icon: 'check', onClick: function () { return save(); } }] });
    const root = m.body, host = ui.$('.fw-qm-lines', root), gIn = ui.$('[name=guests]', root), pSel = ui.$('[name=packageId]', root);
    function draw() { host.innerHTML = quoteLinesHtml(lines); }
    function live() {
      lines.forEach(function (l, i) { const c = ui.$('[data-amt="' + i + '"]', root); if (c) c.textContent = money((+l.qty || 0) * (+l.unitPrice || 0)); });
      const t = totals(lines); ['subtotal', 'tax', 'total'].forEach(function (k) { const c = ui.$('[data-t=' + k + ']', root); if (c) c.textContent = money(t[k]); });
    }
    function isPkgLine(l) { return / package$/.test(l.label || ''); }
    function syncPackage() {
      const pkg = pkgId ? S.find('functionPackages', pkgId) : null, i = lines.findIndex(isPkgLine);
      if (pkg) { if (i >= 0) lines[i] = pkgLine(pkg, guests); else lines.unshift(pkgLine(pkg, guests)); }
      else if (i >= 0) lines.splice(i, 1);
      lines.forEach(function (l) { if (l.label === 'Host bar estimate') l.qty = +guests || 0; });
      draw();
    }
    draw();
    pSel.addEventListener('change', function () { pkgId = pSel.value; syncPackage(); });
    gIn.addEventListener('input', function () { guests = gIn.value === '' ? '' : +gIn.value; syncPackage(); });
    root.addEventListener('input', function (e) {
      const inp = e.target.closest('.fw-qm-lines [data-i]'); if (!inp) return;
      const l = lines[+inp.dataset.i]; if (!l) return;
      l[inp.dataset.k] = inp.dataset.k === 'label' ? inp.value : (inp.value === '' ? 0 : +inp.value); live();
    });
    ui.on(root, 'click', '[data-q-del]', function (e, b) { lines.splice(+b.dataset.qDel, 1); draw(); });
    ui.on(root, 'click', '[data-action^=q-]', function (e, b) {
      const a = b.dataset.action, pkg = pkgId ? S.find('functionPackages', pkgId) : null, g = +guests || 0;
      if (a === 'q-reset') return ui.confirm({ title: 'Start again?', text: 'This puts back the lines drafted from the package. Changes you have not saved are lost.', confirmLabel: 'Start again', danger: true }).then(function (ok) { if (ok) { lines = defaultLines(Object.assign({}, f, { packageId: pkgId || null, guests: g })); draw(); } });
      if (a === 'q-pkg') lines.push(pkg ? pkgLine(pkg, g) : { label: 'Package per guest', qty: g, unitPrice: 0 });
      else if (a === 'q-room') lines.push({ label: 'Room rental, ' + f.space, qty: 1, unitPrice: ROOM_RATE[f.space] || 0 });
      else if (a === 'q-bar') lines.push({ label: 'Host bar estimate', qty: g, unitPrice: 18 });
      else lines.push({ label: '', qty: 1, unitPrice: 0 });
      draw();
      const ins = ui.$$('input[data-k=label]', host); if (a === 'q-extra' && ins.length) ins[ins.length - 1].focus();
    });
    function save() {
      if (!lines.length) { ui.toast('Add at least one line before saving', 'bad'); return false; }
      if (lines.some(function (l) { return !String(l.label || '').trim() || l.qty < 0 || l.unitPrice < 0; })) { ui.toast('Every line needs a name and amounts of zero or more', 'bad'); return false; }
      if (!(+guests >= 1 && +guests <= MAX_GUESTS)) { gIn.classList.add('invalid'); ui.$$('.field-error', root).forEach(function (x) { x.remove(); }); gIn.insertAdjacentHTML('afterend', '<span class="field-error">Guests must be between 1 and 220.</span>'); return false; }
      const fresh = S.find('functions', f.id) || f;
      const q = makeQuote(fresh, lines.map(function (l) { return { label: String(l.label).trim(), qty: +l.qty || 0, unitPrice: round2(l.unitPrice) }; }));
      const ch = { quote: q };
      if ((pkgId || null) !== (fresh.packageId || null)) ch.packageId = pkgId || null;
      if (+guests !== +fresh.guests) ch.guests = +guests;
      undoRun(function () { S.update('functions', f.id, ch); }, undoOpts('Quote saved · ' + money(q.total), 'Quote put back as it was'));
      if (done) done(f.id);
    }
  }
  /** Send the price: the letter with the saved quote (or one drafted from the package), Print, and Mark as sent. */
  function sendPrice(f, done, changeQuote) {
    const draft = f.quote || makeQuote(f, defaultLines(f)), pkg = pkgOf(f), withQ = Object.assign({}, f, { quote: draft });
    const canSend = FLOW.indexOf(f.stage) < 2 && f.stage !== 'Lost', sent = stageDate(f, 'Proposal sent');
    const mail = f.email ? '<a href="mailto:' + esc(f.email) + '">' + esc(f.email) + '</a>' : 'them';
    const intro = '<div class="fw-sp"><div class="fw-sp-total"><span>Price</span><b>' + money(draft.total) + '</b><small>' + esc(f.quote ? 'From the saved quote, taxes included' : (pkg ? 'Drafted from the ' + pkg.name + ' package for ' + f.guests + ' guests' : 'Drafted for ' + f.guests + ' guests') + ', taxes included') + '</small></div>' +
      '<p class="ink-2">' + (canSend ? 'Email this letter to ' + mail + ' or print it, then mark it as sent.' : (sent ? 'Sent ' + esc(fmt.date(sent)) + '. ' : '') + 'You can print it again at any time.') + '</p></div>';
    const actions = [];
    if (changeQuote && f.stage !== 'Lost' && f.stage !== 'Completed') actions.push({ label: 'Change the price', kind: 'ghost', icon: 'edit', onClick: function () { changeQuote(); } });
    actions.push({ label: 'Print', icon: 'print', onClick: function () { printHtml(letterHtml(withQ)); return false; } });
    if (canSend) actions.push({ label: 'Mark as sent', kind: 'primary', icon: 'send', onClick: function () { moveTo(S.find('functions', f.id), 'Proposal sent', done); } });
    else actions.push({ label: 'Close', kind: 'primary' });
    ui.modal({ eyebrow: f.name, title: canSend ? 'Send the price' : 'Price letter', size: 'lg', body: intro + '<div class="fw-letter-wrap">' + letterHtml(withQ) + '</div>', actions: actions });
  }

  /* ---------------- What needs doing (derived only from fields the app already stores) ---------------- */
  function stageDate(f, s) { const h = (f.history || []).filter(function (x) { return x.stage === s; }).pop(); return h ? String(h.at).slice(0, 10) : null; }
  function rel(iso) { const n = daysBetween(today(), iso); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n > 0 ? 'in ' + n + ' days' : Math.abs(n) + ' days ago'; }
  function days(n) { return n + (n === 1 ? ' day' : ' days'); }
  function wdDate(iso) { return fmt.weekday(iso) + ' ' + fmt.dateShort(iso); }
  function bizDaysBefore(iso, n) { let d = iso; while (n > 0) { d = addDays(d, -1); const w = fmt.toDate(d).getDay(); if (w !== 0 && w !== 6) n--; } return d; }
  /* The final numbers deadline is read from the event's own menu notes ("Confirm final numbers 5 business days ahead");
     no other deadline is assumed. */
  function numbersDue(f) { const m = /final numbers (\d+) business days? ahead/i.exec(f.menuNotes || ''); return m ? { date: bizDaysBefore(f.date, +m[1]), n: +m[1] } : null; }
  function isBooked(f) { return BOOKED.indexOf(f.stage) >= 0; }
  function pad(n) { return String(Math.max(0, Math.min(9999, n))).padStart(4, '0'); }
  function waitingFor(f, label) {
    const d = daysInStage(f), late = d > FOLLOW_UP_DAYS;
    return { row: label, sub: late ? days(d) + ', time to follow up' : days(d), late: late, list: 'theirs', sort: pad(9999 - d) };
  }
  /** The one next thing for an event. Drives the To do rows, the Booked rows and the event page's Next panel.
      key: what its button does (see runStep). list: 'mine' (Your turn) | 'theirs' (Waiting on them) | undefined. */
  function nextFor(f) {
    const s = f.stage, t = today(), b = balance(f);
    if (s === 'Lost') { const ld = stageDate(f, 'Lost'); return { prefix: 'Lost', title: f.lostReason || 'no reason given', help: (ld ? 'Closed ' + fmt.date(ld) + '. ' : '') + 'Reopen it to pick it up where it was.', key: 'reopen', btn: 'Reopen' }; }
    if (s === 'Enquiry') {
      const a = stageDate(f, 'Enquiry') || String(f.createdAt || t).slice(0, 10), ago = Math.max(0, daysBetween(a, t));
      return { title: 'call them and book a tour', help: 'Asked ' + rel(a) + '. Show them the ' + f.space + ' and talk through the day.', key: 'tour', btn: 'Book a tour', list: 'mine', row: 'New. Call them and book a tour', sub: 'Asked ' + rel(a), sort: 'a' + pad(ago) };
    }
    if (s === 'Tour booked') {
      const help = ' Choose the package, check the guest count, and send the quote by email.';
      if (f.tour && f.tour.date >= t) { const when = wdDate(f.tour.date) + ' at ' + fmt.time(f.tour.time); return { title: 'send them the price', help: 'After the tour on ' + when + '.' + help, key: 'price', btn: 'Send the price', list: 'mine', row: 'Tour ' + when + ', then send the price', sub: 'After the tour', sort: 'b' + f.tour.date }; }
      const td = f.tour ? f.tour.date : stageSince(f);
      return { title: 'send them the price', help: 'They toured on ' + wdDate(td) + '.' + help, key: 'price', btn: 'Send the price', list: 'mine', row: 'Toured ' + wdDate(td) + '. Send the price', sub: 'Toured ' + rel(td), sort: 'b' + td };
    }
    if (s === 'Proposal sent') {
      const sent = stageSince(f), w = waitingFor(f, 'Waiting for the deposit');
      return Object.assign(w, { title: 'take the deposit', help: 'The price went out ' + wdDate(sent) + (f.quote ? ' (' + money(f.quote.total) + ')' : '') + '. A deposit holds the date.' + (w.late ? ' It has been ' + days(daysInStage(f)) + ', time to follow up.' : ''), key: 'deposit', btn: 'Take deposit', fact: 'Price sent ' + fmt.dateShort(sent) });
    }
    if (s === 'Deposit paid') {
      const dep = (f.deposits || []).slice().sort(function (x, y) { return x.date < y.date ? -1 : 1; })[0], w = waitingFor(f, 'Waiting for the signed contract');
      return Object.assign(w, { title: 'get the contract signed', help: (dep ? 'Deposit of ' + money(dep.amount) + ' paid ' + wdDate(dep.date) + '. ' : '') + 'Mark it here when the signed contract comes back.' + (w.late ? ' It has been ' + days(daysInStage(f)) + ', time to follow up.' : ''), key: 'confirm', btn: 'Contract signed', fact: 'Deposit paid' });
    }
    if (s === 'Completed') {
      const held = { prefix: 'Done', title: 'event held ' + fmt.dateShort(f.date) };
      if (b > 0) return Object.assign(held, { help: money(b) + ' is still owing.', key: 'deposit', btn: 'Take a payment', list: 'mine', row: 'Collect the balance of ' + money(b), sub: 'Event was ' + wdDate(f.date), late: true, sort: 'b' + f.date });
      return Object.assign(held, { help: f.quote ? 'Paid in full.' : 'Nothing is owing.' });
    }
    /* Confirmed */
    if (f.date < t) {
      if (b > 0) return { title: 'collect the balance', help: 'The event was on ' + wdDate(f.date) + '. ' + money(b) + ' is still owing.', key: 'deposit', btn: 'Take a payment', list: 'mine', row: 'Collect the balance of ' + money(b), sub: 'Event was ' + wdDate(f.date), late: true, sort: 'b' + f.date };
      return { title: 'mark it completed', help: 'The event was on ' + wdDate(f.date) + ' and nothing is owing.', key: 'complete', btn: 'Mark completed', list: 'mine', row: 'Event over. Mark it completed', sub: 'Was ' + wdDate(f.date), sort: 'b' + f.date };
    }
    const nd = numbersDue(f);
    if (nd && !f.finalGuestsAt && daysBetween(t, nd.date) <= 7) {
      const over = nd.date < t;
      return { title: 'get the final guest count', help: (over ? 'It was due ' : 'Due ') + wdDate(nd.date) + ' (' + nd.n + ' business days ahead, from the notes). ' + f.guests + ' guests on file now.', key: 'guests', btn: 'Enter guest count', list: 'mine', row: 'Get the final guest count', sub: (over ? 'Was due ' : 'Due ') + wdDate(nd.date), late: over, sort: 'b' + nd.date };
    }
    if (b > 0 && daysBetween(t, f.date) <= 14) return { title: 'collect the balance', help: money(b) + ' is still owing and the event is ' + rel(f.date) + '.', key: 'deposit', btn: 'Take a payment', list: 'mine', row: 'Collect the balance of ' + money(b), sub: 'Event ' + wdDate(f.date), sort: 'b' + f.date };
    if (!(f.runSheet || []).length) return { title: 'plan the day', help: 'Add the timings for the kitchen and floor team: arrivals, dinner, speeches and last call.', key: 'plan', btn: 'Add timings' };
    if (!f.menuNotes) return { title: 'write the menu and service notes', help: 'Menu choices, dietary needs, bar service and vendors, so the kitchen knows.', key: 'notes', btn: 'Write notes' };
    if (b > 0) return { title: 'collect the balance', help: money(b) + ' is still owing. The event is ' + rel(f.date) + '.', key: 'deposit', btn: 'Take a payment' };
    return { prefix: 'All set', title: '', help: (f.quote ? 'Paid in full and the plan is ready. ' : 'The plan is ready. ') + 'The event is ' + rel(f.date) + '.', key: 'print-plan', btn: 'Print plan for the day' };
  }
  /* Steps that a list row can run without opening the event */
  const ROW_KEYS = ['tour', 'price', 'deposit', 'confirm', 'guests', 'complete', 'reopen', 'plan', 'notes'];
  /* Set before opening an event so its page runs a step once painted (e.g. "Change the price" from a list). */
  let pending = null;
  function openWith(id, act) { pending = { id: id, act: act }; Club.app.go('functions/' + id); }
  /** Run one step for an event from a list. done(id) after it is saved. */
  function runStep(f, key, done) {
    if (!f) return;
    if (key === 'tour') return bookTour(f, done);
    if (key === 'price') return sendPrice(f, done, function () { openWith(f.id, 'quote'); });
    if (key === 'deposit') return recordDeposit(f, done);
    if (key === 'confirm') return moveTo(f, 'Confirmed', done);
    if (key === 'complete') return moveTo(f, 'Completed', done);
    if (key === 'guests') return finalGuests(f, done);
    if (key === 'reopen') return reopen(f, done);
    if (key === 'plan' || key === 'notes' || key === 'quote') return openWith(f.id, key);
  }

  /* ---------------- Small shared pieces ---------------- */
  function dateBlock(iso) {
    const d = fmt.toDate(iso), other = d.getFullYear() !== fmt.toDate(today()).getFullYear();
    return '<div class="fw-dblock" aria-hidden="true"><small>' + esc(fmt.weekday(iso)) + '</small><b>' + d.getDate() + '</b><small>' + esc(d.toLocaleDateString('en-US', { month: 'short' })) + (other ? ' <span class="fw-yr">' + d.getFullYear() + '</span>' : '') + '</small></div>';
  }
  function dot(kind) { return '<i class="fw-dot-' + kind + '" aria-hidden="true"></i>'; }
  function dotFor(f) { return dot(isBooked(f) ? 'held' : 'tent'); }
  function banquetBookings(from, to) {
    return S.where('diningReservations', function (r) { return r.venue === 'Banquet Hall' && r.status !== 'cancelled' && r.status !== 'no-show' && r.date >= from && r.date <= to; });
  }
  function dayItems(iso) {
    return all().filter(function (f) { return f.date === iso && f.stage !== 'Lost'; }).map(function (f) { return { f: f }; })
      .concat(banquetBookings(iso, iso).sort(function (a, b) { return (a.time || '') < (b.time || '') ? -1 : 1; }).map(function (r) { return { r: r }; }));
  }
  function agendaItem(iso, x) {
    const d = fmt.toDate(iso), ad = '<div class="fw-ad">' + esc(fmt.weekday(iso)) + '<b>' + d.getDate() + '</b>' + esc(d.toLocaleDateString('en-US', { month: 'short' })) + '</div>';
    if (x.f) return '<li data-ev="' + esc(x.f.id) + '">' + ad + '<div><a class="fw-an" href="#/functions/' + esc(x.f.id) + '">' + esc(x.f.name) + '</a><div class="fw-am">' + dotFor(x.f) + esc(plain(x.f.stage) + ' · ' + x.f.space + ' · ' + x.f.guests + ' guests') + '</div></div></li>';
    return '<li class="dining">' + ad + '<div><div class="fw-an">' + esc(x.r.name || 'Banquet reservation') + '</div><div class="fw-am">' + dot('din') + 'Dining booking · ' + esc((x.r.table || 'Banquet Hall') + ' · ' + fmt.time(x.r.time) + ' · ' + (x.r.partySize || 0)) + '</div></div></li>';
  }

  /* A small menu (the "..." button). Lives on the body so panels never clip it. */
  let menuEl = null, menuAnchor = null;
  function closeMenu() {
    if (!menuEl) return;
    menuEl.remove(); menuEl = null;
    if (menuAnchor) { menuAnchor.setAttribute('aria-expanded', 'false'); menuAnchor = null; }
    document.removeEventListener('mousedown', menuOutside, true); document.removeEventListener('touchstart', menuOutside, true);
    document.removeEventListener('keydown', menuKey); window.removeEventListener('resize', closeMenu); window.removeEventListener('hashchange', closeMenu); window.removeEventListener('scroll', menuScroll, true);
  }
  function menuOutside(e) { if (menuEl && !menuEl.contains(e.target) && !(menuAnchor && menuAnchor.contains(e.target))) closeMenu(); }
  function menuKey(e) { if (e.key === 'Escape') { const a = menuAnchor; closeMenu(); if (a) a.focus(); } }
  function menuScroll(e) { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }
  /** items: [{ k, label, icon, danger, attrs }] or '-' for a rule. onPick(k). A second press on the anchor closes it. */
  function openMenu(anchor, items, onPick) {
    if (menuAnchor === anchor) { closeMenu(); return; }
    closeMenu();
    const m = ui.el('<div class="fw-menu" role="menu">' + items.map(function (i) {
      return i === '-' ? '<hr>' : '<button type="button" role="menuitem" class="' + (i.danger ? 'danger ' : '') + (i.cls || '') + '" data-k="' + esc(i.k) + '"' + (i.attrs || '') + '>' + (i.icon ? Club.icon(i.icon) : '') + '<span>' + esc(i.label) + '</span></button>';
    }).join('') + '</div>');
    document.body.appendChild(m); menuEl = m; menuAnchor = anchor; anchor.setAttribute('aria-expanded', 'true');
    const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
    let left = Math.min(r.right - w, window.innerWidth - w - 8); left = Math.max(8, left);
    let top = r.bottom + 6; if (top + h > window.innerHeight - 8 && r.top - h - 6 > 8) top = r.top - h - 6;
    m.style.left = left + 'px'; m.style.top = top + 'px';
    m.addEventListener('click', function (e) { const b = e.target.closest('button'); if (!b) return; closeMenu(); onPick(b.dataset.k); });
    setTimeout(function () {
      document.addEventListener('mousedown', menuOutside, true); document.addEventListener('touchstart', menuOutside, true);
      document.addEventListener('keydown', menuKey); window.addEventListener('resize', closeMenu); window.addEventListener('hashchange', closeMenu); window.addEventListener('scroll', menuScroll, true);
    }, 0);
    if (!ui.touchUI()) { const first = m.querySelector('button'); if (first) first.focus({ preventScroll: true }); }
  }

  /* ---------------- Main page ---------------- */
  let mainTab = 'todo', calMonth = null, calSel = null, showClosed = false, flashId = null;
  let headHost = null;

  function todoRows() {
    return all().map(function (f) { return { f: f, n: nextFor(f) }; }).filter(function (x) { return x.n.list; });
  }
  function mineCount() { return todoRows().filter(function (x) { return x.n.list === 'mine'; }).length; }
  function bookedUpcoming() {
    const t = today();
    return all().filter(function (f) { return (f.stage === 'Deposit paid' || f.stage === 'Confirmed') && f.date >= t; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }
  function summaryHtml() {
    const n = mineCount(), booked = bookedUpcoming(), next = booked[0];
    const parts = [
      n ? n + (n === 1 ? ' thing' : ' things') + ' to do' : 'Nothing to do right now',
      booked.length + (booked.length === 1 ? ' event' : ' events') + ' booked',
      next ? 'next event <a href="#/functions/' + esc(next.id) + '">' + esc(wdDate(next.date)) + '</a>' : 'nothing booked yet'
    ];
    return parts.map(function (x, i) { return '<span>' + x + (i < parts.length - 1 ? '<span class="fw-sep" aria-hidden="true">·</span>' : '') + '</span>'; }).join('');
  }
  /** After a change: the summary line and the To do count follow. */
  function refreshHead() {
    if (headHost && document.body.contains(headHost)) headHost.innerHTML = summaryHtml();
    const chip = document.querySelector('.fw-tabs .tab[data-tab=todo] .fw-tab-n');
    if (chip) { const n = mineCount(); chip.textContent = n; chip.hidden = !n; }
    if (Club.app.refreshNav) Club.app.refreshNav();
  }

  function renderMain(view) {
    view.innerHTML = '<header class="fw-head"><div class="fw-head-l"><h1>Weddings &amp; Events</h1><p class="fw-sum"></p></div>' +
      '<div class="fw-head-acts"><a class="btn" href="#/functions/packages">Packages and prices</a>' + ui.btn('New event', { kind: 'primary', icon: 'plus', action: 'new' }) + '</div></header>' +
      '<div class="fw-tabs"></div>';
    headHost = ui.$('.fw-sum', view); headHost.innerHTML = summaryHtml();
    if (['todo', 'booked', 'calendar'].indexOf(mainTab) < 0) mainTab = 'todo';
    ui.tabs(ui.$('.fw-tabs', view), [
      { id: 'todo', label: 'To do', render: renderTodo },
      { id: 'booked', label: 'Booked', render: renderBooked },
      { id: 'calendar', label: 'Calendar', render: renderCalendar }
    ], mainTab, function (id) { mainTab = id; closeMenu(); });
    const todoTab = ui.$('.fw-tabs .tab[data-tab=todo]', view), n = mineCount();
    if (todoTab) { todoTab.insertAdjacentHTML('beforeend', '<span class="fw-tab-n"' + (n ? '' : ' hidden') + '>' + n + '</span>'); todoTab.setAttribute('aria-label', 'To do, ' + n + ' for you'); }
    ui.on(view.firstElementChild, 'click', '[data-action=new]', function () { openForm(null, null, function (id) { Club.app.go('functions/' + id); }); });
  }

  /** One list row: date, who, what to do, one button. The whole row opens the event. */
  function rowHtml(f, what, btn, quiet) {
    return '<li class="fw-row" data-ev="' + esc(f.id) + '">' + dateBlock(f.date) +
      '<div class="fw-r-who"><a class="fw-r-name" href="#/functions/' + esc(f.id) + '">' + esc(f.name) + '</a><div class="fw-r-meta">' + esc(what.meta) + '</div></div>' +
      '<div class="fw-r-what">' + what.html + '</div>' +
      '<div class="fw-r-act">' + (btn ? '<button type="button" class="btn ' + (quiet ? 'fw-quiet' : 'btn-primary') + '" data-step="' + esc(btn.key) + '" data-id="' + esc(f.id) + '">' + esc(btn.label) + '</button>' : '') + '</div></li>';
  }
  function metaOf(f, fact) { return [f.type, f.guests + ' guests', fact || fmt.date(f.date)].join(' · '); }
  function listHtml(title, sub, rows, empty) {
    return '<section class="fw-list-sec"><h2 class="fw-list-h">' + esc(title) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</h2>' +
      (rows ? '<ul class="fw-list">' + rows + '</ul>' : '<p class="fw-list-empty">' + esc(empty) + '</p>') + '</section>';
  }

  /* ---------------- To do ---------------- */
  function todoHtml() {
    const rows = todoRows();
    function list(which) {
      return rows.filter(function (x) { return x.n.list === which; }).sort(function (a, b) { return a.n.sort < b.n.sort ? -1 : a.n.sort > b.n.sort ? 1 : 0; }).map(function (x) {
        const n = x.n;
        return rowHtml(x.f, { meta: metaOf(x.f, n.fact), html: '<div class="fw-r-do' + (n.late ? ' late' : '') + '">' + esc(n.row) + '</div><div class="fw-r-sub">' + esc(n.sub) + '</div>' }, { key: n.key, label: n.btn }, which === 'theirs');
      }).join('');
    }
    return listHtml('Your turn', 'Do these first', list('mine'), 'Nothing for you to do right now. New events show here first.') +
      listHtml('Waiting on them', 'Give them a nudge if it has been a while', list('theirs'), 'Nobody owes you a deposit or a contract right now.');
  }
  /** Wires a list panel: row buttons run their step, the row opens the event. */
  function wireList(panel, draw) {
    function after(id) { flashId = id; draw(); refreshHead(); }
    ui.on(panel, 'click', '[data-step]', function (e, b) { e.preventDefault(); runStep(S.find('functions', b.dataset.id), b.dataset.step, after); });
    ui.on(panel, 'click', 'li[data-ev]', function (e, li) { if (e.target.closest('a, button')) return; Club.app.go('functions/' + li.dataset.ev); });
  }
  /** After a step, the row glides into view in its new place. */
  function flash(panel) {
    if (!flashId) return;
    const li = ui.$('li[data-ev="' + flashId + '"]', panel); flashId = null;
    if (!li) return;
    li.classList.add('fw-flash');
    const r = li.getBoundingClientRect();
    if (r.top < 80 || r.bottom > window.innerHeight) li.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  }
  function renderTodo(panel) {
    function draw() { panel.innerHTML = todoHtml(); flash(panel); }
    draw(); wireList(panel, draw);
  }

  /* ---------------- Booked ---------------- */
  function moneyLine(f) {
    if (!f.quote) return '<div class="fw-r-paid">No price yet</div>';
    const p = paid(f), pct = f.quote.total ? Math.min(100, Math.round(p / f.quote.total * 100)) : 0;
    return '<div class="fw-r-paid">Paid ' + esc(fmt.money0(p)) + ' of ' + esc(fmt.money0(f.quote.total)) + '</div><span class="fw-bar" aria-hidden="true"><span style="width:' + pct + '%"></span></span>';
  }
  function nextLine(n) {
    const txt = n.row || (n.prefix === 'All set' ? 'All set' : n.prefix ? n.prefix + ': ' + n.title : n.title.charAt(0).toUpperCase() + n.title.slice(1));
    return '<div class="fw-r-sub' + (n.late ? ' late' : '') + '">' + esc(txt) + '</div>';
  }
  function bookedHtml() {
    const up = all().filter(function (f) { return f.stage === 'Confirmed' && f.date < today(); }).concat(bookedUpcoming());
    const rows = up.map(function (f) {
      const n = nextFor(f);
      return rowHtml(f, { meta: [f.type, f.guests + ' guests', f.space].join(' · '), html: moneyLine(f) + nextLine(n) }, ROW_KEYS.indexOf(n.key) >= 0 ? { key: n.key, label: n.btn } : null, n.list !== 'mine');
    }).join('');
    const closed = all().filter(function (f) { return f.stage === 'Completed' || f.stage === 'Lost'; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    let more = '<div class="fw-closed-bar"><button type="button" class="fw-closed-toggle" data-action="closed" aria-expanded="' + showClosed + '">' + (showClosed ? 'Hide completed and lost' : 'Show completed and lost (' + closed.length + ')') + '</button></div>';
    if (showClosed) more += listHtml('Completed and lost', 'Open one to see it, or reopen a lost event', closed.map(function (f) {
      const n = nextFor(f), lost = f.stage === 'Lost';
      return rowHtml(f, { meta: [f.type, f.guests + ' guests', fmt.date(f.date)].join(' · '), html: '<div class="fw-r-do' + (lost ? ' lost' : '') + '">' + esc(lost ? 'Lost: ' + (f.lostReason || 'no reason given') : 'Completed') + '</div>' + (lost ? '' : f.quote ? moneyLine(f) : '') }, n.key === 'reopen' || n.key === 'deposit' ? { key: n.key, label: n.btn } : null, true);
    }).join(''), 'Nothing completed or lost yet.');
    return listHtml('Booked', 'By date, deposit in', rows, 'Nothing booked yet. Events show here once the deposit is in.') + more;
  }
  function renderBooked(panel) {
    function draw() { panel.innerHTML = bookedHtml(); flash(panel); }
    draw(); wireList(panel, draw);
    ui.on(panel, 'click', '[data-action=closed]', function () { showClosed = !showClosed; draw(); });
  }

  /* ---------------- Calendar ---------------- */
  /** Is the Banquet Hall free that day? Booked events and Banquet Hall dining bookings take it; new events do not hold it. */
  function hallNote(iso, items) {
    const c = conflicts(iso, 'Banquet Hall');
    const held = c.functions.filter(isBooked);
    if (held.length || c.dining.length) return '<div class="fw-box warn">' + Club.icon('alert') + '<span>The Banquet Hall is taken this day. The meeting room or the Gallery may still be free.</span></div>';
    if (c.functions.length) return '<div class="fw-box ok">' + Club.icon('check') + '<span>The Banquet Hall is free this day. ' + esc(c.functions.length === 1 ? c.functions[0].name + ' is asking about it (not booked yet).' : c.functions.length + ' events are asking about it (not booked yet).') + '</span></div>';
    return '<div class="fw-box ok">' + Club.icon('check') + '<span>' + (items.length ? 'The Banquet Hall is free this day.' : 'Nothing booked. The Banquet Hall and meeting room are free.') + '</span></div>';
  }
  function calendarHtml() {
    const t = today();
    if (!calMonth) calMonth = t.slice(0, 7);
    const y = +calMonth.slice(0, 4), mo = +calMonth.slice(5, 7) - 1;
    const first = new Date(y, mo, 1, 12), startDow = (first.getDay() + 6) % 7, gridStart = addDays(S.iso(first), -startDow);
    if (!calSel || calSel.slice(0, 7) !== calMonth) calSel = t.slice(0, 7) === calMonth ? t : S.iso(first);
    let cells = '';
    const monthItems = [];
    for (let i = 0; i < 42; i++) {
      const d = addDays(gridStart, i), dt = fmt.toDate(d), inMonth = dt.getMonth() === mo, items = dayItems(d);
      if (inMonth) items.forEach(function (x) { monthItems.push({ d: d, x: x }); });
      /* A grid of weeks (role=row wrappers with display: contents): a gridcell may hold the booking links, a button may not */
      if (i % 7 === 0) cells += '<div class="fw-cal-row" role="row">';
      cells += '<div class="fw-cday' + (inMonth ? '' : ' out') + (d === t ? ' today' : '') + (d < t ? ' past' : '') + (d === calSel ? ' sel' : '') + '" data-date="' + d + '" tabindex="0" role="gridcell" aria-selected="' + (d === calSel) + '" aria-label="' + esc(fmt.dateLong(d) + (items.length ? ', ' + items.length + ' booked' : '')) + '">' +
        '<span class="fw-dn">' + dt.getDate() + '</span>' +
        items.slice(0, 3).map(function (x) { return x.f ? '<a class="fw-pill ' + (isBooked(x.f) ? 'held' : 'tent') + '" href="#/functions/' + esc(x.f.id) + '" title="' + esc(x.f.name + ' · ' + plain(x.f.stage)) + '"><span>' + esc(x.f.name) + '</span></a>' : '<span class="fw-pill din" title="Dining booking in the Banquet Hall"><span>' + esc(x.r.name || 'Banquet reservation') + '</span></span>'; }).join('') +
        (items.length > 3 ? '<span class="fw-pill-more">' + (items.length - 3) + ' more</span>' : '') + '</div>';
      if (i % 7 === 6) cells += '</div>';
    }
    const si = dayItems(calSel);
    const side = '<section class="fw-card fw-dayp"><h3 class="fw-card-h">' + esc(fmt.dateLong(calSel)) + '</h3><div class="fw-dayp-body">' +
      si.map(function (x) {
        return x.f ? '<div class="fw-di">' + dotFor(x.f) + '<div><a href="#/functions/' + esc(x.f.id) + '">' + esc(x.f.name) + '</a><div class="fw-faint">' + esc(plain(x.f.stage) + ' · ' + x.f.space + ' · ' + timeRange(x.f) + ' · ' + x.f.guests + ' guests') + '</div></div></div>'
          : '<div class="fw-di">' + dot('din') + '<div><div class="fw-di-name">' + esc(x.r.name || 'Banquet reservation') + '</div><div class="fw-faint">' + esc('Dining booking · ' + (x.r.table || 'Banquet Hall') + ' · ' + fmt.time(x.r.time) + ' · ' + (x.r.partySize || 0) + ' guests') + '</div></div></div>';
      }).join('') +
      (calSel >= t ? hallNote(calSel, si) + '<button type="button" class="btn btn-primary fw-wide" data-action="cal-new">' + Club.icon('plus') + '<span>New event on ' + esc(fmt.weekday(calSel) + ' ' + fmt.dateShort(calSel)) + '</span></button>' : (si.length ? '' : '<p class="fw-faint">Nothing was booked this day.</p>') + '<p class="fw-faint">This date has passed.</p>') + '</div></section>';
    const agenda = '<section class="fw-card fw-cal-agenda"><ul class="fw-agenda">' + (monthItems.length ? monthItems.map(function (m) { return agendaItem(m.d, m.x); }).join('') : '<li class="dining"><div></div><div class="fw-an">Nothing booked this month.</div></li>') + '</ul></section>';
    const label = first.toLocaleDateString('en-CA', { month: 'long', year: 'numeric' });
    return '<div class="fw-cal-bar"><div class="fw-cal-nav">' + ui.btn('', { icon: 'chevronLeft', action: 'cal-prev', title: 'Previous month', sm: true }) + '<h2 class="fw-cal-title">' + esc(label) + '</h2>' + ui.btn('', { icon: 'chevronRight', action: 'cal-next', title: 'Next month', sm: true }) + ui.btn('Today', { kind: 'ghost', sm: true, action: 'cal-today' }) + '</div>' +
      '<div class="fw-legend"><span>' + dot('held') + 'Booked</span><span>' + dot('tent') + 'Not booked yet</span><span>' + dot('din') + 'Dining booking in the Banquet Hall</span></div></div>' +
      '<div class="fw-cal-wrap"><div><div class="fw-card fw-cal-panel"><div class="fw-cal" role="grid" aria-label="' + esc(label) + '"><div class="fw-cal-row" role="row">' + ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(function (d) { return '<div class="fw-dow" role="columnheader">' + d + '</div>'; }).join('') + '</div>' + cells + '</div></div>' + agenda + '</div>' + side + '</div>';
  }
  function renderCalendar(panel) {
    function draw() { panel.innerHTML = calendarHtml(); }
    draw();
    ui.on(panel, 'click', '[data-action^=cal-]', function (e, b) {
      const a = b.dataset.action;
      if (a === 'cal-new') { openForm(null, { date: calSel }, function (id) { Club.app.go('functions/' + id); }); return; }
      if (a === 'cal-today') { calMonth = today().slice(0, 7); calSel = today(); }
      else { const dd = new Date(+calMonth.slice(0, 4), +calMonth.slice(5, 7) - 1 + (a === 'cal-next' ? 1 : -1), 1, 12); calMonth = S.iso(dd).slice(0, 7); calSel = null; }
      draw(); ui.animateIn(panel);
    });
    function pick(cell) {
      const d = cell.dataset.date;
      if (d.slice(0, 7) !== calMonth) calMonth = d.slice(0, 7);
      calSel = d; draw();
      const n = ui.$('.fw-cday[data-date="' + d + '"]', panel); if (n && !ui.touchUI()) n.focus({ preventScroll: true });
    }
    ui.on(panel, 'click', '.fw-cday', function (e, cell) { if (e.target.closest('a')) return; pick(cell); });
    ui.on(panel, 'keydown', '.fw-cday', function (e, cell) { if ((e.key === 'Enter' || e.key === ' ') && e.target === cell) { e.preventDefault(); pick(cell); } });
    /* The month list under the calendar (phones): the whole row opens the event */
    ui.on(panel, 'click', '.fw-agenda li[data-ev]', function (e, li) { if (e.target.closest('a, button')) return; Club.app.go('functions/' + li.dataset.ev); });
  }

  /* ---------------- Packages and prices ---------------- */
  function renderPackages(view) {
    const pkgs = S.all('functionPackages');
    view.innerHTML = '<a class="fn-back" href="#/functions">' + Club.icon('chevronLeft') + '<span>Weddings &amp; Events</span></a>' +
      '<header class="fw-head"><div class="fw-head-l"><h1>Packages and prices</h1><p class="fw-sum">' + esc(SAMPLE_NOTE) + ' Current wedding packages are on <a href="' + esc(Club.info.eventsWebsite) + '" target="_blank" rel="noopener">stbonifaceevents.com</a>.</p></div></header>' +
      (pkgs.length ? '<div class="fn-pkgs fw-pkgs">' + pkgs.map(function (p) {
        const used = all().filter(function (f) { return f.packageId === p.id && f.stage !== 'Lost'; }).length;
        return '<article class="panel fn-pkg fw-pkg" data-pkg="' + esc(p.id) + '" data-reveal><div class="fn-pkg-head"><span class="eyebrow">' + esc(p.kind) + '</span>' + (p.sample !== false ? ui.badge('Sample pricing', 'outline') : '') + '</div>' +
          '<h3>' + esc(p.name) + '</h3><div class="fn-pkg-price"><span class="serif">' + fmt.money0(p.perGuest) + '</span><span class="muted">per guest · minimum ' + (p.minimumGuests || 0) + '</span></div>' +
          '<ul class="fn-pkg-list">' + (p.includes || []).map(function (x) { return '<li>' + Club.icon('check') + '<span>' + esc(x) + '</span></li>'; }).join('') + '</ul>' +
          '<div class="fn-pkg-foot"><span class="muted">' + used + ' event' + (used === 1 ? '' : 's') + ' on this package</span>' + ui.btn('Edit', { sm: true, icon: 'edit', action: 'edit-pkg', id: p.id }) + '</div></article>';
      }).join('') + '</div>' : ui.empty({ icon: 'events', title: 'No packages yet', text: 'Add the club\'s current packages to price events quickly.' }));
    ui.animateIn(view);
    ui.on(view, 'click', '.fw-pkg', function (e, card) { if (e.target.closest('a')) return; editPackage(S.find('functionPackages', card.dataset.pkg), function () { renderPackages(view); }); });
  }
  function editPackage(p, done) {
    if (!p) return;
    const body = '<form novalidate><div class="form-grid">' +
      ui.field({ label: 'Package name', name: 'name', value: p.name, required: true, span2: true }) +
      ui.field({ label: 'Price per guest', name: 'perGuest', type: 'number', min: 0, step: 0.5, value: p.perGuest, required: true }) +
      ui.field({ label: 'Minimum guests', name: 'minimumGuests', type: 'number', min: 0, max: MAX_GUESTS, value: p.minimumGuests, required: true }) +
      ui.field({ label: 'What is included', name: 'includes', type: 'textarea', value: (p.includes || []).join('\n'), span2: true, hint: 'One item per line' }) +
      '</div><label class="check"><input type="checkbox" name="confirmed"' + (p.sample === false ? ' checked' : '') + '> Pricing confirmed by the club</label></form>';
    const m = ui.modal({ eyebrow: 'Package', title: 'Edit package', body: body, actions: [{ label: 'Cancel', kind: 'ghost' }, { label: 'Save package', kind: 'primary', onClick: function () {
      const form = ui.$('form', m.body); if (!ui.validate(form)) return false;
      const d = ui.formData(form);
      if (d.perGuest < 0 || d.minimumGuests < 0) return false;
      undoRun(function () { S.update('functionPackages', p.id, { name: d.name, perGuest: d.perGuest, minimumGuests: d.minimumGuests, includes: d.includes.split('\n').map(function (x) { return x.trim(); }).filter(Boolean), sample: !d.confirmed }); },
        undoOpts('Package saved', 'Package put back as it was'));
      done();
    } }] });
  }

  /* ---------------- Printable sheets ---------------- */
  function printEl(node) {
    if (!node) return;
    node.classList.add('fn-print-target'); document.body.classList.add('fn-printing');
    const end = function () { node.classList.remove('fn-print-target'); document.body.classList.remove('fn-printing'); window.removeEventListener('afterprint', end); };
    window.addEventListener('afterprint', end);
    window.print();
    setTimeout(end, 1000);
  }
  /** Print a sheet that is not on screen: it is placed off screen, printed, then removed. */
  function printHtml(html) {
    const host = ui.el('<div class="fw-print-host" aria-hidden="true">' + html + '</div>');
    document.body.appendChild(host);
    printEl(host.firstElementChild);
    setTimeout(function () { host.remove(); }, 1500);
  }
  function coordName(f) { const c = Club.staff.get(f.coordinatorId || COORDINATOR); return c ? c.firstName + ' ' + c.lastName : 'Unassigned'; }
  function letterHtml(f) {
    const info = Club.info, pkg = pkgOf(f), q = f.quote;
    const dated = stageDate(f, 'Proposal sent') || today();
    const dear = f.type === 'Wedding' ? firstName(f.contactName) : f.contactName;
    return '<article class="fn-letter fw-letter">' +
      '<header class="fn-lh">' + Club.logoImg('fn-lh-logo') + '<div class="fn-lh-name">' + esc(info.name) + '</div><div class="fn-lh-sub">Weddings &amp; special events</div><div class="fn-lh-addr">' + esc(info.address) + ' · ' + esc(info.phone) + '</div></header>' +
      '<div class="fn-lh-rule"></div>' +
      '<div class="fn-lt-meta"><div><div class="fn-lt-label">Prepared for</div><div class="fn-lt-to">' + esc(f.contactName) + '</div>' + (f.email ? '<div class="muted">' + esc(f.email) + '</div>' : '') + '</div><dl class="fn-lt-facts"><dt>Date</dt><dd>' + esc(fmt.date(dated)) + '</dd><dt>Event</dt><dd>' + esc(fmt.date(f.date)) + '</dd><dt>Reference</dt><dd>' + esc(String(f.id).toUpperCase()) + '</dd></dl></div>' +
      '<p>Dear ' + esc(dear) + ',</p>' +
      '<p>Thank you for considering ' + esc(info.name) + ' for ' + (f.type === 'Wedding' ? 'your wedding' : 'your ' + esc(f.type.toLowerCase())) + '. It would be our pleasure to host you. As one of Winnipeg\'s most established venues, we offer year-round, all-inclusive packages, seating for up to 220 guests and complimentary parking, so you and your guests can enjoy a relaxing and stress-free celebration.</p>' +
      '<p>Here is the price we discussed for <strong>' + esc(fmt.dateLong(f.date)) + '</strong>.</p>' +
      '<h4 class="fn-lt-h">Your event</h4><dl class="fn-lt-kv"><dt>Event</dt><dd>' + esc(f.name) + '</dd><dt>Room</dt><dd>' + esc(f.space) + '</dd><dt>Time</dt><dd>' + esc(timeRange(f)) + '</dd><dt>Guests</dt><dd>' + f.guests + '</dd>' + (pkg ? '<dt>Package</dt><dd>' + esc(pkg.name) + '</dd>' : '') + '</dl>' +
      (pkg && (pkg.includes || []).length ? '<h4 class="fn-lt-h">What is included</h4><ul class="fn-lt-list">' + pkg.includes.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
      (q ? '<h4 class="fn-lt-h">Estimate</h4><div class="table-wrap"><table class="table fn-lt-table"><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Amount</th></tr></thead><tbody>' +
        q.lines.map(function (l) { return '<tr><td>' + esc(l.label) + '</td><td class="num">' + esc(l.qty) + '</td><td class="num">' + money(l.unitPrice) + '</td><td class="num">' + money(l.qty * l.unitPrice) + '</td></tr>'; }).join('') +
        '</tbody><tfoot><tr><td colspan="3">Subtotal</td><td class="num">' + money(q.subtotal) + '</td></tr><tr><td colspan="3">' + esc(taxLabel()) + '</td><td class="num">' + money(q.tax) + '</td></tr><tr class="fn-lt-total"><td colspan="3">Total</td><td class="num">' + money(q.total) + '</td></tr>' +
        (paid(f) ? '<tr><td colspan="3">Deposits received</td><td class="num">' + money(-paid(f)) + '</td></tr><tr><td colspan="3">Balance due</td><td class="num">' + money(balance(f)) + '</td></tr>' : '') + '</tfoot></table></div>' : '<p class="muted">Pricing to follow.</p>') +
      '<p>A deposit holds your date. We will confirm the deposit, payment schedule and final guest numbers with you as your plans come together.</p>' +
      '<p>We would love to show you the room in person. Call us any time to book a tour.</p>' +
      '<div class="fn-lt-sign"><p class="fn-lt-warm">With warm regards,</p><div class="fn-lt-signame">' + esc(coordName(f)) + '</div><div class="muted">Director of Clubhouse Operations and Special Events</div><div class="muted">' + esc(info.phone) + ' ext. 215</div></div>' +
      '<footer class="fn-lt-foot"><span>' + esc(info.eventsWebsite.replace(/^https?:\/\/(www\.)?/, '')) + '</span><span>Estimates are valid for 30 days and subject to final guest numbers.</span></footer>' +
      '</article>';
  }
  /** One page for the kitchen and floor team: timings, menu and service notes, contact. */
  function runSheetHtml(f) {
    const rs = f.runSheet || [], info = Club.info;
    return '<article class="fn-letter fw-rs-sheet"><header class="fn-lh">' + Club.logoImg('fn-lh-logo') + '<div class="fn-lh-name">' + esc(info.name) + '</div><div class="fn-lh-sub">Plan for the day</div></header><div class="fn-lh-rule"></div>' +
      '<h2 class="fw-rs-title">' + esc(f.name) + '</h2><p class="muted">' + esc(fmt.dateLong(f.date) + ' · ' + f.space + ' · ' + timeRange(f) + ' · ' + f.guests + ' guests') + '</p>' +
      '<h4 class="fn-lt-h">Timings</h4>' + (rs.length ? '<table class="table fn-lt-table"><tbody>' + rs.map(function (r) { return '<tr><td class="nowrap">' + esc(r.time ? fmt.time(r.time) : 'Time to be confirmed') + '</td><td>' + esc(r.item) + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">No timings yet.</p>') +
      '<h4 class="fn-lt-h">Menu and service notes</h4><p>' + (f.menuNotes ? esc(f.menuNotes) : '<span class="muted">None yet.</span>') + '</p>' +
      (f.notes ? '<h4 class="fn-lt-h">What they asked about</h4><p>' + esc(f.notes) + '</p>' : '') +
      '<h4 class="fn-lt-h">Contacts</h4><dl class="fn-lt-kv"><dt>' + (f.type === 'Wedding' ? 'Couple' : 'Organizer') + '</dt><dd>' + esc(f.contactName + (f.phone ? ', ' + ui.phone(f.phone) : '')) + '</dd><dt>Coordinator</dt><dd>' + esc(coordName(f)) + '</dd></dl>' +
      '<footer class="fn-lt-foot"><span>Printed ' + esc(fmt.date(today())) + '</span><span>' + esc(String(f.id).toUpperCase()) + '</span></footer></article>';
  }

  /* ---------------- Event page ---------------- */
  let ws = { id: null };
  function freshWs(id, f) { return { id: id, payOpen: false, notesEdit: false, notesDraft: null, rsEdit: false, rsRows: null, open: { plan: !!f && f.stage === 'Confirmed', docs: false, hist: false } }; }

  function headHtml(f) {
    const d = fmt.toDate(f.date), pkg = pkgOf(f), t = today();
    const meta = [f.type, f.space, timeRange(f), f.guests + ' guests'].concat(pkg ? [pkg.name + ' package'] : []).join(' · ');
    let check = '';
    if (f.stage !== 'Lost' && f.stage !== 'Completed' && f.date >= t) {
      const c = conflicts(f.date, f.space, f.id);
      if (!c.functions.length && !c.dining.length) check = '<p class="fw-free">' + Club.icon('check') + '<span>Nothing else is booked in the ' + esc(f.space) + ' that day.</span></p>';
    }
    return '<a class="fn-back" href="#/functions">' + Club.icon('chevronLeft') + '<span>Weddings &amp; Events</span></a>' +
      '<header class="fw-ev-head"><div class="fw-ev-date" aria-label="' + esc(fmt.dateLong(f.date)) + '"><small>' + esc(fmt.weekday(f.date)) + '</small><b>' + d.getDate() + '</b><small>' + esc(d.toLocaleDateString('en-US', { month: 'short' }) + ' ' + d.getFullYear()) + '</small></div>' +
      '<div class="fw-ev-title"><h1>' + esc(f.name) + '</h1><p class="fw-ev-meta">' + esc(meta) + '</p>' + check + '</div>' +
      '<div class="fw-ev-acts fn-actions"><button type="button" class="btn btn-icon" data-action="more" aria-haspopup="menu" aria-expanded="false" title="More actions" aria-label="More actions">' + Club.icon('more') + '</button></div></header>';
  }
  function stepsHtml(f) {
    const s = f.stage, lost = s === 'Lost', t = today();
    /* where the stored stage sits on the four steps: 0 tour, 1 price, 2 deposit and contract, 3 plan the day, 4 all done */
    const at = { 'Enquiry': 0, 'Tour booked': 1, 'Proposal sent': 2, 'Deposit paid': 2, 'Confirmed': 3, 'Completed': 4 }[lost ? prevStage(f) : s];
    const sent = stageDate(f, 'Proposal sent'), signed = stageDate(f, 'Confirmed');
    const steps = [
      { l: 'Tour', short: 'Tour', done: f.tour ? (f.tour.date >= t ? 'Booked for ' + wdDate(f.tour.date) + ', ' + fmt.time(f.tour.time) : 'Toured ' + wdDate(f.tour.date)) : 'Done', next: 'Call them and book a tour', later: 'Show them the room' },
      { l: 'Send the price', short: 'Price', done: (sent ? 'Sent ' + fmt.dateShort(sent) : 'Sent') + (f.quote ? ' · ' + fmt.money0(f.quote.total) : ''), next: 'Next', later: 'Choose the package' },
      { l: 'Deposit and contract', short: 'Deposit', done: signed ? 'Contract signed ' + fmt.dateShort(signed) : 'Done', next: s === 'Deposit paid' ? 'Deposit in, contract to sign' : 'Waiting for the deposit', later: 'Holds the date' },
      { l: 'Plan the day', short: 'Plan', done: 'Held ' + fmt.dateShort(f.date), next: 'Guest count, menu, timings', later: 'Guest count, menu, timings' }
    ];
    return '<ol class="fw-steps' + (lost ? ' lost' : '') + '" aria-label="Steps">' + steps.map(function (x, i) {
      const st = i < at ? 'done' : i === at && !lost ? 'now' : '';
      const sub = st === 'done' ? x.done : st === 'now' ? x.next : x.later;
      return '<li class="fw-step ' + st + '"' + (st === 'now' ? ' aria-current="step"' : '') + '><b>' + (st === 'done' ? Club.icon('check') : '') + '<span class="fw-step-n">' + (i + 1) + '.</span> <span class="fw-step-l">' + esc(x.l) + '</span><span class="fw-step-s">' + esc(x.short) + '</span></b><small>' + (st === 'done' ? '<span class="sr-only">Done: </span>' : '') + esc(sub) + '</small></li>';
    }).join('') + '</ol>';
  }
  function nowHtml(f, n) {
    const head = n.prefix === 'All set' ? 'All set' : (n.prefix || 'Next') + ': ' + n.title;
    return '<section class="fw-now' + (f.stage === 'Lost' ? ' lost' : '') + '" aria-label="What to do next"><div><h2>' + esc(head) + '</h2><p>' + esc(n.help) + '</p></div>' +
      (n.key ? '<button type="button" class="btn fw-now-btn" data-action="next">' + esc(n.btn) + '</button>' : '') + '</section>';
  }
  function moneyCardHtml(f, n) {
    const q = f.quote, p = paid(f), b = balance(f), lost = f.stage === 'Lost';
    const deps = (f.deposits || []).slice().sort(function (a, c) { return a.date < c.date ? -1 : 1; });
    const sentYet = FLOW.indexOf(f.stage) >= 2 || (lost && stageDate(f, 'Proposal sent'));
    const priceTxt = q ? money(q.total) + (sentYet ? '' : ' (not sent yet)') : sentYet ? 'No quote saved' : 'Not sent yet';
    const pct = q && q.total ? Math.min(100, Math.round(p / q.total * 100)) : 0;
    const acts = [];
    if (!lost && n.key !== 'deposit') acts.push(ui.btn(isPayment(f) ? 'Take a payment' : 'Take deposit', { sm: true, icon: 'plus', action: 'deposit' }));
    if (!lost && f.stage !== 'Completed') acts.push(ui.btn(q ? 'Change the quote' : 'Build quote', { sm: true, icon: 'edit', action: 'quote' }));
    return '<section class="fw-card fw-money" id="fw-money"><div class="fw-card-top"><h3 class="fw-card-h">Money</h3></div>' +
      '<dl class="fw-kv"><div><dt>Price</dt><dd>' + esc(priceTxt) + '</dd></div><div><dt>Paid</dt><dd>' + money(p) + '</dd></div>' + (lost ? '' : '<div><dt>Still owing</dt><dd class="' + (b > 0 && f.date < today() ? 'late' : '') + '">' + money(Math.max(0, b)) + '</dd></div>') + '</dl>' +
      (q && !lost ? '<span class="fw-bar" aria-hidden="true"><span style="width:' + pct + '%"></span></span>' : '') +
      (acts.length ? '<div class="fw-card-acts">' + acts.join('') + '</div>' : '') +
      (deps.length ? '<button type="button" class="fw-disclose" data-action="pays" aria-expanded="' + ws.payOpen + '"><span>Payments (' + deps.length + ')</span>' + Club.icon('chevronDown') + '</button>' +
        (ws.payOpen ? '<ul class="fw-pays">' + deps.map(function (d) {
          const rc = depositReceiptOf(f, d);
          return '<li' + (rc ? ' data-dep-rc="' + esc(rc.id) + '" title="Open receipt ' + esc(rc.no) + '"' : '') + '><div><b>' + money(d.amount) + '</b><span>' + esc(fmt.date(d.date)) + ' · </span><span class="fw-pm">' + depositLabel(d) + '</span></div>' +
            '<button type="button" class="btn btn-ghost btn-sm btn-icon" data-dep-del="' + esc(d.id || '') + '" title="Remove payment" aria-label="Remove payment of ' + esc(money(d.amount)) + '">' + Club.icon('trash') + '</button></li>';
        }).join('') + '</ul>' : '') : '<p class="fw-card-note">No payments yet. Card payments keep only the brand and last four digits.</p>') +
      '</section>';
  }
  function contactCardHtml(f) {
    return '<section class="fw-card fw-contact fw-click" id="fw-contact" data-action="edit" role="group" aria-label="Contact"><div class="fw-card-top"><h3 class="fw-card-h">Contact</h3><button type="button" class="btn btn-ghost btn-sm" data-action="edit">' + Club.icon('edit') + '<span>Edit</span></button></div>' +
      '<dl class="fw-kv"><div><dt>Name</dt><dd>' + esc(f.contactName) + '</dd></div>' +
      (f.phone ? '<div><dt>Phone</dt><dd><a href="tel:' + esc(String(f.phone).replace(/[^\d+]/g, '')) + '">' + esc(ui.phone(f.phone)) + '</a></dd></div>' : '') +
      (f.email ? '<div><dt>Email</dt><dd><a href="mailto:' + esc(f.email) + '">' + esc(f.email) + '</a></dd></div>' : '') +
      '<div><dt>Coordinator</dt><dd>' + esc(coordName(f)) + '</dd></div></dl></section>';
  }
  function notesCardHtml(f) {
    const asked = f.notes ? '<div class="fw-asked"><b>What they asked about</b><span>' + esc(f.notes) + '</span></div>' : '';
    if (ws.notesEdit) return '<section class="fw-card fw-notes-card" id="fw-notes"><div class="fw-card-top"><h3 class="fw-card-h">Notes</h3></div>' +
      '<textarea class="textarea fn-menu" aria-label="Menu and service notes" placeholder="Menu choices, dietary needs, bar service, vendors">' + esc(ws.notesDraft != null ? ws.notesDraft : f.menuNotes || '') + '</textarea>' +
      '<div class="fw-card-acts">' + ui.btn('Cancel', { sm: true, action: 'notes-cancel' }) + ui.btn('Save notes', { sm: true, kind: 'primary', action: 'notes-save' }) + '</div>' + asked + '</section>';
    return '<section class="fw-card fw-notes-card fw-click" id="fw-notes" data-action="notes" role="group" aria-label="Notes"><div class="fw-card-top"><h3 class="fw-card-h">Notes</h3>' + (f.menuNotes ? '<button type="button" class="btn btn-ghost btn-sm" data-action="notes">' + Club.icon('edit') + '<span>Edit</span></button>' : '') + '</div>' +
      (f.menuNotes ? '<p class="fw-notes">' + esc(f.menuNotes) + '</p>' : '<button type="button" class="fw-notes-empty" data-action="notes">Menu choices, dietary needs, bar, vendors. Tap to write.</button>') + asked + '</section>';
  }
  function foldHtml(id, title, right, open, body, locked) {
    return '<section class="fw-fold' + (open ? ' open' : '') + '" id="fw-' + id + '"><button type="button" class="fw-fold-h" data-fold="' + id + '" aria-expanded="' + open + '"' + (locked ? ' disabled' : '') + '><span>' + title + '</span><span class="fw-fold-r">' + esc(right) + (locked ? '' : Club.icon('chevronDown')) + '</span></button>' +
      (open ? '<div class="fw-fold-b">' + body + '</div>' : '') + '</section>';
  }
  function planHtml(f, n) {
    const rs = f.runSheet || [], lost = f.stage === 'Lost', locked = lost || FLOW.indexOf(f.stage) < 3;
    const right = lost ? 'Reopen to plan' : locked ? 'Opens at step 4' : rs.length ? rs.length + (rs.length === 1 ? ' timing' : ' timings') : 'No timings yet';
    if (locked) return foldHtml('plan', 'Plan for the day <small>(timings for the kitchen and floor)</small>', right, false, '', true);
    let sheet;
    if (ws.rsEdit) {
      const rows = ws.rsRows;
      sheet = '<div class="fw-rs-edit">' + (rows.length ? '<ol class="fn-rs">' + rows.map(function (r, i) {
        return '<li><input class="input fn-rs-time" type="time" value="' + esc(r.time || '') + '" data-i="' + i + '" data-k="time" aria-label="Time"><input class="input" value="' + esc(r.item || '') + '" data-i="' + i + '" data-k="item" aria-label="What happens" placeholder="What happens"><button type="button" class="btn btn-ghost btn-sm btn-icon" data-rs-del="' + i + '" title="Remove" aria-label="Remove">' + Club.icon('close') + '</button></li>';
      }).join('') + '</ol>' : '<p class="fw-empty-line">No timings yet. Add arrivals, dinner, speeches and last call.</p>') +
        '<div class="fw-rs-foot">' + ui.btn('Add a timing', { sm: true, icon: 'plus', action: 'rs-add' }) + '<span class="fw-grow"></span>' + ui.btn('Cancel', { sm: true, action: 'rs-cancel' }) + ui.btn('Save timings', { sm: true, kind: 'primary', action: 'rs-save' }) + '</div></div>';
    } else sheet = rs.length ? '<ol class="fw-rs">' + rs.map(function (r) { return '<li><span class="fw-tm">' + esc(r.time ? fmt.time(r.time) : 'Time to be confirmed') + '</span><span class="fw-ln" aria-hidden="true"></span><span>' + esc(r.item) + '</span></li>'; }).join('') + '</ol>'
      : '<p class="fw-empty-line">No timings yet. Add arrivals, dinner, speeches and last call once the details firm up.</p>';
    const nd = numbersDue(f);
    const guests = '<div class="fw-plan-guests"><div><b>' + f.guests + ' guests</b><span>' + esc(f.finalGuestsAt ? 'Final count confirmed ' + fmt.dateShort(f.finalGuestsAt) : nd ? 'Final count due ' + wdDate(nd.date) : 'Confirm the final count closer to the date') + '</span></div>' +
      (n.key !== 'guests' && f.stage !== 'Completed' ? ui.btn('Final guest count', { sm: true, action: 'guests' }) : '') + '</div>';
    const acts = ws.rsEdit ? '' : '<div class="fw-plan-acts">' + (n.key === 'plan' ? '' : ui.btn(rs.length ? 'Change timings' : 'Add timings', { sm: true, icon: rs.length ? 'edit' : 'plus', action: 'rs-edit' })) +
      (n.key === 'print-plan' ? '' : '<button type="button" class="btn btn-sm" data-action="print-rs"' + (rs.length ? '' : ' disabled') + '>' + Club.icon('print') + '<span>Print plan for the day</span></button>') + '</div>';
    return foldHtml('plan', 'Plan for the day <small>(timings for the kitchen and floor)</small>', right, ws.open.plan, guests + sheet + acts);
  }
  function docsHtml(f) {
    const q = f.quote, sent = stageDate(f, 'Proposal sent');
    const deps = (f.deposits || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    const items = '<ul class="fw-docs">' +
      '<li data-action="letter"><span class="fw-di-ic">' + Club.icon('mail') + '</span><div><div class="fw-doc-n">Price letter</div><div class="fw-ds">' + esc(sent ? 'Sent ' + fmt.date(sent) + (q ? ', ' + money(q.total) : '') : q ? 'Not sent yet, ' + money(q.total) : 'Drafted from the package until you save a quote') + '</div></div><div class="fw-doc-acts">' +
        ui.btn('Preview', { sm: true, icon: 'eye', action: 'letter' }) + '<button type="button" class="btn btn-sm btn-icon" data-action="print" title="Print the price letter" aria-label="Print the price letter">' + Club.icon('print') + '</button></div></li>' +
      deps.map(function (d, i) {
        const rc = depositReceiptOf(f, d);
        return '<li' + (rc ? ' data-dep-rc="' + esc(rc.id) + '"' : '') + '><span class="fw-di-ic">' + Club.icon('billing') + '</span><div><div class="fw-doc-n">Receipt, ' + (i === 0 ? 'deposit' : 'payment') + ' of ' + esc(money(d.amount)) + '</div><div class="fw-ds">' + esc(fmt.date(d.date)) + (rc ? ', ' + esc(rc.no) + ', counted in that day\'s close' : ', no receipt on file') + '</div></div>' +
          (rc ? '<button type="button" class="btn btn-sm" data-dep-rc="' + esc(rc.id) + '">Open</button>' : '<span></span>') + '</li>';
      }).join('') + '</ul>';
    const n = 1 + deps.length;
    return foldHtml('docs', 'Documents', n + (n === 1 ? ' document' : ' documents'), ws.open.docs, items);
  }
  function historyHtml(f) {
    const hist = (f.history || []).slice().reverse();
    return foldHtml('hist', 'History', hist.length + (hist.length === 1 ? ' update' : ' updates'), ws.open.hist,
      '<ul class="fw-act">' + hist.map(function (h) { return '<li><b>' + esc(h.note || plain(h.stage)) + '</b><span>' + esc(plain(h.stage) + ' · ' + fmt.date(String(h.at).slice(0, 10))) + '</span></li>'; }).join('') + '</ul>');
  }

  function renderDetail(view, id) {
    closeMenu();
    const f0 = S.find('functions', id);
    if (!f0) {
      view.innerHTML = '<a class="fn-back" href="#/functions">' + Club.icon('chevronLeft') + '<span>Weddings &amp; Events</span></a>' + ui.empty({ icon: 'events', title: 'Event not found', text: 'It may have been deleted. Head back to Weddings & Events to find it.', action: '<a class="btn btn-primary" href="#/functions">Back to Weddings &amp; Events</a>' });
      return;
    }
    if (ws.id !== id) ws = freshWs(id, f0);
    view.innerHTML = '<div class="fw-ev"></div>';
    const root = view.firstElementChild;
    function cur() { return S.find('functions', id); }
    function paint() {
      const f = cur(); if (!f) { renderDetail(view, id); return; }
      const n = nextFor(f), c = conflicts(f.date, f.space, f.id);
      const clash = f.stage !== 'Lost' && f.stage !== 'Completed' && f.date >= today() ? conflictHtml(c) : '';
      root.innerHTML = headHtml(f) + stepsHtml(f) + nowHtml(f, n) + clash +
        '<div class="fw-cards">' + moneyCardHtml(f, n) + contactCardHtml(f) + notesCardHtml(f) + '</div>' +
        '<div class="fw-folds">' + planHtml(f, n) + docsHtml(f) + historyHtml(f) + '</div>';
    }
    function refresh() { paint(); if (Club.app.refreshNav) Club.app.refreshNav(); }
    function focusIn(sel, inner) {
      const box = ui.$(sel, root); if (!box) return;
      const r = box.getBoundingClientRect();
      if (r.top < 80 || r.top > window.innerHeight - 120) box.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
      if (inner) { const i = ui.$(inner, box); if (i && !ui.touchUI()) setTimeout(function () { i.focus({ preventScroll: true }); }, 250); }
    }
    paint(); ui.animateIn(root);

    function startRs() { const f = cur(); ws.rsRows = (f.runSheet || []).map(function (r) { return { time: r.time, item: r.item }; }); if (!ws.rsRows.length) ws.rsRows.push({ time: '', item: '' }); ws.rsEdit = true; ws.open.plan = true; }
    function sortRs() { ws.rsRows.sort(function (a, b) { return (a.time || '99') < (b.time || '99') ? -1 : (a.time || '99') > (b.time || '99') ? 1 : 0; }); }
    function changeQuote() { quoteModal(cur(), refresh); }

    function act(name, b) {
      const f = cur(); if (!f) return;
      switch (name) {
        case 'next': { const n = nextFor(f); return act(n.key === 'print-plan' ? 'print-rs' : n.key === 'plan' ? 'rs-edit' : n.key === 'notes' ? 'notes' : n.key === 'price' ? 'price' : 'step:' + n.key); }
        case 'price': return sendPrice(f, refresh, changeQuote);
        case 'quote': return changeQuote();
        case 'reopen': return reopen(f, refresh);
        case 'tour': return bookTour(f, refresh);
        case 'guests': return finalGuests(f, refresh);
        case 'lost': return markLost(f, refresh);
        case 'back': return stepBack(f, refresh);
        case 'edit': return openForm(f, null, refresh);
        case 'deposit': return recordDeposit(f, refresh);
        case 'delete': return ui.confirm({ title: 'Delete this event?', text: f.name + ' and its quote, payments and history will be removed. Receipts already issued stay in Accounting.', confirmLabel: 'Delete event', danger: true }).then(function (ok) {
          if (!ok) return;
          undoRun(function () { S.remove('functions', id); }, undoOpts('Event deleted', f.name + ' restored', function () { if (location.hash === '#/functions/' + id) Club.app.render(); else Club.app.go('functions/' + id); }));
          Club.app.go('functions');
        });
        case 'more': {
          const n = nextFor(f), back = prevStage(f), items = [{ k: 'edit', label: 'Change date, time or guests', icon: 'edit' }];
          if (OPEN.indexOf(f.stage) >= 0 && n.key !== 'tour') items.push({ k: 'tour', label: f.tour && f.tour.date >= today() ? 'Move the tour' : 'Book a tour', icon: 'calendar' });
          if (f.stage !== 'Lost' && back) items.push({ k: 'back', label: 'Move back a step: ' + plain(back), icon: 'chevronLeft', attrs: ' data-back="' + esc(f.id) + '"' });
          items.push('-');
          if (f.stage !== 'Completed' && f.stage !== 'Lost') items.push({ k: 'lost', label: 'Mark lost', icon: 'close', danger: true, cls: 'fn-move-lost' });
          items.push({ k: 'delete', label: 'Delete event', icon: 'trash', danger: true });
          return openMenu(b, items, function (k) { act(k); });
        }
        case 'pays': ws.payOpen = !ws.payOpen; return paint();
        case 'notes': ws.notesDraft = null; ws.notesEdit = true; paint(); return focusIn('#fw-notes', '.fn-menu');
        case 'notes-cancel': ws.notesEdit = false; ws.notesDraft = null; return paint();
        case 'notes-save': {
          const ta = ui.$('.fn-menu', root), v = ta ? ta.value.trim() : '';
          undoRun(function () { S.update('functions', id, { menuNotes: v }); }, undoOpts('Notes saved', 'Notes put back as they were'));
          ws.notesEdit = false; ws.notesDraft = null; return refresh();
        }
        case 'rs-edit': startRs(); paint(); return focusIn('#fw-plan', 'input[data-k=item]');
        case 'rs-add': { ws.rsRows.push({ time: '', item: '' }); paint(); const ins = ui.$$('#fw-plan input[data-k=item]', root); if (ins.length && !ui.touchUI()) ins[ins.length - 1].focus(); return; }
        case 'rs-cancel': ws.rsEdit = false; ws.rsRows = null; return paint();
        case 'rs-save': {
          const clean = ws.rsRows.filter(function (r) { return (r.item || '').trim(); }).map(function (r) { return { time: r.time, item: r.item.trim() }; })
            .sort(function (a, c) { return (a.time || '99') < (c.time || '99') ? -1 : (a.time || '99') > (c.time || '99') ? 1 : 0; });
          undoRun(function () { S.update('functions', id, { runSheet: clean }); }, undoOpts('Plan for the day saved', 'Plan for the day put back as it was'));
          ws.rsEdit = false; ws.rsRows = null; return refresh();
        }
        case 'print': return printHtml(letterHtml(Object.assign({}, f, { quote: f.quote || makeQuote(f, defaultLines(f)) })));
        case 'print-rs': return printHtml(runSheetHtml(f));
        case 'letter': return sendPrice(f, refresh, changeQuote);
        default:
          if (name.indexOf('step:') === 0) return runStep(f, name.slice(5), refresh);
      }
    }
    ui.on(root, 'click', '[data-action]', function (e, b) {
      if (b.disabled) return;
      /* a card or row that opens something: let its own links and buttons win */
      if (b.classList.contains('fw-click') || b.tagName === 'LI') { if (e.target.closest('a, button, textarea, input') && e.target.closest('a, button, textarea, input') !== b) return; }
      act(b.dataset.action, b);
    });
    ui.on(root, 'click', '[data-fold]', function (e, b) { if (b.disabled) return; const k = b.dataset.fold; ws.open[k] = !ws.open[k]; paint(); });
    ui.on(root, 'click', '[data-rs-del]', function (e, b) { ws.rsRows.splice(+b.dataset.rsDel, 1); paint(); });
    ui.on(root, 'input', '#fw-plan input[data-i]', function (e, inp) { const r = ws.rsRows[+inp.dataset.i]; if (r) r[inp.dataset.k] = inp.value; });
    ui.on(root, 'change', '#fw-plan input[data-k=time]', function (e, inp) { const r = ws.rsRows[+inp.dataset.i]; if (r) r.time = inp.value; sortRs(); paint(); });
    ui.on(root, 'input', '.fn-menu', function (e, ta) { ws.notesDraft = ta.value; });
    ui.on(root, 'click', '[data-dep-rc]', function (e, b) { if (e.target.closest('[data-dep-del]')) return; if (b.tagName === 'LI' && e.target.closest('button') && e.target.closest('button') !== b) return; e.stopPropagation(); Club.receipts.open(b.dataset.depRc); });
    ui.on(root, 'click', '[data-dep-del]', function (e, b) {
      const fresh = cur(); const d = (fresh.deposits || []).find(function (x) { return x.id === b.dataset.depDel; }); if (!d) return;
      ui.confirm({ title: 'Remove this payment?', text: money(d.amount) + ' received ' + fmt.date(d.date) + '. The record is removed and a credit receipt takes it out of today’s close. Refund the client separately if needed.', confirmLabel: 'Remove payment', danger: true }).then(function (ok) {
        if (!ok) return;
        undoRun(function () {
          S.update('functions', id, { deposits: fresh.deposits.filter(function (x) { return x !== d; }), history: (fresh.history || []).concat([{ at: localStamp(), stage: fresh.stage, note: 'Payment of ' + money(d.amount) + ' removed' }]) });
          if (Club.accounting && Club.accounting.depositReversed) { try { Club.accounting.depositReversed('functions', fresh, d); } catch (err) { console.error('Deposit credit receipt failed', err); } }
        }, undoOpts('Payment removed', 'Payment of ' + money(d.amount) + ' restored'));
        refresh();
      });
    });
    /* A step asked for from a list ("Change the price", "Add timings") runs once the page is painted */
    if (pending && pending.id === id) { const a = pending.act; pending = null; setTimeout(function () { act(a === 'plan' ? 'rs-edit' : a); }, 60); }
  }

  /* ---------------- Register ---------------- */
  Club.register({
    id: 'functions', label: 'Weddings & Events', icon: 'events', section: 'Hospitality', order: 15,
    badge: function () { const n = all().filter(function (f) { return f.stage === 'Enquiry'; }).length; return n || null; },
    search: function (q) {
      return all().filter(function (f) { return (f.name + ' ' + f.contactName + ' ' + (f.email || '')).toLowerCase().indexOf(q) >= 0; }).slice(0, 4)
        .map(function (f) { return { label: f.name, sub: f.type + ' · ' + fmt.date(f.date) + ' · ' + plain(f.stage), href: 'functions/' + f.id, icon: 'events' }; });
    },
    render: function (view, params) {
      closeMenu();
      if (params && params[0] === 'packages') { ws = { id: null }; renderPackages(view); return; }
      if (params && params[0]) { renderDetail(view, params[0]); return; }
      ws = { id: null };
      renderMain(view);
    }
  });
})();
