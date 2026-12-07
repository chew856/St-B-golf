/* Club.barcode: barcode scanning and labels on the staff site (pro shop register, receiving, stock count, gift cards).
   Loaded on index.html after js/vendor/barcode-reader.js (window.ZXingLite) and js/core/shop.js. Styles: css/barcode.css.

   Hand scanners: the shop's scanner (a keyboard-wedge USB or Bluetooth scanner such as the Socket Mobile S740 or Zebra
   DS2278) types the code and then Enter, very fast. listen() tells that apart from a person typing: at least 4 characters
   with an average gap under 40 ms, then Enter. It works anywhere on the page without a focused field; when a field had
   focus, the scanned characters are taken back out of it, so a scan never lands in the search box or a quantity.
     const off = Club.barcode.listen(function (code) { ... }, { scope: viewOrModalElement });
   Listeners stack: the newest one whose scope is on top (the page, or the open dialog it belongs to) gets the scan. While
   a dialog that has no listener of its own is open (for example the gift card code box), the scan is left to its fields.
   A field marked data-scan-field always keeps what is scanned into it.
     Club.barcode.feed(code)   hands a code to the listener on top (the camera uses this).

   Camera: camera({ title, eyebrow, hint, continuous, qr, onCode(code, format) -> { msg, ok, close } }) opens a dialog with
   the camera (the back camera on an iPad or phone). It reads with the browser's BarcodeDetector where it exists (Chrome on
   Android, ChromeOS, macOS) and with the bundled ZXing reader everywhere else, Safari included (EAN-13, EAN-8, UPC-A,
   UPC-E, Code 128, QR). continuous keeps the camera open for the next item (Done closes it); the same code is not read
   twice while it stays in view. cameraButton(label, cls) is the button markup (data-bc-camera).
   canCamera() -> boolean.

   beep('ok'|'bad'): a short tone through Web Audio (unlocked by the first tap or key press on the page).

   Labels: svg(code, opts) is Club.shop.barcodeSVG (Code 128, or EAN-13 / UPC-A for supplier numbers).
     labelsHTML(labels, layout) / printLabels(labels, layout)   labels: [{ name, size, code, price }],
     layout 'roll' (one label per page, 62 mm wide continuous roll: Brother QL-820NWB DK-2205, or a 62 mm wide label on a
     Zebra ZD411) or 'letter' (letter-size sheet, 3 across and 10 down, 2.625 by 1 inch labels). printLabels prints with
     window.print() and nothing else on the page. */
