/* Staff: the kitchen screen (#/kitchen), made for a tablet at the Gallery pass (owner-approved mock, Dec 7).
   Three columns, New / Being made / Ready, with every order the kitchen makes:
     - takeout orders (Club.takeout, js/core/takeout.js) for today and any earlier day still in progress, oldest pickup
       first. One big button moves each along: Start (Being made), Ready (Ready for pickup), Picked up.
     - beverage cart orders with food the kitchen makes (Club.cart.kitchenOrders, js/shared/cart-data.js; the menu item's
       "Made in the kitchen" flag, by default the Food category), labelled "Beverage cart · Hole N", oldest first, with
       Start and Ready. Ready means handed to the cart; the cart's own delivery flow (and the dispatch) is unchanged, and
       the card leaves once the cart delivers the order.
   Every step and every note offers Undo on its toast (Club.undo). Note sends the customer a short line they see on
   their order and, members, in Notifications. The card itself opens the order's details (phone number, payment, times).
   A takeout pickup within 10 minutes, or a cart order waiting 10 minutes, that is not ready yet turns warn-coloured.
   Live: redraws on any takeout or cart change (this tab or another) and every 20 seconds for the clock and minutes.
   Sound: a short two-note chime (Web Audio, made here, no file) when a new order arrives. Browsers only allow sound
   after a tap on the page, so the screen asks for one tap; Sound on / off is remembered on this device.
   While open, the staff sidebar and top bar are hidden (body.kx-on); Close kitchen screen goes back to Takeout.
   Styles: css/modules/kitchen.css (kx-). Staff site: English only. */
