/* Weddings & Events, plain-words layout (Dec 2, 2026): To do ("Your turn", "Waiting on them"), Booked, Calendar,
   Packages and prices, and the four-step event page with its one "Next" button.
   node xc-fw.mjs 1440 | 820 | 390 */
import { makeT, human, modalBtn, undoToast, toastText, clearToasts, open, go, noHScroll } from './xc-lib.mjs';
const T = makeT(); const ok = T.ok;
const W = +process.argv[2] || 1440, phone = W < 769;
const { b, p, errs } = await open(W);
const doc = (id) => p.evaluate(id => JSON.stringify(Club.store.find('functions', id)), id);
const field = (id, k) => p.evaluate(([id, k]) => { const d = Club.store.find('functions', id); return d ? d[k] : undefined; }, [id, k]);
const setVal = (sel, v) => p.evaluate(([s, v]) => { const n = document.querySelector(s); n.value = v; n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, v]);
const text = (sel) => p.evaluate(s => { const n = document.querySelector(s); return n ? n.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
const shot = (n) => p.screenshot({ path: 'fwshots/xc-fw-' + n + '-' + W + '.png', fullPage: true });
const rcCount = (id) => p.evaluate(id => Club.store.all('receipts').filter(r => r.source === 'functions' && r.refId === id).length, id);
const listOf = (id) => p.evaluate(id => { const li = document.querySelector('.fw-list li[data-ev="' + id + '"]'); const sec = li && li.closest('.fw-list-sec'); return sec ? sec.querySelector('.fw-list-h').firstChild.textContent.trim() : null; }, id);
const rowBtn = (id) => p.evaluate(id => { const b = document.querySelector('.fw-list li[data-ev="' + id + '"] [data-step]'); return b ? b.textContent.trim() : null; }, id);
const step = (id) => human(p, '.fw-list li[data-ev="' + id + '"] [data-step]');
const pick = async (sel, opt) => { await human(p, p.locator(sel).locator('xpath=preceding-sibling::button[contains(@class,"cs-btn")]').first()); await human(p, p.locator('.cs-pop .cs-opt', { hasText: opt }).first()); };
const printed = () => p.evaluate(() => (window.__printed || []).slice(-1)[0] || '');
await p.evaluate(() => { window.print = function () { const t = document.querySelector('.fn-print-target'); window.__printed = (window.__printed || []).concat([t ? t.textContent.replace(/\s+/g, ' ') : '']); }; });

try {
/* ================= To do ================= */
await go(p, '#/functions');
ok(JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('.fw-tabs .tab')].map(t => t.firstChild.textContent.trim()))) === '["To do","Booked","Calendar"]', 'main: To do, Booked, Calendar (no pipeline board)');
ok(/^\d+ things? to do ?· ?\d+ events? booked ?· ?next event /.test(await text('.fw-sum')), 'main: one plain summary line', await text('.fw-sum'));
ok(JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('.fw-list-h')].map(h => h.firstChild.textContent.trim()))) === '["Your turn","Waiting on them"]', 'todo: Your turn and Waiting on them');
ok(await p.evaluate(() => [...document.querySelectorAll('.fw-list li.fw-row')].every(li => li.querySelectorAll('[data-step]').length === 1)) && await p.locator('.fw-list .badge, .fw-mini').count() === 0, 'todo: one button per row, no badges or chips');
ok(await p.locator('.fw-list li[data-ev="fn_11"] .fw-r-do.late').count() === 1 && /time to follow up/.test(await text('.fw-list li[data-ev="fn_11"]')), 'todo: past the 14-day rule reads "time to follow up" in red');
await shot('todo');
ok(await noHScroll(p), 'todo: no horizontal scroll');
// Book a tour, Undo, again
let d0 = await doc('fn_16');
await step('fn_16'); await modalBtn(p, 'Book tour');
ok(await field('fn_16', 'stage') === 'Tour booked' && await rowBtn('fn_16') === 'Send the price', 'todo: Book a tour, the row now says Send the price');
await undoToast(p);
ok(await doc('fn_16') === d0 && await rowBtn('fn_16') === 'Book a tour', 'todo: Undo book a tour');
await clearToasts(p);
await step('fn_16'); await modalBtn(p, 'Book tour'); await clearToasts(p);
// Send the price -> Waiting on them
await step('fn_16'); await modalBtn(p, 'Mark as sent');
ok(await field('fn_16', 'stage') === 'Proposal sent' && await listOf('fn_16') === 'Waiting on them' && await rowBtn('fn_16') === 'Take deposit', 'todo: Send the price moves the row to Waiting on them');
await clearToasts(p);
// Take deposit with a receipt; Undo nets the close
d0 = await doc('fn_16'); let cs0 = await p.evaluate(() => __cs()), rc0 = await rcCount('fn_16');
await step('fn_16'); await human(p, p.locator('.modal .segmented button', { hasText: 'Cash' })); await modalBtn(p, 'Record deposit');
ok(await field('fn_16', 'stage') === 'Deposit paid' && await rcCount('fn_16') === rc0 + 1 && await rowBtn('fn_16') === 'Contract signed', 'todo: Take deposit makes a receipt; the row waits for the contract');
await undoToast(p);
ok(await doc('fn_16') === d0 && await p.evaluate(() => __cs()) === cs0, 'todo: Undo deposit, close unchanged');
await clearToasts(p);
// Contract signed (fn_11) leaves To do
d0 = await doc('fn_11');
await step('fn_11');
ok(await field('fn_11', 'stage') === 'Confirmed' && /Contract signed for/.test(await toastText(p)) && await listOf('fn_11') === null, 'todo: Contract signed in one click, the row leaves To do');
await undoToast(p); ok(await doc('fn_11') === d0, 'todo: Undo contract signed'); await clearToasts(p);
// Final guest count (fn_5)
d0 = await doc('fn_5');
await step('fn_5');
if (!phone) ok(await p.evaluate(() => document.activeElement && document.activeElement.name) === 'guests', 'todo: Enter guest count puts the cursor in the count');
await p.locator('.modal [name=guests]').fill('95'); await modalBtn(p, 'Save guest count');
ok(await field('fn_5', 'guests') === 95 && /Collect the balance/.test(await text('.fw-list li[data-ev="fn_5"]')), 'todo: guest count saved, the row moves on to the balance');
await undoToast(p); ok(await doc('fn_5') === d0, 'todo: Undo guest count'); await clearToasts(p);
await human(p, '.fw-list li[data-ev="fn_15"] .fw-r-what');
ok(await p.evaluate(() => location.hash) === '#/functions/fn_15', 'todo: a row opens its event');

