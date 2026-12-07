/* Staff: "Scan card" with the device camera, for the members' digital membership card (js/portal/card.js).
   The card's QR code holds "STB-M-<member number>" (Club.members.cardCode). A barcode scanner that types the code
   (keyboard wedge) needs nothing from here: the search boxes take the code as typed, and the pro shop register picks the
   member from a scan anywhere on the page (Club.barcode.listen).
   The camera way uses Club.barcode.camera (js/core/barcode.js): the browser's BarcodeDetector where it exists, and the
   bundled ZXing reader (js/vendor/barcode-reader.js) everywhere else, so it works in Safari on an iPad, iPhone or Mac too.
   Club.cardScan.supported() -> boolean (a camera and a reader)
   Club.cardScan.button(cls) -> '<button ... data-card-scan>' HTML, or '' where unsupported
   Club.cardScan.open(onMember(member)) -> opens the camera dialog; calls onMember once with the member found. */
(function () {
  const ui = Club.ui, esc = ui.esc;

  function supported() {
    return !!(Club.barcode && Club.barcode.canCamera()) && window.isSecureContext !== false;
  }
  function button(cls) {
    if (!supported()) return '';
    return '<button type="button" class="btn btn-ghost btn-icon ' + esc(cls || '') + '" data-card-scan aria-label="Scan membership card" title="Scan membership card">' + Club.icon('scan') + '</button>';
  }

  function open(onMember) {
    if (!supported()) return null;
    return Club.barcode.camera({ eyebrow: 'Camera', title: 'Scan membership card', qr: true, hint: 'Hold the card code inside the frame',
      onCode: function (raw) {
        const v = String(raw || '').trim();
        const m = /^stb/i.test(v) ? Club.members.fromCode(v) : null;
        if (m) { Club.barcode.beep('ok'); setTimeout(function () { onMember(m); }, 0); return { close: true }; }
        Club.barcode.beep('bad');
        return { ok: false, msg: /^stb/i.test(v) ? 'That card code does not match a member: ' + v : 'That is not a membership card: ' + v };
      } });
  }

  Club.cardScan = { supported: supported, button: button, open: open };
})();