(function () {
  'use strict';
  const ui = Club.ui, esc = ui.esc;
  const MIN_LEN = 4, AVG_GAP = 40, MAX_GAP = 100;

  /* ---------------- Sound ---------------- */
  let ac = null;
  function audio() {
    try {
      if (!ac) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; ac = new A(); }
      if (ac.state === 'suspended' && ac.resume) ac.resume().catch(function () { /* resumed on the next tap */ });
      return ac;
    } catch (e) { return null; }
  }
  /* Safari only plays sound once the page has been touched: start the audio on the first tap or key press. */
  function unlock() { audio(); document.removeEventListener('pointerdown', unlock, true); document.removeEventListener('keydown', unlock, true); }
  document.addEventListener('pointerdown', unlock, true); document.addEventListener('keydown', unlock, true);
  function beep(kind) {
    const a = audio(); if (!a || a.state !== 'running') return;
    try {
      const tones = kind === 'bad' ? [[330, 0, 0.12], [262, 0.14, 0.16]] : [[1760, 0, 0.08]];
      tones.forEach(function (t) {
        const o = a.createOscillator(), g = a.createGain(), at = a.currentTime + t[1];
        o.type = 'sine'; o.frequency.value = t[0];
        g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.18, at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, at + t[2]);
        o.connect(g); g.connect(a.destination); o.start(at); o.stop(at + t[2] + 0.02);
      });
    } catch (e) { /* no sound on this device */ }
  }

  /* ---------------- Hand scanner (keyboard wedge) ---------------- */
  const stack = [];
  let buf = '', times = [], lastT = 0, field = null, fieldVal = null;
  function reset() { buf = ''; times = []; field = null; fieldVal = null; }
  function topOverlay() { const a = ui.$$('.overlay:not(.closing)'); return a.length ? a[a.length - 1] : null; }
  function active() {
    const ov = topOverlay();
    for (let i = stack.length - 1; i >= 0; i--) {
      const h = stack[i], sc = h.scope;
      if (sc && !document.contains(sc)) continue;
      const inOv = sc && sc.closest ? sc.closest('.overlay') : null;
      if (ov ? inOv === ov : !inOv) return h;
    }
    return null;
  }
  function editable(n) { return n && (n.tagName === 'INPUT' || n.tagName === 'TEXTAREA') && !n.readOnly && !n.disabled ? n : null; }
  function looksScanned(now) {
    if (buf.length < MIN_LEN || now - lastT > MAX_GAP) return false;
    let max = 0; for (let i = 1; i < times.length; i++) max = Math.max(max, times[i] - times[i - 1]);
    return (times[times.length - 1] - times[0]) / (times.length - 1) <= AVG_GAP && max <= MAX_GAP;
  }
  function onKey(e) {
    if (!stack.length) return;
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) { reset(); return; }
    const now = performance.now();
    if (e.key === 'Enter') {
      if (looksScanned(now)) {
        const h = active(), keep = field && field.closest && field.closest('[data-scan-field]');
        if (h && !keep) {
          e.preventDefault(); e.stopPropagation();
          const code = buf.trim();
          if (field && fieldVal != null && field.value !== fieldVal) { field.value = fieldVal; field.dispatchEvent(new Event('input', { bubbles: true })); }
          reset();
          deliver(h, code, 'scanner');
          return;
        }
      }
      reset(); return;
    }
    if (e.key === 'Shift' || e.key === 'CapsLock') return;
    if (!e.key || e.key.length !== 1) { reset(); return; }
    if (now - lastT > MAX_GAP || !buf) { reset(); field = editable(document.activeElement); fieldVal = field ? field.value : null; }
    buf += e.key; times.push(now); lastT = now;
  }
  document.addEventListener('keydown', onKey, true);
  function deliver(h, code, via) {
    if (!code) return;
    try { h.fn(code, { via: via || 'scanner' }); } catch (err) { console.error('Scan handler failed', err); }
  }
  /** Listen for scans: fn(code, { via: 'scanner'|'camera'|'typed' }). opts.scope: the element it belongs to (the page view
      or a dialog). Returns a function that stops listening. */
  function listen(fn, opts) {
    const h = { fn: fn, scope: (opts && opts.scope) || null };
    stack.push(h);
    return function () { const i = stack.indexOf(h); if (i >= 0) stack.splice(i, 1); };
  }
  /** Hand a code to the listener on top, as if it was scanned. */
  function feed(code, via) { const h = active() || stack[stack.length - 1]; if (h) deliver(h, String(code || '').trim(), via || 'typed'); return !!h; }

  /* ---------------- Camera ---------------- */
  const WANT = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'qr_code'];
  function canCamera() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && (typeof window.BarcodeDetector === 'function' || !!window.ZXingLite); }
  function cameraButton(label, cls) {
    return '<button type="button" class="btn ' + esc(cls || '') + '" data-bc-camera>' + Club.icon('scan') + '<span>' + esc(label || 'Scan with camera') + '</span></button>';
  }
  /** A reader for video frames: the browser's BarcodeDetector, else the bundled ZXing. -> Promise<reader|null> */
  function makeReader() {
    if (typeof window.BarcodeDetector === 'function') {
      const BD = window.BarcodeDetector;
      const fmts = BD.getSupportedFormats ? BD.getSupportedFormats().catch(function () { return WANT; }) : Promise.resolve(WANT);
      return fmts.then(function (have) {
        const use = WANT.filter(function (f) { return have.indexOf(f) >= 0; });
        if (!use.length) return zxReader();
        const det = new BD({ formats: use });
        return { kind: 'native', read: function (video) { return det.detect(video).then(function (r) { return r && r.length ? { rawValue: r[0].rawValue, format: r[0].format } : null; }); } };
      }).catch(function () { return zxReader(); });
    }
    return Promise.resolve(zxReader());
  }
  function zxReader() {
    if (!window.ZXingLite) return null;
    const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
    let n = 0;
    return { kind: 'zxing', read: function (video) {
      const vw = video.videoWidth, vh = video.videoHeight; if (!vw || !vh) return Promise.resolve(null);
      /* The middle of the picture (where the guide is), at most 960 pixels wide: quick enough on an iPad. */
      const sx = Math.round(vw * 0.06), sw = vw - 2 * sx, sy = Math.round(vh * 0.18), sh = vh - 2 * sy;
      const k = Math.min(1, 960 / sw), cw = Math.round(sw * k), ch = Math.round(sh * k);
      if (cv.width !== cw) cv.width = cw; if (cv.height !== ch) cv.height = ch;
      cx.drawImage(video, sx, sy, sw, sh, 0, 0, cw, ch);
      n++;
      try { return Promise.resolve(window.ZXingLite.decode(cx.getImageData(0, 0, cw, ch), { harder: n % 2 === 0 })); }
      catch (e) { return Promise.resolve(null); }
    } };
  }
  /** The camera dialog. Returns { close } (or null when the browser has no camera access at all). */
  function camera(o) {
    o = o || {};
    let stream = null, timer = null, done = false, reader = null, last = { code: '', at: 0 };
    const d = ui.modal({ eyebrow: o.eyebrow || 'Camera', title: o.title || 'Scan with camera', size: 'bcam-modal',
      body: '<div class="bcam' + (o.qr ? ' is-qr' : '') + '"><video class="bcam-video" playsinline muted autoplay></video><span class="bcam-frame" aria-hidden="true"></span><span class="bcam-hint">' + esc(o.hint || 'Point at the barcode') + '</span></div>' +
        '<p class="bcam-msg" role="status">Starting the camera.</p>' + (o.continuous ? '<p class="bcam-last" aria-live="polite"></p>' : ''),
      actions: [{ label: o.continuous ? 'Done' : 'Cancel', kind: o.continuous ? 'primary' : 'ghost' }],
      onClose: stop });
    if (d.duplicate) return d;
    d.el.classList.add('bcam-dialog');
    const video = ui.$('.bcam-video', d.body), msg = ui.$('.bcam-msg', d.body), lastEl = ui.$('.bcam-last', d.body);
    function stop() {
      done = true; clearTimeout(timer);
      if (stream) stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* already stopped */ } });
      stream = null;
    }
    function found(r) {
      const code = String(r.rawValue || '').trim(), now = Date.now();
      /* The same code is read again only once it has been out of view for a moment (so holding the camera on one tag
         adds it once; show the next tag, or the same one again after moving away). */
      if (!code) return false;
      if (code === last.code && now - last.at < 900) { last.at = now; return false; }
      last = { code: code, at: now };
      let res = null;
      try { res = o.onCode ? o.onCode(code, r.format) : null; } catch (e) { console.error(e); }
      res = res || {};
      if (res.close || (!o.continuous && res.ok !== false)) { stop(); d.close(); return true; }
      const out = lastEl || msg;
      out.textContent = res.msg || code; out.classList.toggle('is-bad', res.ok === false);
      return false;
    }
    function tick() {
      if (done) return;
      reader.read(video).then(function (r) {
        if (done) return;
        if (r && found(r)) return;
        timer = setTimeout(tick, reader.kind === 'native' ? 200 : 110);
      }).catch(function () { if (!done) timer = setTimeout(tick, 400); });
    }
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) {
      msg.textContent = 'This browser cannot use the camera here. Use the hand scanner or type the code.';
      return d;
    }
    makeReader().then(function (rd) {
      if (done) return;
      reader = rd;
      if (!reader) { msg.textContent = 'This browser cannot read barcodes. Use the hand scanner or type the code.'; return; }
      return navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }).then(function (s) {
        if (done) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
        stream = s; video.srcObject = s;
        const p = video.play(); if (p && p.catch) p.catch(function () { /* autoplay muted: starts on its own */ });
        msg.textContent = o.continuous ? 'Hold each barcode inside the frame. Done when you have finished.' : 'Hold the barcode inside the frame.';
        const go = function () { if (!done) tick(); };
        if (video.readyState >= 2) go(); else video.addEventListener('loadeddata', go, { once: true });
      });
    }).catch(function () {
      msg.textContent = 'The camera is not available. Allow camera access for this site, or use the hand scanner or type the code.';
    });
    return d;
  }

  /* ---------------- Labels ---------------- */
  function svg(code, opts) { return Club.shop && Club.shop.barcodeSVG ? Club.shop.barcodeSVG(code, opts) : ''; }
  function labelHTML(l) {
    return '<div class="bc-label"><div class="bc-l-name">' + esc(l.name) + '</div>' +
      (l.size ? '<div class="bc-l-size">Size ' + esc(l.size) + '</div>' : '') +
      '<div class="bc-l-bars">' + svg(l.code, { height: 40, label: 'Barcode ' + l.code }) + '</div>' +
      (l.price != null ? '<div class="bc-l-price">' + esc(Club.fmt.money(l.price)) + '</div>' : '') + '</div>';
  }
  /** The labels as printed: 'roll' one per page, 'letter' 30 to a page (3 across, 10 down). */
  function labelsHTML(labels, layout) {
    if (layout === 'letter') {
      const pages = [];
      for (let i = 0; i < labels.length; i += 30) pages.push(labels.slice(i, i + 30));
      return '<div class="bc-sheet bc-letter">' + pages.map(function (pg) { return '<div class="bc-page">' + pg.map(labelHTML).join('') + '</div>'; }).join('') + '</div>';
    }
    return '<div class="bc-sheet bc-roll">' + labels.map(labelHTML).join('') + '</div>';
  }
  function printLabels(labels, layout) {
    const host = document.createElement('div');
    host.className = 'bc-print'; host.innerHTML = labelsHTML(labels, layout);
    document.body.appendChild(host);
    const st = document.createElement('style');
    st.textContent = layout === 'letter' ? '@page { size: 8.5in 11in; margin: 0; }' : '@page { size: 62mm 40mm; margin: 0; }';
    document.head.appendChild(st);
    document.body.classList.add('bc-printing');
    let cleaned = false;
    const done = function () {
      if (cleaned) return; cleaned = true;
      document.body.classList.remove('bc-printing'); host.remove(); st.remove(); window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    setTimeout(function () { try { window.print(); } catch (e) { done(); } }, 50);
    setTimeout(done, 120000);   /* a browser that never says the print dialog closed */
  }

  Club.barcode = { listen: listen, feed: feed, beep: beep, camera: camera, canCamera: canCamera, cameraButton: cameraButton,
    svg: svg, labelsHTML: labelsHTML, printLabels: printLabels, looksScanned: looksScanned };
})();
