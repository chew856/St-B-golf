# Handoff: where the work stands (November 12, 2026)

Everything below is deployed at https://stboniface-golf.vercel.app (deployed Nov 12 at about 4:30 PM, checked live:
all three sites and all 32 pages load clean, search engines still blocked). Standing preferences for Claude are in
`CLAUDE.md`; feature history is in `FEATURES.md`.

## Moving to the new laptop
1. Copy this whole folder. You can leave out `node_modules/` and `dist/`; they are rebuilt.
2. Install Node.js (LTS) and the Vercel CLI (`npm i -g vercel`), then run `vercel login` and `vercel link` in this
   folder. Pick the existing project **stboniface-golf**, so deploys keep going to the same address.
3. `npm ci` installs the build tool (esbuild). `npm run build` checks that the production build works.
4. Run the site locally: `python3 serve.py`, then open http://localhost:8000. Demo data lives in each browser, so a new
   laptop starts with fresh demo data.
5. Claude's memory from the old laptop does not move across. `CLAUDE.md` holds the standing preferences and this file
   holds the open items, so a new Claude session starts informed.

## Running the tests (optional)
The Playwright WebKit suites are in `tests/webkit/` (about 45 suites and their helper files).
1. `cd tests/webkit && npm i && npx playwright install webkit`
2. Most tests expect the site at http://localhost:8001/site/. To set that up, make a folder containing a symbolic link
   named `site` that points to this project, then run `python3 -m http.server 8001` inside that folder.
3. Run one suite with `node xsmoke.mjs http://localhost:8001/site/`. To run them all, use `zsh runall.sh` (takes about
   an hour). Screenshots go to `tests/webkit/shots/` or the tests folder.

## Done this week (all deployed)
- Phones:
  - All three sites: 16px fields (iPhones no longer zoom in), no keyboard popping up when a dialog opens, sheets
    moving above the keyboard, the page staying still behind dialogs.
  - 44px buttons, smallest text 11px, hover effects only on mouse devices, `dvh` heights.
- Speed:
  - The portal and public site no longer load staff code (`js/shared/`).
  - Production build: one minified file per page.
  - Data saves per collection, about 15 times faster.
- Tee sheet:
  - The day scrolls inside its own box, and the parts of the day jump inside it.
  - Each of the six stat boxes opens a details drawer.
- Lessons:
  - Readable week grid and a thicker now-line.
  - Member or non-member bookings, with pay on account or at the golf shop.
- Events: equal stat boxes. Course & Grounds: only Course status, Work orders and Equipment tabs.
- Dining & Banquets: new Floor plan and Reservations (approved mock-ups).
- Weddings & Events: new page with To do, pipeline, calendar day panel and a one-page event view (approved mock-up).
- Reports:
  - "+3" style changes instead of trend lines, and written explanations under every chart.
  - Ideas to grow revenue in every section, plus Top opportunities on the Overview.
- Pro Shop:
  - The Sales tab no longer scrolls sideways.
  - Register payment buttons say what will happen ("Charge $54.20 by card").
  - Pay at pickup for online orders, with Take payment in Online orders.
- Gift cards: Sell gift card on the staff page. Post charge: Item list from the club's price lists.
- Long dropdowns have a search box.
- Members' portal: Group outings page with an enquiry form that lands in the staff Pipeline.

## Done Nov 15 (hand and recent rounds deployed; sign-in question deployed)
- Which hand a member plays (`members.hand`: 'right', 'left' or null; label via `Club.members.hand(m)`):
  - Required on the public membership application; carried onto the member record when staff approve it.
  - Staff member page shows "Plays"; staff can set or change it under Edit, Golf. Demo members were filled in once.
  - Always shown on a friend's profile in the portal (not tied to any privacy setting).
- Friend profile: "Recent rounds" from posted scores (last 3, Show all for the rest; tapping one opens the scorecard).
  Hidden when the friend keeps scores private. Dave's friends got demo rounds once (`demoBackfills` marker).
- Portal sign-in asks "Which hand do you play?" when it is not on record (`askHand` in js/portal/app.js). It cannot be
  skipped: `Portal.openSheet({ locked: true })` has no close button, Escape, tap outside or swipe. Members change it
  in Profile > Golf ("Plays", Change).
- Tested in Chromium only (no WebKit on the cloud machine): check in Safari before deploying.