(function () {
  'use strict';
  const S = Club.store, ui = Club.ui, esc = ui.esc, fmt = Club.fmt, T = Club.takeout;
  if (!T) return;
  const MUTE_KEY = 'stboniface.kitchen.muted';
  const SOON_MIN = 10;
  const COLS = [['new', 'New'], ['preparing', 'Being made'], ['ready', 'Ready']];

  /* Kept across redraws and re-renders (another tab's change re-renders the whole page), so a new order chimes once. */
  let seen = null;
  let actx = null;
  const stats = { chimes: 0, lastChimeAt: null };

  function C() { return Club.cart || null; }
  function today() { return Club.date.today(); }
  function staffName() { return Club.user ? (Club.user.firstName + ' ' + (Club.user.lastName || '')).trim() : 'Kitchen'; }
  function muted() { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { return false; } }
  function setMuted(on) { try { if (on) localStorage.setItem(MUTE_KEY, '1'); else localStorage.removeItem(MUTE_KEY); } catch (e) { /* private mode */ } }
  function toMin(t) { const p = String(t || '0:0').split(':'); return (+p[0]) * 60 + (+p[1] || 0); }
  function pickupMs(o) { const d = fmt.toDate(o.date); d.setHours(0, toMin(o.time), 0, 0); return d.getTime(); }
  function mins(ms) { return Math.round(ms / 60000); }
  function hmOf(ms) { return fmt.time(new Date(ms)); }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  function kindWord(k) { return k === 'member' ? 'Member' : 'Public'; }

  /* ---------------- Sound ---------------- */
  function audioOk() { return !!(window.AudioContext || window.webkitAudioContext); }
  function unlock() {
    if (!audioOk()) return;
    try {
      if (!actx) { const AC = window.AudioContext || window.webkitAudioContext; actx = new AC(); }
      if (actx.state === 'suspended') actx.resume();
    } catch (e) { actx = null; }
  }
  function soundLive() { return !!actx && actx.state === 'running'; }
  /** Two short sine notes, A5 then E6, about half a second in all. */
  function chime() {
    stats.chimes++; stats.lastChimeAt = Date.now();
    if (muted() || !soundLive()) return;
    try {
      const t0 = actx.currentTime + 0.02;
      [[880, 0], [1318.5, 0.18]].forEach(function (n) {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = 'sine'; o.frequency.value = n[0];
        g.gain.setValueAtTime(0.0001, t0 + n[1]);
        g.gain.exponentialRampToValueAtTime(0.28, t0 + n[1] + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + n[1] + 0.34);
        o.connect(g); g.connect(actx.destination);
        o.start(t0 + n[1]); o.stop(t0 + n[1] + 0.38);
      });
    } catch (e) { /* no sound on this device */ }
  }

  /* ---------------- The orders, as cards ---------------- */
  /** Every order on the screen: { key, kind: 'takeout'|'cart', col, sort, doc } */
  function entries() {
    const td = today(), out = [];
    S.all(T.COLL).forEach(function (o) {
      if (['new', 'preparing', 'ready'].indexOf(o.status) < 0 || o.date > td) return;
      const st = T.stepTimes(o);
      out.push({ key: 'to:' + o.id, kind: 'takeout', col: o.status, doc: o, sort: o.status === 'ready' ? Date.parse(st.ready || o.readyAt || o.placedAt) : pickupMs(o) });
    });
    const cart = C();
    if (cart && cart.kitchenOrders) cart.kitchenOrders().forEach(function (d) {
      const st = cart.kitchenStatus(d) || 'new';
      out.push({ key: 'co:' + d.id, kind: 'cart', col: st, doc: d, sort: st === 'ready' ? Date.parse((d.kitchen && d.kitchen.readyAt) || 0) || d.placedAt : d.placedAt });
    });
    return out;
  }
  function laterCount() { const td = today(); return S.all(T.COLL).filter(function (o) { return T.active(o) && o.date > td; }).length; }

  function whenHTML(e) {
    const now = Date.now();
    if (e.kind === 'takeout') {
      const o = e.doc;
      if (e.col === 'ready') {
        const r = Date.parse(T.stepTimes(o).ready || o.readyAt || o.placedAt);
        return { cls: '', html: '<span>Ready since ' + esc(hmOf(r)) + '</span><span>waiting ' + esc(Math.max(0, mins(now - r))) + ' min</span>' };
      }
      const left = mins(pickupMs(o) - now), day = o.date === today() ? '' : fmt.dateShort(o.date) + ', ';
      const soon = left <= SOON_MIN;
      return { cls: soon ? ' is-soon' : '', html: '<span>Pickup ' + esc(day + fmt.time(o.time)) + '</span><span>' + (left > 0 ? 'in ' + esc(left) + ' min' : left === 0 ? 'now' : esc(-left) + ' min late') + '</span>' };
    }
    const d = e.doc;
    if (e.col === 'ready') { const r = Date.parse((d.kitchen && d.kitchen.readyAt) || 0) || now; return { cls: '', html: '<span>Handed over ' + esc(hmOf(r)) + '</span><span>' + esc(d.cartName ? d.cartName + ', cart ' + d.cartId : 'Cart ' + (d.cartId || '')) + '</span>' }; }
    const waited = Math.max(0, mins(now - d.placedAt));
    return { cls: waited >= SOON_MIN ? ' is-soon' : '', html: '<span>Ordered ' + esc(hmOf(d.placedAt)) + '</span><span>' + (waited < 1 ? 'just now' : esc(waited) + ' min ago') + '</span>' };
  }
  function itemsHTML(e) {
    if (e.kind === 'takeout') return '<ul class="kx-items">' + e.doc.items.map(function (l) { return '<li><b class="num">' + esc(l.qty) + '×</b><span>' + esc(l.name) + '</span></li>'; }).join('') + '</ul>';
    const k = C().kitchenItems(e.doc), rest = (e.doc.items || []).filter(function (it) { return k.indexOf(it) < 0; });
    return '<ul class="kx-items">' + k.map(function (it) { return '<li><b class="num">' + esc(it.qty) + '×</b><span>' + esc(it.name) + (it.size ? '<small>' + esc(it.size) + '</small>' : '') + '</span></li>'; }).join('') + '</ul>' +
      (rest.length ? '<p class="kx-also">From the cart, not the kitchen: ' + esc(C().itemsText(rest)) + '</p>' : '');
  }
  function goBtn(e) {
    const id = esc(e.doc.id), kind = e.kind;
    const btn = function (to, label) { return '<button type="button" class="kx-go" data-kx-go="' + to + '" data-kind="' + kind + '" data-id="' + id + '">' + esc(label) + '</button>'; };
    if (e.col === 'new') return btn('preparing', 'Start');
    if (e.col === 'preparing') return btn('ready', 'Ready');
    return kind === 'takeout' ? btn('picked-up', 'Picked up') : '<span class="kx-handed">With the cart</span>';
  }
  function cardHTML(e, fresh) {
    const d = e.doc, w = whenHTML(e);
    const name = e.kind === 'takeout' ? (d.customer || {}).name : d.name;
    const kind = e.kind === 'takeout' ? kindWord((d.customer || {}).kind) : kindWord(d.golferType);
    const head = e.kind === 'takeout' ? '<span class="kx-code">' + esc(T.code(d)) + '</span>' : '<span class="kx-code kx-code-cart">Beverage cart · Hole ' + esc(d.hole) + '</span>';
    const req = e.kind === 'takeout' ? d.notes : d.note;
    const label = (e.kind === 'takeout' ? 'Takeout ' + T.code(d) : 'Beverage cart order, hole ' + d.hole) + ', ' + name + '. Open details';
    return '<article class="kx-card' + w.cls + (fresh ? ' is-fresh' : '') + '" data-kx-card="' + esc(e.key) + '" tabindex="0" role="button" aria-label="' + esc(label) + '">' +
      '<div class="kx-row">' + head + '<span class="kx-when' + w.cls + '">' + w.html + '</span></div>' +
      '<p class="kx-who"><span>' + esc(name) + '</span> · <span class="kx-src">' + esc(kind) + '</span></p>' +
      itemsHTML(e) +
      (req ? '<p class="kx-cnote">Customer: “' + esc(req) + '”</p>' : '') +
      (d.staffNotes || []).map(function (n) { return '<p class="kx-snote">Note sent: “' + esc(n.text) + '”</p>'; }).join('') +
      '<div class="kx-acts">' + goBtn(e) + '<button type="button" class="kx-note" data-kx-note="' + esc(e.key) + '" aria-label="Send a note to ' + esc(name) + '">Note</button></div>' +
    '</article>';
  }
  function find(key) {
    const id = key.slice(3);
    if (key.indexOf('to:') === 0) { const o = T.get(id); return o ? { kind: 'takeout', doc: o } : null; }
    const d = C() ? C().order(id) : null; return d ? { kind: 'cart', doc: d } : null;
  }

  /* ---------------- Details (the card opens it) ---------------- */
  function detailsModal(key) {
    const x = find(key); if (!x) return;
    const d = x.doc, rows = [];
    const row = function (k, v) { rows.push('<dt>' + esc(k) + '</dt><dd>' + v + '</dd>'); };
    if (x.kind === 'takeout') {
      const c = d.customer || {}, t = T.stepTimes(d), p = d.payment || {};
      row('Customer', esc(c.name) + ' · ' + esc(kindWord(c.kind)));
      if (c.phone) row('Phone', '<a href="tel:' + esc(String(c.phone).replace(/[^\d+]/g, '')) + '">' + esc(c.phone) + '</a>');
      row('Pickup', esc(T.pickupText(d)));
      row('Items', esc(d.items.map(function (l) { return l.qty + ' × ' + l.name; }).join(', ')));
      if (d.notes) row('Customer’s request', esc(d.notes));
      row('Paid', esc(fmt.money(d.total) + (p.label ? ' · ' + p.label : '')));
      row('Received', esc(hmOf(Date.parse(t.new))));
      if (t.preparing) row('Started', esc(hmOf(Date.parse(t.preparing))));
      if (t.ready) row('Ready', esc(hmOf(Date.parse(t.ready))));
    } else {
      const k = d.kitchen || {};
      row('Golfer', esc(d.name) + ' · ' + esc(kindWord(d.golferType)) + (d.groupSize > 1 ? ' · group of ' + esc(d.groupSize) : ''));
      row('Where', 'Hole ' + esc(d.hole));
      row('Cart', esc(d.cartName ? d.cartName + ', cart ' + d.cartId : 'Cart ' + (d.cartId || '')));
      row('Items', esc(C().itemsText(d.items)));
      if (d.note) row('Golfer’s note', esc(d.note));
      row('Ordered', esc(hmOf(d.placedAt)));
      if (k.preparingAt) row('Started', esc(hmOf(Date.parse(k.preparingAt))));
      if (k.readyAt) row('Handed to the cart', esc(hmOf(Date.parse(k.readyAt))));
    }
    (d.staffNotes || []).forEach(function (n) { row('Note sent ' + hmOf(Date.parse(n.at)), '“' + esc(n.text) + '”'); });
    ui.modal({ eyebrow: x.kind === 'takeout' ? 'Takeout' : 'Beverage cart', title: x.kind === 'takeout' ? 'Order ' + T.code(d) : 'Hole ' + d.hole + ' · ' + d.name,
      body: '<dl class="kv kx-kv">' + rows.join('') + '</dl>', actions: [{ label: 'Close', kind: 'primary' }] });
  }

  function render(view) {
    document.body.classList.add('kx-on');
    view.classList.add('kx-page');
    const fsOk = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
    view.innerHTML = '<div class="kx">' +
      '<header class="kx-top"><div class="kx-title"><h1>Kitchen</h1><p class="kx-sub"></p></div>' +
        '<div class="kx-tools"><button type="button" class="kx-tool kx-sound" data-kx="sound"></button>' +
          (fsOk ? '<button type="button" class="kx-tool kx-fs" data-kx="fs">Full screen</button>' : '') +
          '<button type="button" class="kx-tool kx-exit" data-kx="exit">Close kitchen screen</button></div></header>' +
      '<p class="kx-unlock" role="status" hidden>Tap anywhere on the screen to turn on the new-order sound.</p>' +
      '<div class="kx-cols"></div></div>';
    const cols = ui.$('.kx-cols', view), sub = ui.$('.kx-sub', view);

    function paintSound() {
      const b = ui.$('.kx-sound', view), on = !muted();
      b.textContent = on ? 'Sound on' : 'Sound off';
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', on ? 'New-order sound is on. Turn it off' : 'New-order sound is off. Turn it on');
      ui.$('.kx-unlock', view).hidden = !on || soundLive() || !audioOk();
    }
    function draw() {
      if (!view.isConnected) return;
      const all = entries(), later = laterCount();
      sub.textContent = 'Takeout and beverage cart · Gallery Taphouse & Grill · ' + fmt.weekday(today()) + ' ' + fmt.time(new Date()) +
        (later ? ' · ' + plural(later, 'order') + ' for later days' : '');
      const keysNew = all.filter(function (e) { return e.col === 'new'; }).map(function (e) { return e.key; });
      const fresh = {};
      if (seen === null) seen = new Set(all.map(function (e) { return e.key; }));
      else {
        let any = false;
        keysNew.forEach(function (k) { if (!seen.has(k)) { fresh[k] = 1; any = true; } });
        all.forEach(function (e) { seen.add(e.key); });
        if (any) chime();
      }
      cols.innerHTML = COLS.map(function (c) {
        const list = all.filter(function (e) { return e.col === c[0]; }).sort(function (a, b) { return a.sort - b.sort; });
        return '<section class="kx-col" aria-labelledby="kx-h-' + c[0] + '"><h2 id="kx-h-' + c[0] + '"><span>' + esc(c[1]) + '</span><b class="kx-n" aria-label="' + esc(plural(list.length, 'order')) + '">' + list.length + '</b></h2>' +
          (list.length ? list.map(function (e) { return cardHTML(e, fresh[e.key]); }).join('') : '<p class="kx-empty">' + (c[0] === 'new' ? 'New orders appear here as they come in.' : c[0] === 'preparing' ? 'Nothing on the go.' : 'Nothing waiting.') + '</p>') +
        '</section>';
      }).join('');
      paintSound();
    }
    let t = null;
    function soon() { clearTimeout(t); t = setTimeout(function () { if (!document.querySelector('.overlay')) draw(); else soon(); }, 80); }

    /* A step: Start, Ready, Picked up (Undo on the toast) */
    function step(b) {
      const kind = b.dataset.kind, id = b.dataset.id, to = b.dataset.kxGo;
      if (kind === 'takeout') {
        const o = T.get(id); if (!o) return;
        const from = o.status, code = T.code(o);
        const rec = Club.undo.track(function () { return T.setStatus(id, to, staffName()); });
        if (!rec.result || rec.result.status !== to) { ui.toast('This order has changed. The screen has been refreshed', 'bad'); draw(); return; }
        const msg = to === 'preparing' ? code + ' is being made' : to === 'ready' ? code + ' is ready for pickup' : code + ' picked up';
        Club.undo.offer(msg, rec, { after: draw, undone: code + ' is back to ' + ({ new: 'new', preparing: 'being made', ready: 'ready' }[from] || from) });
      } else {
        const d = C().order(id); if (!d) return;
        const from = C().kitchenStatus(d) || 'new';
        const rec = Club.undo.track(function () { return C().setKitchen(id, to, staffName()); });
        if (!rec.result || !rec.result.ok) { ui.toast((rec.result && rec.result.error) || 'This order has changed', 'bad'); draw(); return; }
        const who = 'Hole ' + d.hole + ' (' + d.name + ')';
        Club.undo.offer(to === 'preparing' ? who + ' is being made' : who + ' handed to the cart', rec, { after: draw, undone: who + ' is back to ' + (from === 'new' ? 'new' : 'being made') });
      }
      draw();
    }
    function noteModal(key) {
      const x = find(key); if (!x) return;
      const d = x.doc, name = x.kind === 'takeout' ? (d.customer || {}).name : d.name;
      const member = x.kind === 'takeout' ? (d.customer || {}).kind === 'member' : d.golferType === 'member';
      const max = x.kind === 'takeout' ? T.NOTE_MAX : C().NOTE_MAX;
      ui.modal({ eyebrow: (x.kind === 'takeout' ? T.code(d) : 'Beverage cart · Hole ' + d.hole) + ' · ' + name, title: 'Send a note to the customer',
        body: '<form novalidate onsubmit="return false"><div class="field"><label for="kx-note-t">Note</label><textarea class="textarea" id="kx-note-t" name="text" rows="3" maxlength="' + max + '" placeholder="Out of fries, swapped for a side salad"></textarea>' +
          '<span class="field-hint">' + (member ? 'They see it on their order and in their notifications.' : 'They see it on their order page.') + '</span></div></form>',
        actions: [{ label: 'Cancel', kind: 'ghost' }, { label: 'Send note', kind: 'primary', onClick: function (api) {
          const f = ui.$('textarea', api.body), text = String(f.value || '').trim();
          if (!text) { f.classList.add('invalid'); if (!ui.$('.field-error', api.body)) f.insertAdjacentHTML('afterend', '<span class="field-error">Write the note first.</span>'); f.focus(); return false; }
          Club.undo.run(function () { return x.kind === 'takeout' ? T.addNote(d.id, text, staffName()) : C().addNote(d.id, text, staffName(), 'kitchen'); },
            { message: 'Note sent to ' + name, after: draw, undone: 'Note taken back' });
          setTimeout(draw, 0);
        } }] });
    }

    /* The first tap anywhere turns the sound on (browsers block sound until then). */
    view.addEventListener('pointerdown', function () { const was = soundLive(); unlock(); if (!was) setTimeout(paintSound, 60); }, true);
    view.addEventListener('keydown', function () { if (!soundLive()) { unlock(); setTimeout(paintSound, 60); } }, true);
    ui.on(view, 'click', '[data-kx=sound]', function () { setMuted(!muted()); unlock(); paintSound(); ui.toast(muted() ? 'New-order sound off' : 'New-order sound on'); });
    ui.on(view, 'click', '[data-kx=exit]', function () { location.hash = '#/takeout'; });
    ui.on(view, 'click', '[data-kx=fs]', function () {
      const el = document.documentElement, on = document.fullscreenElement || document.webkitFullscreenElement;
      try {
        if (on) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
        else (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
      } catch (e) { /* not allowed here */ }
    });
    ui.on(view, 'click', '[data-kx-go]', function (e, b) { step(b); });
    ui.on(view, 'click', '[data-kx-note]', function (e, b) { noteModal(b.dataset.kxNote); });
    ui.on(view, 'click', '.kx-card', function (e, card) { if (e.target.closest('button, a')) return; detailsModal(card.dataset.kxCard); });
    ui.on(view, 'keydown', '.kx-card', function (e, card) { if (e.target !== card || (e.key !== 'Enter' && e.key !== ' ')) return; e.preventDefault(); detailsModal(card.dataset.kxCard); });

    draw();
    const offT = S.subscribe(T.COLL, soon);
    const offC = C() && C().onChange ? C().onChange(soon) : function () {};
    const tick = setInterval(function () { if (!document.querySelector('.overlay')) draw(); }, 20000);
    return function () {
      offT(); offC(); clearInterval(tick); clearTimeout(t);
      document.body.classList.remove('kx-on');
      const fs = document.fullscreenElement || document.webkitFullscreenElement;
      if (fs) { try { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) { /* ignore */ } }
    };
  }

  Club.kitchen = { stats: stats, chime: chime };
  Club.register({ id: 'kitchen', label: 'Kitchen screen', icon: 'chef', section: 'Hospitality', order: 13, render: render });
})();