/* ================= Booked ================= */
await go(p, '#/functions'); await human(p, p.locator('.fw-tabs .tab', { hasText: 'Booked' }));
ok(/Paid \$[\d,]+ of \$[\d,]+/.test(await text('.fw-list li[data-ev="fn_5"]')) && await p.locator('.fw-list li[data-ev="fn_5"] .fw-bar').count() === 1, 'booked: Paid X of Y with a bar');
await shot('booked');
ok(await noHScroll(p), 'booked: no horizontal scroll');
await human(p, '.fw-closed-toggle');
ok(await p.locator('.fw-list li[data-ev="fn_13"] [data-step=reopen]').count() === 1, 'booked: completed and lost can still be found, with Reopen');
await human(p, '.fw-closed-toggle');

/* ================= Calendar ================= */
await human(p, p.locator('.fw-tabs .tab', { hasText: 'Calendar' }));
if (phone) ok(await p.locator('.fw-cal-agenda').isVisible() && /Irene Szymanski/.test(await text('.fw-cal-agenda')), 'calendar: phone shows the month list');
else {
  await human(p, '.fw-cday[data-date="' + await field('fn_5', 'date') + '"] .fw-dn');
  ok(/Irene Szymanski/.test(await text('.fw-dayp')) && await p.locator('.fw-dayp .fw-box.warn').count() === 1, 'calendar: day panel lists the event and says the hall is taken');
  const free = await p.evaluate(() => { const t = Club.date.today(); for (let i = 1; i < 25; i++) { const d = Club.date.addDays(t, i); if (d.slice(0, 7) !== t.slice(0, 7)) break; const busy = Club.store.all('functions').some(f => f.date === d && f.stage !== 'Lost') || Club.store.all('diningReservations').some(r => r.date === d && r.venue === 'Banquet Hall' && r.status !== 'cancelled'); if (!busy) return d; } return null; });
  if (free) {
    await human(p, '.fw-cday[data-date="' + free + '"] .fw-dn');
    await human(p, '.fw-dayp [data-action=cal-new]');
    ok(await p.locator('.modal h3', { hasText: 'New event' }).count() === 1 && await p.evaluate(() => document.querySelector('.modal [name=date]').value) === free, 'calendar: New event on that day opens the form on that date');
    await modalBtn(p, 'Cancel'); await p.waitForTimeout(300);
  }
}
await shot('calendar');
ok(await noHScroll(p), 'calendar: no horizontal scroll');
await go(p, '#/functions/packages');
ok(await p.locator('.fw-pkg').count() >= 6, 'packages: Packages and prices screen');
ok(await noHScroll(p), 'packages: no horizontal scroll');

