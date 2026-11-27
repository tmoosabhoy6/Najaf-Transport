# Najaf Transport: design notes

**Subject.** The Najaf transport desk of Faiz-e-Husaini: the incharge, a musaid and one team member, on
laptops and phones, dispatching buses, coasters and cars for zaereen arriving, leaving, moving to and from
Karbala, and going on Atraf. The page answers one question first: what moves today, in what, and when.

**The one memorable thing: the day ribbon.** A 24-hour strip of the selected day with one lane per movement
type. Every pick-up is a pill at its time. When an airline has moved a flight, the NKERP time stays as a
faint ghost and a thin gold thread runs to the live time, labelled with the drift (+35). A gold now-line
moves across it. Everything else on the page is quiet and disciplined.

## Tokens

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| ink (lapis) | #10234A | #E6EAF3 | text, the ribbon band |
| ground (porcelain) | #F3F5F4 | #0A1328 | page |
| surface | #FFFFFF | #111D39 | cards |
| gold (dome) | #B8861E | #E2B24C | now-line, live drift, focus |
| arrival (kashi turquoise) | #0E7C7B | #3FC1BE | |
| departure (pomegranate) | #A23B56 | #E07895 | |
| Karbala transfers (indigo) | #4F4AA0 | #9C98EA | |
| Atraf (olive) | #687A22 | #B7CB5C | |
| alert | #B42318 | #FF8A7A | changed flights |

Type: **Big Shoulders Display** (born as Chicago transit signage) for times, counts and headings, always
tabular; **Atkinson Hyperlegible Next** (designed for low-vision legibility) for everything else, because
musaids read it on phones in the sun. Sentence case throughout, no all-caps labels.

Layout: left-aligned single column, max 1240px. Header, day strip, ribbon, a one-sentence summary of the
day, a short "needs you" list, then tabs (Board, Zaereen, Cars, Vajba, Settings).

## Rejected defaults

- Navy + cyan glass (what Barnamaj Transformer used) → lapis and gold from the Haram, light by default.
- A row of KPI tiles → the day is told as one sentence; numbers live where they are used.
- Split-flap departure board → the ribbon shows time as space, which is the actual planning problem.
