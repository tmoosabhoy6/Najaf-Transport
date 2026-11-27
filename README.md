# Najaf Transport

Live board for the Najaf transport desk: arrivals, departures, Najaf ↔ Karbala transfers and Atraf, with the
vehicles, seats and vajba packets each one needs.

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
| Daily totals, Sync log | none |

Nothing is ever written to NKERP or to MEMS - DB.

## Code

- `worker/`: Cloudflare Worker and its Durable Object (SQLite storage, the cron, the API), NKERP client,
  Flightradar24 lookup, Google Sheets client and the Sheet sync.
- `shared/`: types, the planner and the car message. Used by both the Worker and the web app.
- `src/`: the React web app, built into one HTML file that the Worker serves.

## Deploy

```bash
npm install
npm test
npm run deploy
```

**Every push to `main` deploys automatically** (Cloudflare Workers Builds, trigger "Deploy from main": `npm run build`,
then `npx wrangler deploy`). Build logs are in the Cloudflare dashboard under Workers → najaf-transport → Deployments.

`npm run deploy` deploys by hand from any checkout, through `scripts/deploy.mjs`, which also works in a Claude
Code cloud session. Keep `package-lock.json` in step with `package.json` (run `npm install` after changing
dependencies): the Cloudflare build uses `npm ci`.

Credentials are Worker secrets, never in this repository: `NKERP_LOGIN_ID`, `NKERP_PASSWORD` and
`GOOGLE_SERVICE_ACCOUNT_JSON` (the service account must be an editor of the Sheet). Set or change one with
`node scripts/deploy.mjs secret put NKERP_PASSWORD`.

## Phase 2 (planned)

Fleet records, maintenance, billing and alert messages.
