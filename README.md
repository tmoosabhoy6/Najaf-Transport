# Najaf Transport

Live board for the Najaf transport desk: arrivals, departures, Najaf ↔ Karbala transfers and Atraf, with the
vehicles, seats and vajba packets each one needs. In English and Arabic, behind a sign-in.

- **Board**: the day strip, the ribbon and the timetable. Each pick-up can be given more vehicles of any kind,
  a hotel per tour (or one for all), vajba on or off and its own vajba count, and per vehicle a driver (from the
  drivers list), price, voucher, route and NIDA. "WhatsApp" sends one pick-up or the whole day, or copies it.
- **Past days**: every day before yesterday is kept (the desk app's history was brought over on the first run);
  pick one from the clock button at the start of the day strip.
- **Search**: a tour ID, NKERP reference, group, leader, zair name or ITS, flight, date ("6/12", "6 dec"), hotel,
  driver or voucher. Each tour comes back with its whole stay, past and ahead. "ITS 2034…", "#3556", the first digits
  of an ITS and several tours split by commas all work; a close spelling (Hussain, Husain) is tried when nothing matches exactly.
- **Cars, Vajba, Zaereen**: private car bookings, vajba stock, and who travels on each movement.
- **Accounts**: every vehicle and priced car for a date range in the accounts sheet format, with prices from
  Settings → Routes and prices; type vouchers and prices in place, print (A4 landscape) or download for Excel.
- **Settings**: WhatsApp message language, the fleet (seats, cost, NIDA), routes and prices, hotels,
  drivers, contacts, planner timing, users who can sign in (admins only) and the sync log.
- **Najaf ↔ Karbala transfers** leave at fixed times (Settings → Planner): to Najaf 08:30, to Karbala 10:30.
  The board shows NKERP's own time beside each tour. When the times change, drivers, vouchers and vehicles
  already set move to the pick-up at the new time.
- **Who travels**: a tour's Zaereen button opens a grid of its zaereen by movement. Click a box to cross out a
  zair who will not travel (Atraf or any movement); they lose their seat and vajba packet.
- **Dukhuliya** (airport entry fee): rates per airport and vehicle kind in Settings → Routes and prices. It is
  added on departures only, per vehicle (a tick on each vehicle switches it off), and has its own accounts column.
- **Zaereen list**: WhatsApp → Message for "Zaereen" → pick a tour. It sends the tour its pick-up time, flight,
  vehicles and names (and who is not travelling) to the tour's WhatsApp number, the leader, or a group chosen in WhatsApp.
- **Departure barnamaj** (Barnamaj page): one picture for every zaereen leaving on a day, built from the board: a card per
  flight with its airport, transport, the time the vehicles leave Najaf ("10:00 PM tonight") and the groups with their pax,
  then the desk's notices (bag tags and the like, with a time). Reword the transport or time of a flight, leave one out, add up
  to six notices; it is kept for the day and shared by the desk. English or Arabic. "Send on WhatsApp" (phones) opens WhatsApp
  with the picture to choose the zaereen groups or a broadcast list; on a laptop copy or download it. "Copy as text" gives the same as a message.
- **Columns** (Settings → Columns): show or hide the accounts sheet's columns, and add your own, typed per line.
  The vehicle kinds (price columns) are added or removed in Settings → Vehicles.
- **Access** (Settings → Users): Admin, Desk, or Vajba only. A Vajba-only login sees just the Vajba page (stock,
  and packets on each pick-up); the Worker refuses anything else from it.
- **Vajba packet kinds** (Vajba → Packet kinds): "All four" (every item), "3 items" and "Water only" to start;
  tick which items each kind holds, rename, add or remove kinds, and choose the usual kind per movement. Each
  pick-up can then be given another kind. The day total, the stock still needed and the WhatsApp messages count
  each item by the kind given. Vajba → Excel downloads the pick-ups with a column per item.
- **Files** (Vajba and Accounts pages): link a file kept online (OneDrive, Google Drive) or upload one, up to
  15 MB, such as the vajba register, maintenance and Arabaana rounds. A Vajba-only login sees and adds vajba files only.
- **Feedback** from zaereen: four questions (stars 1 to 5, yes or no, or a few words), each in English and Arabic,
  set on the Feedback page. Zaereen scan the QR code (print the poster, download the QR or send the link; a QR
  for one tour marks its answers with the tour) and answer on `/feedback` without signing in. Answers are summed
  up on the page, go to the Sheet's Feedback tab and download for Excel.

**App:** https://najaf-transport.tmoosabhoy6.workers.dev
**Sheet:** [Najaf Transport Board](https://docs.google.com/spreadsheets/d/1dVBDs-xS2lF0UOH1OBYjckPN-CvMYtRKi7J_3Bbjeb4/edit)

## What runs every minute

1. **NKERP** (read only, same login as the Najaf accommodation app): Transport → Arrivals, Departures and
   Sub-venue transfers for Najaf, today and tomorrow every minute and the next 10 days in rotation, and each
   moving tour's zaereen list. A tour entered in NKERP shows up within a minute and is flagged as new.
2. **Atraf from NJF - 26** (MEMS - DB workbook, read only, whole tab every minute): Atraf 1 (Hannanah, Kumail,
   Kufa, columns L:O) and Atraf 2 (Moulana Rushaid, Q:T) with each date's clock and the pax as written there.
   NKERP's saved Atraf routes are used only for dates NJF - 26 has no block for. Changes the ziyarat team makes
   for today and tomorrow are listed in the sync log.
3. **Flights**: every arrival and departure flight is looked up on Flightradar24 (more often as it gets close).
   When the airline time differs from NKERP, the board shows both and the "needs you" list flags it.
4. **Planner** (`shared/plan.ts`): movements of the same kind, place and flight (or within 45 minutes) share
   vehicles. It picks the cheapest mix of buses, coasters and cars that seats everyone, keeping each group
   together where it can. Luggage trips seat fewer zaereen (bus 40 of 49, coaster 10 of 20); Atraf uses every
   seat. Private and not-going zaereen get no seat. Vajba = zaereen seated (+ staff, if set).
5. **Sheet**: the tabs are rewritten from the plan. The pale yellow columns are inputs: what the team types
   there comes back into the app on the next sync, and edits in the app go to the Sheet.

| Tab | Inputs (yellow) |
| --- | --- |
| Board: one row per tour movement | Private, Not going, Notes |
| Vehicles: one row per vehicle | Type, Seats for zaereen, Driver, Driver phone, Notes |
| Zaereen: one row per zair | General / Private / Not going for each movement |
| Car bookings | every column; a new row typed here becomes a booking |
| Vajba stock | item, per packet, counted stock and date, received, days to keep; new rows become items |
| Feedback: one row per answer, Daily totals, Sync log | none |

Nothing is ever written to NKERP or to MEMS - DB.

## Code

- `worker/`: Cloudflare Worker and its Durable Object (SQLite storage, the cron, the API), NKERP client,
  Flightradar24 lookup, Google Sheets client and the Sheet sync.
- `shared/`: types, the planner, WhatsApp messages, search and accounts. Used by both the Worker and the web app.
- `worker/desk.ts`: the one-time import from the desk app (najaf-desk, through the `DESK` Durable Object binding):
  its lists, users, logins, past days and bookings.
- `src/`: the React web app, built into one HTML file that the Worker serves.

## Deploy

```bash
npm install
npm test
npm run deploy
```

**Every push to `main` deploys automatically** (Cloudflare Workers Builds, trigger "Deploy main": `npm test && npm run build`,
then `npx wrangler deploy`; a failing test stops the deploy; changes to `*.md` alone do not build). Build logs are in
the Cloudflare dashboard under Workers → najaf-transport → Deployments.

**Testing the live app:** a request can also sign in with the header `X-Login-Token: user:password`, for any
login the sign-in form takes (Settings → Users, `APP_LOGINS`, or an NKERP ITS number and password), with the same
access; wrong tries count as at the sign-in form. A Claude Code
session keeps the test login as a network secret for this host, so the value never appears in the session.

**Test key** (no one's password): a Claude session makes a long random key, sets the Worker secret `TEST_KEY` to
`<sha256 of the key>.<expiry in ms>` (at most 30 days ahead) through the Cloudflare API, and sends the key as
`X-Test-Key`. It signs in as the admin "Claude (testing)", and its first use is noted in the sync log. Each new key
replaces the last; deleting the secret turns the test key off.

`npm run deploy` deploys by hand from any checkout, through `scripts/deploy.mjs`, which also works in a Claude
Code cloud session. Keep `package-lock.json` in step with `package.json` (run `npm install` after changing
dependencies): the Cloudflare build uses `npm ci`.

Credentials are Worker secrets, never in this repository: `APP_SECRET` (encrypts kept NKERP logins; changing it
means each NKERP login has to be typed once more) and, optionally, `APP_LOGINS` (`id:password:Name`, comma
separated) and `GOOGLE_SERVICE_ACCOUNT_JSON` (for the Sheet; the service account must be an editor of it). Set or
change one with `node scripts/deploy.mjs secret put APP_SECRET`, then run `npm run deploy`: the Durable Object only
picks up a changed secret when the code is deployed again.

Sign-in: users added in Settings → Users, then `APP_LOGINS`, then any NKERP user name and password (checked
against NKERP, and kept encrypted for the once-a-minute sync). NJF - 26 is read through its share link.

## Phase 2 (planned)

Fleet records, maintenance, billing and alert messages.