/* ================= Event page ================= */
await go(p, '#/functions/fn_15');
ok(await p.locator('.fw-step').count() === 4 && /2\. Send the price/.test(await text('.fw-step.now')) && await p.locator('.fw-step.done').count() === 1, 'event: four plain steps, Tour done, Send the price current');
ok(/^Next: send them the price/.test(await text('.fw-now h2')) && await p.locator('.fw-now [data-action=next]').count() === 1, 'event: one Next panel with one button');
ok(await p.evaluate(() => /Nothing else is booked|This date is already in use/.test(document.querySelector('.fw-ev').innerText)), 'event: date check shown');
await shot('fn15');
ok(await noHScroll(p), 'event: no horizontal scroll');
// Quote builder: live totals, package, save, Undo
d0 = await doc('fn_15');
await human(p, '#fw-money [data-action=quote]');
const t0 = await text('.modal [data-t=total]');
await p.locator('.modal .fn-q-qty').first().fill('150');
const t1 = await text('.modal [data-t=total]');
ok(t0 !== t1 && /GST 5% \+ PST 7%/.test(await text('.modal .fn-q')), 'quote: total updates as you type, with GST and PST', [t0, t1]);
await modalBtn(p, 'Save quote');
ok((await field('fn_15', 'quote')).lines[0].qty === 150 && (await text('#fw-money')).includes(t1), 'quote: saved, Money follows');
await undoToast(p); ok(await doc('fn_15') === d0, 'quote: Undo'); await clearToasts(p);
// Send the price: preview, print, mark sent
await human(p, '[data-action=next]');
ok(/Dear Megan/.test(await text('.modal .fn-letter')), 'price: the letter shows');
await modalBtn(p, 'Print'); ok(/Dear Megan/.test(await printed()), 'price: prints the letter');
await modalBtn(p, 'Mark as sent');
ok(await field('fn_15', 'stage') === 'Proposal sent' && !!(await field('fn_15', 'quote')) && /take the deposit/.test(await text('.fw-now h2')), 'price: marked sent, Next is the deposit');
await undoToast(p); ok(await doc('fn_15') === d0, 'price: Undo'); await clearToasts(p);
// Card deposit (fn_14): last four only, receipt under Documents, Undo
await go(p, '#/functions/fn_14');
d0 = await doc('fn_14'); cs0 = await p.evaluate(() => __cs()); rc0 = await rcCount('fn_14');
await human(p, '[data-action=next]');
await p.locator('.modal [name=amount]').fill('500');
await p.locator('.modal [name=ccnumber]').fill('4242 4242 4242 4242');
await p.locator('.modal [name=ccname]').fill('Chloe Lavallee');
await p.locator('.modal [name=ccexp]').fill('12/29');
await p.locator('.modal [name=cccvc]').fill('123');
await modalBtn(p, 'Record deposit');
const dep = await p.evaluate(() => (Club.store.find('functions', 'fn_14').deposits || [])[0]);
ok(dep && dep.amount === 500 && dep.last4 === '4242' && !JSON.stringify(dep).includes('4242424242424242') && await field('fn_14', 'stage') === 'Deposit paid', 'deposit: card deposit recorded (last four only)');
await human(p, '[data-fold=docs]');
ok(await rcCount('fn_14') === rc0 + 1 && /Receipt, deposit of \$500\.00/.test(await text('#fw-docs')), 'deposit: receipt listed under Documents');
await human(p, p.locator('#fw-docs button[data-dep-rc]').first());
ok(await p.locator('.modal h3', { hasText: /^Receipt / }).count() === 1, 'deposit: receipt opens');
await p.keyboard.press('Escape'); await p.waitForTimeout(300);
await undoToast(p);
ok(await doc('fn_14') === d0 && await p.evaluate(() => __cs()) === cs0, 'deposit: Undo, close unchanged');
await clearToasts(p);
// Plan for the day (fn_11 after the contract): add timings, notes, print
await go(p, '#/functions/fn_11');
d0 = await doc('fn_11');
await human(p, '[data-action=next]');   // Contract signed
await clearToasts(p);
ok(/plan the day/.test(await text('.fw-now h2')), 'plan: Next is plan the day', await text('.fw-now h2'));
await human(p, '[data-action=next]');
await setVal('#fw-plan input[data-k=time]', '18:00');
await p.locator('#fw-plan input[data-k=item]').first().fill('Guests arrive');
await human(p, '[data-action=rs-add]');
await p.locator('#fw-plan input[data-k=item]').last().fill('Dinner service');
await setVal('#fw-plan li:last-child input[data-k=time]', '17:30');
await human(p, '[data-action=rs-save]');
const rs = await field('fn_11', 'runSheet');
ok(rs.length === 2 && rs[0].time === '17:30' && /5:30 PM/.test(await text('#fw-plan .fw-rs')), 'plan: timings saved in time order', rs);
await clearToasts(p);
await human(p, '#fw-notes .fw-notes-empty');
await p.locator('.fn-menu').fill('Two vegetarian meals');
await human(p, '[data-action=notes-save]');
ok(await field('fn_11', 'menuNotes') === 'Two vegetarian meals', 'notes: saved from the Notes card');
await undoToast(p); ok(!(await field('fn_11', 'menuNotes')), 'notes: Undo'); await clearToasts(p);
await human(p, '#fw-plan [data-action=print-rs]');
ok(/Plan for the day/.test(await printed()) && /Guests arrive/.test(await printed()), 'plan: prints for the team');
await p.waitForTimeout(1600);
ok(await p.locator('.fw-print-host').count() === 0, 'plan: print sheet removed afterwards');
// More menu
await human(p, '.fn-actions [data-action=more]');
const items = await p.evaluate(() => [...document.querySelectorAll('.fw-menu button')].map(x => x.textContent.trim()));
ok(JSON.stringify(items) === JSON.stringify(['Change date, time or guests', 'Move back a step: Deposit paid', 'Mark lost', 'Delete event']), 'event: "..." menu', items);
await p.keyboard.press('Escape');
await shot('fn11');
ok(await noHScroll(p), 'event: no horizontal scroll (fn_11)');
} catch (e) { ok(false, 'script stopped: ' + e.message.split('\n')[0]); await p.screenshot({ path: 'fwshots/xc-fw-err-' + W + '.png' }); }
ok(errs.length === 0, 'no console errors', errs);
console.log(T.res.join('\n')); console.log(T.fails ? 'FAILED ' + T.fails + ' of ' + T.res.length : 'ALL PASSED ' + T.res.length); await b.close();