## Friends leagues (built Nov 15, deployed Nov 17)
Members start a league with friends: individual or teams (2 to 4 a team, same size), creator picks start date, weeks,
games a week, 9 or 18 holes and one of four formats. Missed weeks are caught up (the next round fills the earliest open
week; no playing ahead); games never played take the worst score of that week when the league ends.
- Rules engine: `js/core/friendleagues.js` (`Club.friendLeagues`, collection `friendLeagues`; data model in its header).
- Portal: Leagues tab on Friends (`js/portal/fleagues.js`, `css/portal/fleagues.css`), invites under Requests.
- Booking: "Counts toward <league>" in the booking sheet, My tee times and when joining a friend's group
  (`js/portal/teetimes.js`). It sits on the player's entry as `friendLeagueId` and is copied to the score post.
  A league round booked but never scored frees its game after 14 days.
- Staff: read-only Friends leagues tab in Events & Tournaments (`js/modules/events.js`).
- French: `js/i18n/fr-fleagues.js`, `js/i18n/fr-fleagues-book.js`. Demo: two running leagues and one invite for Dave.
- Open: joining by request (friend approves) cannot carry a league choice yet; members cannot leave a league;
  teams rank on players' average per game mid-season while the table also shows totals.
- Tested in Chromium only: check in Safari before deploying.

## Client analytics (built and deployed Nov 15; tab renames deployed)
Staff Reports has a "Client spending" tab (the old Accounts tab is now "Unpaid accounts" and no longer has
"Top members by spend") (`js/modules/reports-clients.js`, `Club.clientStats`): every member and public golfer
ranked by spend, filters for Everyone / Members / Public golfers and Including / Excluding dues, spend by department
and by membership category, and a breakdown per client (department, by month, visits and habits, compared with
others). The same breakdown is the Spending tab on the staff member page.
- Spend = house-account charges plus card or cash purchases, less credits; account payments, balance brought forward,
  reversed charges and gift card amounts do not count. A visit = a day with a purchase, round, dining visit or lesson.
- Public golfers: receipts with a publicPlayerId plus paid `publicPayments`. Walk-ins with no account and wedding or
  outing deposits are left out.
- Demo data limits: client spend starts Sep 1, so longer periods have no previous period to compare with; public
  golfers only have green fees on record.
- Tested in Chromium only: check in Safari before deploying.

## Client ideas, Growth plan and demo history (built Nov 15, deployed Nov 17)
- Client spending has an "Ideas to grow revenue" list of 13 ideas (`js/modules/reports-clients.js`), each with the
  clients behind it. Short periods (under 28 days of records) show none.
- Reports has a Growth plan tab, second after Overview (`js/modules/reports-plan.js`): every section's ideas in one
  list ranked by yearly value, with Mark done / Dismiss / Move back to open and Undo. Marks live in the `growthPlan`
  collection under stable keys (`<section>:<idea id or title slug>`). Overview leaves out done and dismissed ideas.
- Demo history (`js/shared/clients-history-data.js`, runs once, marker `clientHistory1`, loaded by index.html only):
  about 2,220 made-up house charges from Dec 2025 to Aug 2026 with about 540 matching payments, 28 public green fee
  payments, four new demo members (Marcus Oyelaran, Colette Arsenault, Sophie Lachance, Henri Beaulieu) and two new
  demo public golfers (Isabelle Gauthier, Devon Sinclair), plus planted patterns so each idea has people behind it.
  What members owe today is unchanged; "Billed" and "Collected in period" on Unpaid accounts rose because they
  count period activity.
- Language is a setting now (deployed? no): out of the top bars; portal Profile, public My account, and a switch on
  signed-out pages.
- Tested in Chromium only: check in Safari before deploying.

## Leaderboard, month receipts, My account layout (built and deployed Nov 16)
- Reports has a staff-only Leaderboard tab after Golf (`js/modules/reports-leaderboard.js`): golfers with 10 or more
  rounds in the Reports period, ranked on lowest scores (gross and net, 18 holes; 9 holes separately), birdies, eagles
  or better, holes in one, most rounds, most improved, plus hole records and a "Not yet qualified" list. Rounds are
  every posted score (`scorePosts`) plus completed tournament cards, counted once when both exist for the same day.
  Net uses placeholder ratings that differ between posts and tournament cards until the club's official ratings are
  entered in one place.
- Demo rounds (`js/shared/leaderboard-data.js`, runs once, marker `leaderboard1`, loaded by all three pages): 234
  made-up posts for 21 demo members, Apr 18 to Nov 12, 2026, including one hole in one (Imogen Whitmore, hole 5,
  Aug 1) and 7 eagles. Handicaps, friends leagues and Dave's own scores are unchanged.
