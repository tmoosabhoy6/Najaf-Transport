---
name: Najaf Transport
description: The Najaf transport desk's live board. A dark green masthead carries the day; under it, on white, a timetable.
colors:
  sky: "#0f3322"
  sky-2: "#164430"
  sky-day: "#1e5a3c"
  sky-glow: "#2c7350"
  sky-ink: "#f1f7f3"
  sky-ink-2: "#b5cdbf"
  gold: "#f2b632"
  gold-deep: "#1f1602"
  brand: "#1e5a3c"
  brand-deep: "#143f29"
  ink: "#16231c"
  ink-2: "#44554b"
  ink-3: "#5c6c63"
  ground: "#f6f8f7"
  surface: "#ffffff"
  surface-2: "#f3f8f5"
  line: "#dfe9e3"
  line-2: "#c9d9cf"
  field: "#849a8d"
  accent: "#1e5a3c"
  gold-ink: "#7a5500"
  gold-soft: "#fff4d6"
  money: "#7a5710"
  cell: "#fffcec"
  cell-line: "#b9a254"
  danger: "#b3261e"
  ok: "#1d6f47"
  wa: "#1a7f54"
  arrival: "#1b6b68"
  departure: "#2f5194"
  karbala: "#5a45c2"
  atraf: "#5f6f17"
typography:
  clock:
    fontFamily: "Readex Pro, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.005em"
  heading:
    fontFamily: "Readex Pro, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Readex Pro, system-ui, sans-serif"
    fontSize: "16.5px"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "Readex Pro, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
  small:
    fontFamily: "Readex Pro, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.35
rounded:
  sm: "6px"
  md: "9px"
  lg: "12px"
  xl: "16px"
  pill: "999px"
spacing:
  xs: "6px"
  sm: "10px"
  md: "16px"
  lg: "24px"
  xl: "30px"
components:
  button:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: "36px"
    padding: "0 13px"
  button-primary:
    backgroundColor: "{colors.brand}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
  chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.pill}"
    height: "34px"
  cell:
    backgroundColor: "{colors.cell}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: "32px"
  box:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: "32px"
  pill:
    backgroundColor: "{colors.arrival}"
    textColor: "#ffffff"
    rounded: "{rounded.sm}"
    height: "26px"
---

# Design System: Najaf Transport

## Overview