- Client breakdown: selecting a month lists its purchases, and each opens its receipt (made on demand for older
  charges and online green fees). Public My account: short panels moved to the right column.
- Tested in Chromium only.

## Lessons schedule redesign (built and deployed Nov 16)
The combined week grid on Lessons & Academy is replaced by two views with a Day | Week switch (approved mock-ups):
- Day (default): a strip of the seven days, then a time grid with one column per professional. Blocks show the time
  range, the client's full name and the lesson type; each column header shows lessons, hours and "h open" (the 7 AM
  to 7 PM span minus that pro's lessons and academy sessions; the data has no days off). Open space books with that
  pro, date and time. On phones one pro shows at a time.
- Week: a row per professional, each day listing lessons as time and last name, three shown and "N more".
- The pro filter, roster cards, dialogs and Undo are unchanged. Book lesson moved into the schedule toolbar.
- Tests: `tests/webkit/xls-grid.mjs` was rewritten for the new views; xb-lessons, xls-pay, xmob-touch and xb-lib were
  updated. xls-hover, xls-measure and xls-trunc probed the old grid and no longer apply. Item 2 below is obsolete.
- Member Spending tab (Nov 16): opens on Including dues; Period is a dropdown with Custom dates.
- Tested in Chromium only.

## Bug hunt and first fixes (Nov 16, deployed Nov 17)
A six-tester bug hunt found 9 high, 26 medium and about 40 low bugs (list kept outside the repo; ask Claude for it).
Fixed and tested in Chromium:
- Portal statements paid in parts are marked paid (`js/portal/account.js` paidToward, owedOn, postPayment).
- Client spending: an online green fee receipt opened twice is reused, not duplicated (`reports-clients.js` receiptFor,
  publicReceipt); Revenue counts every paid online green fee once, with or without a receipt (`reports.js` liveIndex);
  a charge reversed and charged again counts again (`reports-clients.js` buildLedger correction chains).
- Friends leagues: a one-game week can no longer take two games when the later day is booked first
  (`friendleagues.js` canCount loops over the round's week and later weeks).
- Wedding, event and outing card deposits keep only brand and last four (`functions.js`, `outings.js`); older deposits
  lose the extra fields the next time a deposit is recorded on that record.
Still open from the hunt: browser storage (two tabs saving at once, storage nearly full, Safari's smaller limit), staff
"Record payment" and "Mark paid" still ignore earlier part payments (`billing.js`), two same-amount payments seconds
apart give one receipt (`receipts.js` double-click guard), and the medium and low items. These were fixed in batch 2 (next section).

## Bug fix batch 2 and final pass (Nov 16 to 17, deployed Nov 17)
Fixed and tested in Chromium (the WebKit suites need a Mac run before deploying):
- **Browser storage** (`js/core/store.js`). Each collection is saved in a compact table form (key names and repeated
  strings once), about a third of plain JSON, so all three sites' demo data fits inside Safari's smaller storage.
  Older saves still read and are rewritten compactly on load. A save is all or none: if storage is full, nothing of
  that save is written, the warning shows, and everything is tried again on the next save. When two tabs change the
  same collection, the changes merge document by document and field by field. Read raw saved data with
  `Club.store.stored(name)`, never `JSON.parse(localStorage...)`. **After deploying, reload any open tabs** (staff
  tills, portal, public site): a tab still running the old code would save in the old format.
- **Stored text stays English**: notes, titles, receipts and histories are built with `Club.fmtEn` (in
  `js/i18n/fr-shared.js`; callers use `Club.fmtEn || Club.fmt`, since the staff page does not load it). French
  displays translate them. The seed builders in `js/shared/` now use it too.
- Staff "Record payment" and "Mark paid" count earlier part payments; two quick same-amount payments get two receipts;
  Reports (short periods average per day, members who joined later are left out of earlier periods, prorated months,
  the tab bar scrolls); tee sheet step back has its own Undo; Lessons (cancelled lessons, defaults, off-hours, Undo of
  a move, deep links, and `#/lessons/<date>/<lessonId>` from a member's Activity tab opens that lesson); portal and
  friends leagues (hand question, duplicate scores, ties, Undo); public site (label taps, header fit, My account).
- Final pass: the club phone shows as (204) 233-2497 everywhere, staff extensions as "(204) 233-2497 ext. 209"
  ("poste" in French), tel: links digits only. Dialogs keep keyboard focus inside them (Tab and Shift+Tab cycle,
  Escape closes, focus goes back to what opened them, also after a mouse click on a card). `--text-3` is a touch
  darker (#616C65) so small grey text passes 4.5:1 on the light sage fills. Raw colours in the stylesheets are now
  tokens defined once in `css/theme.css` and `css/staff-theme.css`. Phone tap targets 44px (40px compact) on the
  remaining staff links, tabs, pagers and table controls. Suspending or resigning a member through Edit asks first
  and the toast names the new status. The build no longer copies `js/`, `css/` or `shots/` into `dist/` (11 MB to
  5 MB) and checks that every file a built page refers to is there.
Waiting on the owner:
- Receipts backfill runs once, on whichever page opens first: a browser that opens the portal or public site first
  never gets receipts for the ~2,800 staff-seeded demo charges. Keep, or run it on every page?
- French tables show a tied place as "É1". Confirm the wording.
- Reports Leaderboard: the 18 hole buttons are 35 by 46px on phones (9 in a row). Needs a layout decision.
- Left as they are: card network brand colours (`css/cards.css`, `js/core/cards.js`) and mask colours.

## Tee Sheet redesign and Lessons features (Nov 17, deployed Nov 17)
- **Tee Sheet** (`js/modules/teesheet.js`, `css/modules/teesheet.css`): the owner's "Option C" list. Plain player
  names, faint "+ Add" spots, thin empty rows with "+ Book <time>", status word plus one action, "Next up" row,
  starter column (Today tiles, On course, Pace). The bar is one line from about 1440px wide: the two filters are
  dropdowns (All/Open/Booked times; All players/Members/Public golfers), Today also jumps to the current time when
  already on today, the date is short ("Tue, Nov 17"), and the search box shrinks first.
- **Lessons Day view** fits 7 AM to 7 PM on one screen (`--hour: 2.75rem` in `css/modules/lessons.css`).
- **Drag to move** a lesson in Day or Week view (staff), with Undo; refused onto a busy pro or off hours.
- **Repeat weekly** (staff only): 4, 6, 8 or 10 weeks, clashes shown as chips with a "pick another time" list, all
  lessons share a `seriesId`; cancelling one asks "Just this lesson" or "This and the rest of the series".
- **Lesson packages**: staff set them up in the rate card section (`lessonPackages`), sell them to a member (one
  Lessons charge and receipt), members buy them in the portal Lessons "Packages" tab. Bought packages are
  `memberPackages` (`Club.lessonPacks` in `js/shared/lessonpacks-data.js`). A lesson using a package has price 0 and
  `packageId`; cancelling gives the lesson back. Reports count the sale once, not the lessons.
- **Lesson notes** (`lessonNotes`, staff only): in the lesson dialog and the member's Golf tab. Never shown in the portal.
Waiting on the owner: season end (Oct 31) and the package prices ($475, $200, $320) are placeholders; the demo
seeds put $475 and $200 package sales on two members' accounts (keep or offset); long-press drag on Safari and iPad
needs a real-device check.

## Golf season setting (Nov 17, deployed Nov 17)
Staff Settings has a **Golf season** tab: opening and closing day, stored as `golfSeason` { open: 'MM-DD', close:
'MM-DD', confirmed } and read everywhere through `Club.season` (`js/core/ui.js`, after `Club.taxRate`). The same days
apply every year. Until the club saves its own, April 1 to October 31 stands in and the tab shows "Placeholder".
Read by: lesson packages ("End of season" expiry, at purchase; bought packages keep their date), all Reports files
(season against winter, season-to-date, season weeks and months in the estimates), the members' league setup (default
dates and the limits) and Group outings (date must fall in the season). Before this, the code disagreed with itself
(outings May to September, reports April to October). Demo seed files in `js/shared/` still use their own months.
Outings: a package whose availability text names no months now says "only available May to September" (from its
stored months) when the date is outside them.

## Tee time dialog redesign (Nov 18, deployed Nov 19)
The owner chose "Option A, compact form" for the Tee Sheet booking dialog (`openBooking` in `js/modules/teesheet.js`):
date, time, holes and a "Starts on" select on one line; one line per player (Find a member search, or Guest / Public
golfer links via `[data-kind-to]`); warnings wrap under their player; notes fold behind "+ Add a note". Form field
names are unchanged. `js/core/ui.js`: dialogs lock the page with `overflow: clip` on body (the sticky sidebar used
to slide up behind an open dialog) and focus without scrolling. `Portal.datePicker` has a `compact` option. Tested in
Chromium only; check in Safari.

## Play (live scorecard) and members' leaderboards (Nov 19, deployed)
- **Play**: the members' portal (Play tab) and the public site (signed-in public accounts, `#/play`, "My rounds" in My
  account) get a scorecard for a booked group, from 5 minutes before the tee time to the end of that day. Games: stroke,
  Stableford, par, skins with and without carry-over, best ball, each gross or net. Anyone in the group with an account
  can change any score; Finish posts at once with no confirming (members to Scores as hole-by-hole rounds, public
  golfers to My rounds; guests are not posted), with Undo and a 15-minute reopen. Engine and sync in
  `js/shared/play-data.js` (`Club.play`); screens in `js/portal/play.js`, public page in `js/public/play.js`; engine test
  `node tests/play-engine.test.js`. Handicap maths moved unchanged to `js/core/whs.js` (`Club.whs`).
  **Sync**: only `Club.play.sync` touches `liveRounds`/`liveScores` (one record per player per hole). Today it is
  Club.store, so it only syncs between tabs of one browser; when the club has a server, replace only that module and
  every phone in the group updates live. The staff tee sheet "On course" list shows "Hole N · scorecard" for live rounds.
  Demo: once a day the demo member's first tee time today is filled to four (a friend, public demo Alex Morgan, guest
  "Natalie Hollis").
- **Members' leaderboards**: portal page `js/portal/leaderboards.js` (This month / This season from `Club.season`), board
  maths shared in `js/shared/leaderboard-data.js` (`Club.leaderboard`, staff numbers unchanged). Staff control what
  members see in Reports > Leaderboard > Members' view (store obj `memberLeaderboard`, Undo on each change). Members can
  hide themselves in Profile (`members.leaderboardHidden`); staff still see everyone, marked "Hidden from members".
- Tested in Chromium only; needs a Safari check.

## Membership Handbook: page and rules (Nov 19 to 20, deployed Nov 20)
Source: the club's 2025 Membership Handbook PDF
(https://s3.amazonaws.com/data.gallusgolf.com/files/1790/0f5bafd83c104da8b23e005a6d8e8cee.pdf). The owner chose "C":
show it and make the system follow it. Tested in Chromium only; needs a Safari check.
- **Handbook page**: `js/shared/handbook-data.js` (`Club.handbook`, collection `handbook`, 34 sections, simple markup,
  `Club.handbook.hours`), portal `js/portal/handbook.js` (search, contents, PDF link, `#/handbook/<id>`), staff editor
  Settings > Handbook (`js/modules/settings-handbook.js`, Undo on every change, "Restore the 2025 handbook"). French in
  `fr-portal.js` (`Club.handbookFr`); an edited section shows English to French readers until translated. Portal Club
  page hours and the public site's dress code and hours come from it.
- **Golf season** April 1 to October 31 is now the confirmed default (handbook F&B season; storage and lockers by Oct 31).
- **Booking rules** (`js/core/teerules.js`, tiers in `js/core/store.js`, one-time backfill `tiersHandbook1`): 9
  categories (Eagle, Eagle 60+, Eagle INT, Birdie, Birdie INT, Young Adult, Junior, Social, Club House; new ones have
  no price: "Not set"); Young Adult weekends from 10:30; Fridays members only all day (public and outside events);
  `guestLimit(date, time)`: 1 guest per member on Fridays and weekend/holiday mornings 6 to 11, else 3; fivesomes
  staff-only, max 2 per clock hour, never 6 (tee sheet rows show 5 places); pace target 13 min a hole (3h 54m, `PACE`);
  tournaments (shotgun or 6+ tee times) max 3 a week in May, June, Sept, Oct and 2 in July, Aug, override with reason;
  Social: 5 golf vouchers a calendar year (`voucher: true` on the player), 10% discount stored only (`discountPct`).
- **Weekend ballot** (`js/shared/ballot-data.js` `Club.ballot`, staff `js/modules/ballot.js`, portal in
  `js/portal/teetimes.js`): Sat, Sun, holidays; entries open 12:00 AM 15 days before, close at the draw, 12:00 PM 13
  days before; seeded fair draw (seed saved), runs on the first page load after the draw time; then normal booking.
- **Billing policies** (`js/shared/billing-data.js`, `js/modules/billing.js`, `chargeMember` in `js/core/ui.js`):
  $375 F&B assessment each season as a declining credit for Dining charges (gratuity excluded, not revenue; food counts
  when bought), per-tier `fnbAssessment` (Settings tier form; Junior off); `Club.billing.standing(memberId)` 60/90/120
  days from statement date (charging, golf, everything) with staff override at the tills and portal refusals; time
  payment plan: $50 fee, 15th of each month to Aug 15, 1.5% card fee line, card on file is a staff checkbox only (no
  card stored), 30 days late suspends golf; Refund dues: $50 fee, written request before May 31, else Board approval.
- **Friends** (owner, Nov 19): any friend can join without asking, and friends always see tee times (no hiding).
Owner answers (Nov 20): meeting room charges are separate from the F&B credit; the monthly "Dues run" tab is removed;
the staff account shows "Duane" (`Club.user` in `js/core/club.js`) until real names are added. Everything still open
is listed in `QUESTIONS.md`.

## Members' portal redesign (Nov 21, deployed Nov 22)
Plan: `REDESIGN-PLAN.md`; approved concept: `shots/redesign-concept-mix.png`. Inter for all text, Bodoni Moda
(`--font-sig`, `.sig`) only for big times, date numbers, the greeting name, figures and restaurant names; palette tokens
`--c-ink`, `--c-fairway`, `--c-mist`, `--c-paper`, `--c-rule`, `--c-oak-ink` (`--label`), `--c-brass` (`--accent`) in
`css/portal-theme.css`; hairlines instead of shadows. Rebuilt so far: navigation (light header; phone tab bar is words:
Home, Tee times, Dining, Card, More; `#/more` page; top bar from 768px), Home (next-round panel, "This week" list),
Tee times (starter's-sheet list, pinned Continue bar, text tabs Book / My tee times / Weekend ballot), Membership card
(dark page, engraved card), Dining (printed menu, hairline lists). Tested in Chromium only; needs Safari.

## Redesign, the rest of the site (built Nov 22, deployed Nov 23)
Step 7 of `REDESIGN-PLAN.md`, same language as above. Built by four agents, each owning its files:
- Golf pages: Play (shared with the public site; big serif hole number, hairline player rows with 48px minus/plus),
  Scores (handicap as the one big figure), Leaderboards (words for period/board, brass line for "You"), Lessons
  (word tabs, times as a list), Group outings (rate card).
- Club pages: Events (dark "next event" panel, date-block rows, pinned Register bar), Friends and friends leagues
  (hairline rows, serif handicap, "Your place" panel; league classes renamed `plg-`), The club (course panel, news as
  a reading list), Handbook (details only), Rate your visits.
- Account and shopping: My account (balance on the dark panel, word tabs, document-style statements and receipts),
  Profile (grouped rows; no card picture, links to the card page), Gift cards, Shop (new `css/portal/shop.css`),
  Takeout, Order to the course. `Portal.inkBar` (in `js/portal/account.js`) is the shared pinned dark bar.
- Public site: `css/public-theme.css` rewritten with the portal's token names on `body.public`; light header; the
  drawer as a hairline list; Book a tee time as a starter's-sheet list with steps as words; the hold timer is a
  line in the page (no floating card); Lora dropped, Bodoni Moda added in `public.html`.
- Order to the course uses one style block for both sites (`body:is(.portal, .public)` in `css/portal/cart.css`).
- A member's own chat messages are marked `data-i18n-skip` so French does not rewrite typed text.
- French blocks "Redesign: ... (Nov 22)" at the end of `fr-portal.js` and `fr-public.js`.
- Suites updated for the new markup: `tests/webkit/xphone.mjs`, `xe-checkout.mjs`, `xpo-test.mjs`.
- Known, not from this work: `xrg-public` join checks fail because the suite never picks the required "Which hand do
  you play?" field; console-error checks fail in the cloud sandbox on a blocked outside request.
- Tested in Chromium only (390, 820, 1440; English and French). Needs Safari. The staff site keeps its current look
  (owner decided Nov 23 after seeing mockups: do not redesign it).

## Profit report and monthly costs (built and deployed Nov 23)
- Accounting > Monthly costs (`js/modules/accounting-costs.js`, deep link `#/accounting/costs/YYYY-MM`): the bookkeeper
  types each month's costs by department (default lines from `Club.costs.DEPTS`, extra lines allowed), Copy last month,
  Undo on save and clear. Pro shop "Stock sold" comes from the till at product cost when the till covers the month.
- Data: `js/shared/costs-data.js` (`Club.costs`, collection `monthlyCosts`, one doc per month). Nothing is seeded: the
  club's real costs are unknown. A demo box fills clearly marked example costs (`example: true`); example months stay
  flagged unless someone ticks "These are the club's real costs".
- Reports > Profit (`js/modules/reports-profit.js`, order 25): Money in, Costs, Profit, Missed money; profit by
  department and by month (only months with costs count; part months prorated by day); "Money left on the table"
  (empty tee times on quiet weekdays, members who spend nothing beyond dues, open event and clinic places, balances
  over 60 days, promo discounts, unpaid no-shows, golfers turned away); costs still to enter; ideas to improve profit.
- Tested in Chromium only. The cost headings are a guess: the club's bookkeeper may want them to match the books.

## Dec 2 changes (deployed Dec 2)
- Members' Tee times: full page width on computers; the 18 or 9 holes switch is a pill beside the players.
- Staff Beverage cart, Clubhouse tab: the course drawn from the OpenStreetMap boundary (`Club.premises.OUTER`) and hole
  lines (`Club.holes.LINES`), waiting golfers named at their tee, the cart on its hole; front 9 / back 9 rows below.
- Accounting is out of the staff menu and search (`nav: false`; the code stays because tills, deposits and Undo use
  `Club.accounting`). Monthly costs has its own page `#/costs`, linked from Reports > Profit.
- Weddings & Events rebuilt simpler (owner-approved mockups): To do (Your turn / Waiting on them), Booked, Calendar;
  one plain sentence and one button per row; event page with four steps (Tour, Send the price, Deposit and contract,
  Plan the day), one "Next" panel, Money / Contact / Notes cards. Packages at `#/functions/packages`. Stored stage
  names unchanged; new field `finalGuestsAt` when the final guest count is entered.
- `app.js`: a module with `nav: false` is left out of the sidebar.

## Dec 7 changes (deployed Dec 7, together with Notifications)
- Order status (takeout and beverage cart): takeout step 'preparing' ("Being made") between new and ready; staff notes
  `staffNotes: [{ at, by, text }]` (takeout `notes` stays the customer's own request). Kitchen screen `#/kitchen`
  (`js/modules/kitchen.js`): New / Being made / Ready, chime after the first tap, cart food flagged "Made in the kitchen"
  on the cart menu. Member order page `#/takeout/order/<id>`; Notifications show the steps and notes. Dining-room
  orders show no status to members (owner).
- Pro shop scanning: `Club.barcode` (`js/core/barcode.js`; hand scanners as keyboard wedge, camera via BarcodeDetector
  or the vendored ZXing build `js/vendor/barcode-reader.js`, @zxing/library 0.21.3, Apache-2.0), product `barcodes` and
  `variants` (sizes with their own stock; the demo sizes and UPCs are stand-ins), labels (62 mm roll or letter sheet),
  scan-to-receive, stock count `#/proshop/count`, product page `#/proshop/product/<id>`, order codes scannable at
  pickup, membership card camera scan now works in Safari.
- Staff roles: `Club.roles` (`js/core/roles.js`), demo people Duane GM, Sam Pro shop, Priya Dining room, Amara Beverage
  cart, Craig Grounds (demo names), "Switch user (demo)" from the user chip, rules in `$staffRoles` (Settings > Staff
  roles), Activity log, view-only pages, member page fields per role, GM PIN (demo PIN 1234) for letting a late
  account charge today. `Club.user` now holds the signed-in demo person.
- Credit policy check (`Club.billing.staffChargeGuard`) added where staff charge a late account: completing a lesson,
  academy program enrolment, event registration, tee sheet check-in fees (dining and pro shop already had it).

## Future: live location on the course
The owner plans live location for golfers. The tee sheet's "On pace", hole and finish estimate are computed from the
4h 15m target today (js/modules/teesheet.js starter column); switch them to real positions when live location exists.

## Releasing as an app: remind the owner about a widget
When the talk turns to releasing the site as a real app (App Store / Google Play), remind the owner to add a Home Screen
widget (owner asked Dec 16). A widget needs the real app (a web page or installed web app cannot have one) and the
server, so it can show live data. Ideas to offer then, not decided: the member's next tee time, unread notifications,
account balance, course open or closed with today's weather.

## Still to do or decide
1. **Resolved Nov 13**: run alone, `xpo-test.mjs` (Group outings) passes all 192 checks and `xe-checkout.mjs`
   passes 418. The one failure is the outside weather service answering 503, not the site.
   The earlier failures came from running many suites at once.
2. **Resolved Nov 16**: the Lessons grid test (`xls-grid.mjs`) was rewritten with the new Day and Week views; the
   old "at least 10 lessons with a whole day column" check is gone (every lesson now has its pro's whole column).
3. **Dining undo bug: fixed Nov 13, deployed.** Adding more of an item to an existing line on a dining
   check, then pressing Undo, used to keep the higher quantity. `js/modules/dining.js` now updates a copy of the line.
   The test is `tests/webkit/xdn-addundo.mjs` (7 of 7 pass); xa-hosp, xdn-dining and xd-undo still pass.
   Deploy it with the next change.
4. **Gift card sale discount**: the counter till allows a discount on a gift card sale. The receipt shows it and the
   card keeps its full value. Decide whether discounts on gift card sales should be allowed.
5. **Demo data**: the demo puts a Banquet Hall dining booking (Holiday party, 6 PM) on Nov 20, the day of a confirmed
   celebration of life. The event page correctly warns "This date is already in use". Decide whether the demo seed
   should avoid confirmed event dates.
6. **Dining revenue basis in Reports** (`js/modules/reports.js`, `dayVals`): closed Gallery checks count before
   service and tax, but dining account charges include them. Pick one basis.
7. **Unused files**: `js/modules/staff.js` and `css/modules/staff.css` (staff shifts and time off) are loaded by no
   page. Delete them or switch the Staff page on.
8. **Accounting software**: the live QuickBooks or Sage connection waits until the club owner says which software they
   use. File exports already work. With QuickBooks Online, build against Intuit's sandbox first.
9. **Placeholders to confirm with the club** (invented or estimated until the club provides them):
   - **Money:**
     - membership dues amounts
     - cart fee, twilight rate, lesson rates and event prices
     - the 18% dining service charge
     - booking add-on prices (rental clubs, pull cart, sleeve of balls)
     - gift card preset amounts and custom range
     - cash drawer floats ($200 golf shop, $300 Gallery, $150 cart)
     - the GST/PST registration number for receipts
   - **Dining and food:**
     - whether the Taphouse Bar and Patio exist, with their names and hours
     - the 6 tap beers, the Friday pizza menu and its $18 price
     - breakfast reservation hours
     - the beverage cart menu and prices
     - the online dining party limit (10) and the added 10-seat tables T9 and G12
     - takeout hours, lead time and cancellation window
   - **Course:**
     - real cart-path distances for cart dispatch
     - the official course rating and slope per tee
   - **Accounting and promotions:** the default chart of accounts for the accounting export (ask the accountant), and the demo promo codes.
10. **Deliberately not done**:
    - The staff page doesn't use `viewport-fit=cover`, to avoid content under the notch in landscape.
    - Small progress bars still animate their width.
    - The staff page bundle is 1.6 MB. Loading each staff module only when its page opens would be a separate job.
    - Some dense tee-sheet cells stay at 36 to 40px.
11. **Cheaper agents**: big jobs have used Opus agents. Options: run them on Sonnet (a `.claude/agents/` file with
    `model: sonnet`, or `model: "sonnet"` per agent).
10. **Automatic monthly payment (owner decided Nov 15, waiting on the club's payment processor)**: every member must
   connect a payment method when they sign in (mandatory), choosing a card or pre-authorized debit from a bank
   account, and the monthly statement is charged to it automatically. Do not build until the club chooses a
   processor. This replaces the "no saved cards" rule for this one purpose: the processor holds the card or bank
   details, the site keeps only a reference. Needs a server and real database (charges must run with no browser
   open), signed consent for recurring charges, and handling for declined or expired payments.
11. **Apple Pay and Google Pay (owner decided Nov 15, waiting on the club's payment processor)**: wherever someone
   pays right away (beverage cart orders, golf shop, lessons, takeout and the other checkouts), show Apple Pay on
   Apple devices and Google Pay on Android or Chrome, with the card form as the fallback. For both public golfers
   and members (members can pay right away instead of charging their account). Do not build until the club
   chooses a processor. The card stays in the phone wallet, so the "no saved cards" rule still holds. First step
   when building: list how each checkout takes payment today.


## Test on a real iPhone and Android phone
1. Tap the staff search bar and dialog fields: the page should not zoom in.
2. Open Book lesson or Book tee time: the keyboard stays down until you tap a field.
3. Tap a field near the bottom of a sheet: the sheet moves above the keyboard, and Save stays visible.
4. Scroll inside a dialog past its end: the page behind does not move.
5. Tap a card or button: a brief press effect, no highlight that stays.
6. Scroll so Safari's toolbar hides and shows: nothing jumps.
7. Rotate on the tee sheet and in a dialog: the layout recovers, with no sideways scroll.
8. First load on mobile data (public site and portal) should feel quicker.
9. Book on the public site with the staff tee sheet open in another tab: it appears without a reload.
10. Open the site in a browser that used it before: the earlier data is still there.