**Creative North Star: "The day is a sky" (in the desk's green)**

The Najaf transport desk of Faiz-e-Husaini (the incharge, a musaid and one team member, on laptops and on phones
outside, in the sun and at 3 am) dispatches buses, coasters and cars for zaereen arriving, leaving, moving to and
from Karbala, and going on Atraf. The page answers one question first: what moves today, in what, and when.

The top of the page is the selected Najaf day drawn as a 24-hour sky: night, a rose seam at the computed sunrise,
daylight, the same seam at sunset, night again. Every pick-up sits on it at its time, in a lane per movement, and a gold line marks now. Under the
sky is a timetable the desk is run from: one row per pick-up, read at a glance, opened to change vehicles, seats,
drivers and who travels. This is a working tool, so everything below the sky is quiet, aligned and familiar.

**Key Characteristics:**
- A full-bleed dark green masthead (the Faiz-e-Husaini desk colour, with the arabesque band under it) holds the navigation, the day strip and the ribbon; the page below is white.
- Gold means one of two things only: now, or an airline time that differs from NKERP.
- A timetable with a strong time column; rows are closed until someone needs to change them.
- Yellow cells are for typing, like the pale yellow input columns of the Sheet.
- Light only, always (phones in the sun, printed sheets). There is no dark mode.
- English and Arabic, the whole app; Arabic runs right to left, while times, IDs, flights and the ribbon stay left to right.

## Colors

### Primary
- **Desk green** (`sky` #0f3322, `sky-2` #164430, `sky-day` #1e5a3c, `sky-glow` #2c7350): the masthead, the ribbon, the login and the phone tab bar. `brand` #1e5a3c is also the accent on the page: primary buttons, focus rings, selected items, the accounts ledger header.
- **Dome gold** (`gold` #f2b632, text on it `gold-deep`; as text on the page `gold-ink` #7a5500 on `gold-soft`): the now-line, the "Now" rule in the timetable, drift badges (+35), changed-flight tags and marks, flight changes in the sync log, today's bar in Vajba. Nothing else.

### Secondary
The four movements, each a fill that carries white text (lighter tones of the same hues mark the lanes on the green ribbon):
- **Arrival** teal #1b6b68, **Departure** blue #2f5194, **Karbala transfers** violet #5a45c2, **Atraf** olive #5f6f17.
- **WhatsApp** #1a7f54: only on WhatsApp buttons and the send dialog. **Money** #7a5710: prices on vehicle cards.

### Neutral
- **Ink** #16231c, #44554b, #5c6c63 (all at least 4.5:1 on white and on the tint); **ground** #f6f8f7; **surface** #ffffff; tint #f3f8f5; hairlines #dfe9e3; control borders #849a8d (3:1).
- **Accent** (desk green) for focus rings, quiet text buttons, "New", a pressed "Private" and the highlight on a row you jumped to; **danger** #b3261e for sync failures, cancelled flights and stock to order; **ok** #1d6f47.
- **Cell** #fffbe8 with a #a88a2c border: anything typed straight into a row and saved as you leave it (drivers, steppers, stock counts).

### Named Rules
**The Gold Rule.** Gold is never decoration. If it is on screen, either it is now or an airline moved a flight.

**The Yellow Cell Rule.** A pale yellow field is saved the moment you leave it and travels to the Sheet. Anything that waits for a Save or Add button (the Cars form, Settings, a new stock item) is a white box.

**The Colour Is A Kind Rule.** Teal, blue, violet and olive only ever mean the movement kind, and always sit beside its icon and name.

## Typography

**Font:** Readex Pro (Latin and Arabic in one family, weights 300 to 700), with system-ui as fallback. One family for everything.

### Hierarchy
- **Clock** (700, 30px): the time column of the timetable; 22px for past rows, 15px in ribbon pills.
- **Heading** (700, 26 to 28px, -0.02em): the day ("Today, Saturday 28 Nov") and each section's title.
- **Title** (600, 16.5px): a pick-up's kind and place; panel titles are 700 at 16 to 17px.
- **Body** (400, 15px, 1.45): sentences, list rows; the day's summary sentence runs at 16px, max 64ch.
- **Small** (500 to 600, 12.5 to 13.5px): tags, table headers, captions under times.

### Named Rules
**The Tabular Rule.** Every numeral is tabular (`font-variant-numeric: tabular-nums` on the body), so times and counts line up down a column.

**The Sentence Case Rule.** Sentence case everywhere; no all-caps labels, no letter-spaced kickers above headings.

## Layout

One page, five sections (Board, Zaereen, Cars, Vajba, Settings), max width 1280px with 24px gutters (16px on phones).
The Board is two columns from 1100px: the timetable, and a 348px sticky "Needs you" panel. Below 1100px it is one
column in the order day heading, Needs you, timetable. Below 720px the navigation moves to a fixed tab bar at the
bottom, the ribbon runs edge to edge and scrolls sideways with lane names above each lane, and controls grow to 38 to
44px. Only lanes with movements show on a phone.

Spacing steps are 6, 10, 16, 24 and 30px; rows of the timetable have 15px vertical padding (10px once past).

## Elevation & Depth

Flat by default. Sheets sit on the ground with a hairline and `shadow-1` (0 1px 2px rgba(17,25,54,.05)); cards lift
to `shadow-2` on hover only where they are clickable (tour cards). The zaereen side sheet and the toast use
`shadow-3`. Ribbon pills carry a soft drop on the sky so they read as objects on it.

## Shapes

Radii: 6px badges and pills, 9px buttons and inputs, 12px inner cards, 16px sheets, full pills for filter chips.
Icons are one drawn set (20px grid, 1.6px round strokes, currentColor) in `src/icons.tsx`; never emoji or glyphs.

## Components

### Buttons
36px high, 9px radius, 600 weight. Default (white, hairline), `primary` (ink), `quiet` (accent-coloured text),
`sky` (outlined, on the masthead), `small` (30px). Hover darkens the border or fill; disabled is 50%.

### Chips
34px pills. Movement filters take their kind colour when pressed and always show icon, name and count.

### Cards / Containers
The timetable and each panel are single white sheets (16px radius). Rows are separated by hairlines, not boxed.
Inside an opened pick-up, vehicles are 12px-radius cards in a grid; never nest further.

### Inputs / Fields
Form fields: 40px, white, #8690ad border, focus is an accent border plus a 3px soft ring; selects use the drawn
chevron. Inline cells and steppers: 32px, pale yellow, saved on blur. Inline boxes: the same size in white.

### Navigation
Text tabs in the masthead with a 3px white underline for the current section; on phones a five-item bottom tab bar
with icon over label, the current one lit.

### The day ribbon (signature)
A 24-hour track that stretches to the page width (never under 1000px; it scrolls sideways when narrower), one lane
per movement kind. A pill at each pick-up's time shows time, pax and flight. When the airline time differs from
NKERP by 10 minutes or more the pill moves to the airline time with a gold ring and a drift badge; the NKERP time
stays behind as a dashed tick (and a struck time where there is room) joined by a dotted gold thread. A gap of six
hours or more is shown as "check" at the NKERP time instead. Past pills fade into the sky. The now-line runs behind
the pills with its label and dot on top. Sunrise and sunset are labelled along the bottom.

### The timetable row
Closed: time (struck NKERP time and drift badge under it when moved, then "Meet 13:15" or "Leave Najaf 12:35" in
semibold, because that is the time the desk acts on),
kind icon and name, flights and groups, one tag per vehicle with seats and driver, one tag per flight, pax. Open:
seats needed and vajba, the vehicle mix steppers, a named card per vehicle ("Bus 1") with a seat meter (hatched = kept
for luggage), Type and "Seats for zaereen", then the tours with Private, Not going, Zaereen and where each travels.
The open row's head stays stuck to the top while its contents scroll. Today's past rows fold under "Earlier
today" and a gold "Now" rule divides past from ahead.

### Lists
Zaereen is a list with aligned columns (tour, group and leader, zaereen, each movement with its day), one button per
row. On phones the Vajba and Settings tables reflow into labelled two-column blocks instead of scrolling sideways.

### The feedback form
The one page anyone can open without signing in (`/feedback`). It reuses the sign-in card: the green head with the
crest, then one bordered box per question with a round number, big outline stars (gold when chosen), a two-button
Yes / No segment, or a text box. It opens in Arabic on an Arabic phone, with the language switch above the card,
and ends on a tick and "Thank you". The printed poster is A4 portrait: title in both languages, a large QR, one line
in each language and the link under it.

### The departure barnamaj picture
A 1080px-wide PNG drawn on a canvas for WhatsApp, made to be read by zaereen on a phone: the green masthead with the
crest, "Transport Barnamaj", "Najaf al-Ashraf" and the day on a gold pill, the dark arabesque band, then one white card per
flight (flight number large on a `sky-2` head with the airport at the end; Transport; Time on a gold pill; a hairline; each
group with its pax in desk green), the notices as the same cards, and the light band with the desk's name at the foot.
In this picture gold marks the time to be ready, the one thing a zaereen must not miss (the picture's own rule, outside
the board). Arabic pictures run right to left; a line typed in English keeps its own order.

### Needs you
A list, not cards: each line is one button with a short mark on the left (drift, "Check", "New", a count) and one
sentence; pressing it opens the pick-up on the board. Flight changes whose time passed more than 90 minutes ago fold under "earlier today".

## Do's and Don'ts

### Do:
- Keep gold for now and for changed airline times.
- Put a number where it is used; tell the day as one sentence above the timetable.
- Give every state a word as well as a colour ("no driver", "check", "New").
- Keep every control at least 36px tall on a laptop and 38 to 44px on a phone.

### Don't:
- Don't open every row by default or stack fully expanded cards down the page.
- Don't add a row of KPI tiles, a side stripe on a rounded card, a kicker above a heading, or all-caps labels.
- Don't use a condensed display face for labels, buttons or table data; the condensed width is for clock times only.
- Don't colour anything turquoise, pomegranate, violet or olive unless it is that movement kind.
