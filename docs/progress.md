# Estimate improvement plan: progress

Work on the branch `estimate-improvements`, pushed to GitHub (no pull request). Nothing is deployed, and no migration
is run on the live database. Each step ends with the full test suite and one local commit. Items waiting for the owner are marked [DECIDE].

## Before step 4 (commits be4f927 and 5dfbd0e)

- **Site:** dashboard banner, full-screen login video with a glass form, page tweaks (commit be4f927).
- **Step 1, pile capacity:** one safety factor. The database no longer halves the report's value. A passed load test
  brings the factor down to 2.0. The safety factor for values from SPT readings is a setting (`pileSafetyFactor`, 3).
  A contingency on the piles is its own cost line (`foundationContingencyPct`, 10%).
- **Step 2, floors:** "floors built now" and `foundationFloors`. A signed pile design is used only for the floors it
  was signed for; the design form records its floors.
- **Step 3, foundation choice:** `chooseFoundation()` picks footings, then a raft, then piles, like an engineer. A raft
  is used when the building's load over its area is within the bearing capacity. The clay bearing factor (6 × N) is an
  engineer's field.
- **Section 16, cost questions:** the foundation has a source (design, report, footing, raft, assumed piles or none).
  - Assumed piles need no tick box.
  - "None" only when even the assumed piles do not fit; the total is then marked incomplete.
  - The cost picker asks four plain questions:
    - only 1 floor now;
    - one flat, in three parts;
    - one floor, as a share and on its own;
    - adding floors, with the new roof and the tank moved, and an engineer's check.
- **Assumed soil:** piles without a report use the two sample reports' SPT readings and the report's own method (side
  friction and tip). The lower of the two reports is used. `pileFriction` (6 kPa) is only a floor for soft layers.
  Every estimate on assumed piles says "approximate, soil report needed".
- **Benchmark:**
  - The slim tower (15 floors of one 1200 sq ft flat) has no foundation and is marked incomplete.
  - The 10-floor working-day limit is now 330 instead of 350: fewer piles (84 instead of 116, one rig).
  - [DECIDE] Finishing after the structure is only 41 days, and 10 floors take 341 working days. Check both against
    real projects later.
- **New migrations:**
  - `20260101004700_pile_one_safety_factor.sql`
  - `20260101004800_foundation_floors.sql`
  - `20260101004900_foundation_choice.sql`
  - `20260101005000_clay_bearing_factor.sql`
  - `20260101005100_pile_friction_six.sql`
- **Tests:** 542 passed, 3 skipped. `npm run build` passed.

## Step 4: scope switches, stairs, structure only by default

- **What changed:**
  - A missing switch is now off (`isOn` needs an explicit true). Saved estimates got their switches written in by the
    migration, so their totals stay the same.
  - Stairs: a new choice "stairs between floors" (auto from 2 floors, yes, no) and a new tick "stair to the roof" (off).
    A 1-floor building has no stair unless asked. 2 floors or more: one flight between each two floors.
  - Sand filling under the ground floor has its own tick (off). Excavation keeps its tick (on).
  - Structure only by default: substation, fire system and lift are "no" unless chosen; roof waterproofing is off.
    The warnings from 6 floors stay, and these items are listed as not included.
  - The total box on screen and the PDF show "Scope: structure only" when no extra work is on.
  - Brick walls and plaster stay always in (plan 8.4).
- **Files:** `works.ts` (isOn, hasStair, stairFlights, not-included list), `calc.ts` (stair concrete and formwork),
  `boq.ts` (stair text), `fields.ts` (withStair, withRoofStair, withFilling, defaults), `tables.ts` (scopeText),
  `Results.tsx`, `EstimateReport.tsx`.
- **Tests:**
  - New file `tests/scope-switches.test.ts`, including a database run of the migration.
  - The checks written for "everything ticked" now also tick the new switches (`OLD_SCOPE` in `tests/helpers.ts`).
    These are the same values the migration writes into saved estimates.
  - The separate maths in `estimate-random.test.ts` follows the new stair and filling rules.
  - Tests that checked the old rule ("a missing switch is on", roof on by default) now check the new rule.
  - One part check now gives the added floors their real first floor.
- **New migration:** `20260101005200_scope_switches.sql`.
- **Test result:** 553 passed, 3 skipped.
- **[DECIDE]:**
  - Lift: plan 8.3 says "auto", 4c says structure only. The safer "no" is kept; a warning still says a lift is needed
    from 6 floors.
  - The generator stays "auto": it follows the lift, so it is off when the lift is off.

## Step 5: walls and finishes (STOPPED, not committed)

- **Code written:**
  - Outer walls get their own thickness, 250 mm by default. Inner walls stay at 127 mm.
  - Tiles are their own tick, off by default. Tiled walls get no plaster. Floors without tiles get a plain cement
    finish.
  - New migration `20260101005300_walls_and_finishes.sql`.
- **Tests:** 539 passed, 14 failed.
- **Blocker (benchmark):** the case "15 floors, 1 × 1200 sq ft, parking below" now gets no foundation. Heavier outer
  walls mean the assumed piles no longer fit under it. The fit already fails at 150 mm; it holds only at 127 mm.
  The benchmark may not be changed, so the owner must decide.
- **Also waiting:** the hand-calculation tests in `estimates.test.ts` pin plaster areas and totals that include the
  old double count (plaster under tiles, 120 m² in the one-floor case). They need new numbers.
- **Update after the owner's decisions:**
  - Done and passing: the paint is dropped on tiled walls too. The hand-calculation tests have new numbers, and each
    comment splits the difference into plaster materials, plaster labour and paint; whole cement bags explain
    170–200 taka.
  - Also done: soil.test 13 and 14 use 0.127 m walls; the separate check in estimate-random follows the new rules; the
    slim parking tower is expected to have no foundation; new `tests/walls-finishes.test.ts`.
  - Full run: 558 passed, 1 failed.
- **Still blocked (benchmark 85% rule):** only 74.5% of the values are inside the ranges.

  | Variant | Share inside |
  |---|---|
  | as now | 74.5% |
  | tiles ticked in the benchmark | 77.7% |
  | outer walls 127 mm | 79.7% |
  | both | 85.2% |

  With 250 mm walls, 43 buildings have more than 11 bricks a sq ft. The benchmark ticks the finishes but not the new
  separate tiles box, so 32 buildings come out below the cost range. Not committed; waiting for the owner.
- **Brick investigation (owner's request):**
  - The benchmark now ticks tiles, with a comment that it is the full cost with finishes.
  - Counting bugs found and fixed:
    1. The outer wall was the whole perimeter, columns included. Wall lengths leave out the parts inside columns,
       which is about 4 m a floor.
    2. Doors and windows were shared between outer and inner walls by length. Windows, ventilators and balcony doors
       are now in the outer walls; the other doors are in the inner ones.
    3. A rounding error: when the openings filled the wall, the average thickness came out wrong. Fixed in both the
       app and the separate check.
  - Checked, no bug:
    - Walls between flats are room walls, so they count as inner.
    - The perimeter is the building's own rectangle; with setbacks every side faces outside.
    - Lift walls are concrete; stair walls are not in the perimeter.
  - Range source: `selfCheck.ts` lines 6–9, "bricks 6 to 11 … common thumb rules", marked [VERIFY with a quantity
    surveyor]. The REHAB 2022 link only backs the steel and cement figures.
  - Result: 77.7% → 79.0% in range, still below 85%.
    - 37 buildings have too many bricks: 20 of 1–3 floors, where the soling and parapet weigh heavily on a few floors,
      and 17 of 1 × 1200 sq ft (a small floor with a long perimeter for its area).
    - Not committed; waiting for the owner. The range, the 85% rule and the wall default are unchanged.
- **Owner's decision on the benchmark, then finished:**
  - Out of range per item (step-4 commit → after the brick fixes): bricks 6 → 37, cost 11 high / 21 low → 21 / 5,
    steel 26 → 30, chips 22 → 24, cement 7 → 12. Share in range 85.0% → 79.0%.
  - The brick self-check counts wall bricks only (outer and inner walls). Soling and parapet bricks are their own
    lines, outside the range. `perSqft` gives wall bricks; `quantities.brickParts` holds wall, parapet and soling.
  - The upper brick limit follows the outer wall: 11 at 127 mm, 14 at 250 mm, in proportion between (`brickLimit`).
    The benchmark uses the same limit. **[DECIDE] [VERIFY with a quantity surveyor]**
  - After: 0 buildings out of range on bricks; share in range **85.04%** (just over the 85% rule). The 85% rule and
    the 250 mm wall default are unchanged.

### Step 5 summary

- **What changed:**
  - Outer walls 250 mm and inner walls 127 mm by default. The outer length is the perimeter less its columns;
    windows, ventilators and balcony doors are in the outer walls.
  - Tiles are their own tick (off). They replace plaster and paint on tiled walls. Floors without tiles get a plain
    cement finish.
  - Plaster stays on by default. The filling price fields moved under the filling tick (missed in step 4).
- **Files:** `calc.ts`, `fields.ts`, `works.ts`, `tables.ts`, `selfCheck.ts`, `EstimatePage.tsx`.
- **Tests:**
  - Hand calculations updated, with the split into plaster and paint in each comment.
  - soil.test 13 and 14 use 0.127 m walls.
  - The separate check in estimate-random follows the new rules.
  - In the benchmark: the slim parking tower is expected to have no foundation, tiles are ticked, and the brick limit
    follows the outer wall.
  - New `tests/walls-finishes.test.ts`.
- **New migration:** `20260101005300_walls_and_finishes.sql`.
- **Test result:** 560 passed, 3 skipped.
- **[DECIDE]:**
  - Outer walls default 250 mm [VERIFY].
  - The brick limit 11–14 follows the outer wall [VERIFY].
  - Room walls still use the metres per room (the plan's room-size formula is left for later).
  - With the architect's total for doors and windows, they are shared between outer and inner walls by length.

## Step 6: small room

- **Code written:**
  - "What is built": flats or a house, or one room. One room has no rooms inside and no minimum area.
  - "Structure": automatic, frame, or load-bearing walls. Automatic means load-bearing up to 2 floors and 400 sq ft.
  - Load-bearing walls have no columns, beams, grade beams, footings or piles. They stand on a stepped brick strip
    footing, with an RCC band on every floor.
  - Foundation source `strip`, with texts on the page, the print and the site guide.
  - New migration `20260101005400_small_room.sql`: saved estimates get "frame".
  - New `tests/small-room.test.ts`. The separate check in estimate-random knows the load-bearing and one-room rules
    and agrees on all 20,000 random estimates.
- **100 sq ft room, 1 floor, RCC roof, no wiring (default rates):**
  - Structure only: ৳1,88,525 (৳1,885/sq ft), 228 kg steel, 5,671 bricks, 62 bags of cement.
  - With roof waterproofing, a door and a window: ৳2,12,549 (৳2,125/sq ft). The plan's hand price was ৳2,33,332.
- **Blocker:** "more of something never makes the building cheaper" fails in 2 random cases. Both come from the
  step-5 wall split, not step 6; the new fields only changed the random draws.
  1. unitArea: the outer wall is thinner than the inner one (0.131 m against 0.305 m) with a fixed wall length, so a
     bigger floor moves wall into the thin outer part.
  2. columnCount: one more column takes 0.22 m out of a 0.4 m outer wall line. With random labour rates (high for
     bricks, low for concrete), the labour saved on bricks outweighs the new column.
  A fix needs a test exception, which counts as weakening, so this waits for the owner.
- **[DECIDE]:**
  - The small-job limits (2 floors, 400 sq ft) [VERIFY].
  - The strip footing size and the band (4 bars of 10 mm, 4.3 kg/m) [VERIFY].
  - One band a floor; no separate plinth band or DPC.
  - One room has one door and one bedroom-size window [VERIFY].

### Step 6, after the owner's decisions

- **Random test, two narrow exceptions (owner's choice), with comments next to the beam exception:**
  1. unitArea: skipped only when the inner wall is thicker than the outer wall.
  2. columnCount: skipped only when the random rates make brick labour per m³ dearer than concrete labour per m³.
     Brick: bricks and mortar per m³. Concrete: the mix and 1.5% steel (the column rule in piling.ts), ties left out.
- **New warning:** when the inner wall is thicker than the outer wall. It shows under the walls on the estimate page
  and in the print. It does not block the estimate. `wallWarnings` in `works.ts`, tested in `walls-finishes.test.ts`.
- **100 sq ft room, hand price against the app, item by item (৳):**

  | Item | Hand (plan 14.5) | App, 100 sq ft | App, 135.5 sq ft, 3 m walls |
  |---|---|---|---|
  | Walls (bricks + mortar) | 63,596 | 58,333 | 71,456 |
  | Foundation (dig, brick steps, lean) | 32,889 | 27,551 | 32,248 |
  | RCC band | 10,162 | 10,600 | 12,325 |
  | RCC roof slab (concrete, steel, shuttering) | 41,466 | 23,948 | 32,449 |
  | Roof waterproofing | 8,893 | 5,574 | 7,553 |
  | Floor | 10,228 | 26,372 | 35,735 |
  | Plaster | 6,111 | 5,386 | 6,593 |
  | Labour (25%) | 43,336 | 35,865 | 44,911 |
  | Door and window | 16,650 | 18,450 | 18,450 |
  | Other (small items) | 0 | 469 | 376 |
  | **Total** | **2,33,332** | **2,12,548** | **2,62,096** |

  - The 9% gap is mostly the size. The hand price is for 10 × 10 ft **inside**: with 250 mm walls that is about
    135.5 sq ft outside. The app takes the typed 100 sq ft as the outside of the room, so its room is about a quarter
    smaller (wall line 12.3 m against about 14.3 m). At the same size and 3 m walls the app is 12% **above** the hand
    price.
  - The floor: the app always lays brick soling, lean concrete and a 125 mm slab with one mesh of 10 mm bars. The hand
    price has brick soling and plain concrete. This adds about ৳16,000–25,000.
  - The roof slab: the app's slab is about ৳9,000 below the hand price at the same size. The app follows its slab bar
    rule (10 mm at 150 mm, half the slab with top bars). The hand script (`scripts/room100.py`) is not in the repo,
    so its steel cannot be checked line by line.
  - Not a bug. The test "within ±15% of ৳2.3 lakh" passes (−8.9%). Nothing changed.
- **Files:** `calc.ts`, `boq.ts`, `design.ts`, `fields.ts`, `space.ts`, `siteGuide.ts`, `tables.ts`, `works.ts`,
  `EstimatePage.tsx`, `AutoPlan.tsx`, `EstimateReport.tsx`.
- **New migration:** `20260101005400_small_room.sql`.
- **Tests:** new `tests/small-room.test.ts`; `estimate-random.test.ts` (separate model + 2 exceptions);
  `walls-finishes.test.ts` (the warning).
- **Test result:** 570 passed, 3 skipped. Benchmark in range 523 of 615 (**85.04%**, unchanged).
- **[DECIDE]** (as well as the ones above):
  - For one room the typed area is the outside of the room. A 10 × 10 ft inside room needs about 135 sq ft. The safer
    choice is to keep this (it matches flats), not to change the meaning of the field [VERIFY: maybe say so on the page].
  - The ground floor of a load-bearing room keeps the 125 mm slab with bars (dearer and safer than plain concrete).

## Step 7: wiring at an average rate (section 14.4)

- **What changed:**
  - The wiring tick box is still off by default. Its label is now "Include wiring at an average rate". The note says
    it is an average for each sq ft, not a design, and that the real cost depends on the number of points and the
    brands.
  - The rate field is "Wiring, average rate" (still ৳150/sq ft). The cost row is "Electrical work (average rate)".
  - No change to any number or default.
- **Files:** `src/estimator/fields.ts`, `src/estimator/works.ts`.
- **New migration:** none. The labels live in the code. The database default was already off (migration 3800).
- **Tests:** new `tests/wiring.test.ts`: off by default in the code and the database; the labels in both languages;
  area × rate when ticked; listed as left out when not.
- **Test result:** 573 passed, 3 skipped. Benchmark 85.04% (no cost changed).
- **[DECIDE]:**
  - No price for each wiring point (the plan's idea for one small room). It needs a new rate and a minimum that the
    contractor must set, so the average for each sq ft stays. [VERIFY with the contractor]

## Step 8: the soil report drives the design (sections 15.1, 15.2)

- **What changed:**
  - New `src/soil/design.ts` (pure functions):
    - `designWater`: the shallowest water level of the logs and the summary page, and whether they differ by over 0.5 m.
    - `bearingAt(doc, depth)`: the weakest borehole, readings from that depth to 1.5 m below. Sand 10 × N, clay and
      silt 6 × N (the engineer's factor). A clay strength test (UCS) nearby gives qu × 5.14 / 2 / 3; the lower is used.
    - `bearingLayer`: where every reading below stays at N 30 or more, in every borehole. The weakest hole decides;
      the pile tip is 2 m into it.
    - `pileChoicesFrom` / `pileLengthsFrom`: the usual pile sizes that reach the tip.
    - `soilFlags`: water above footing level, the water gap, soft top soil, no firm ground, loose sand under water,
      boreholes that differ by 3 m or more, no bearing layer, a tip deeper than every length, and "the app cannot find
      a liquefaction (or settlement) check".
  - Estimate page:
    - asks the report for pile capacities only for the sizes that reach the tip;
    - uses the clay strength test at footing level when it gives less than the SPT, with a note;
    - shows the soil warnings under the foundation, and in the print.
  - Load-bearing walls: `stripPressure` (concrete, brickwork, the strip, people and finishes, over the strip's
    bottom). With a report, a strip that the soil cannot carry gets a clear warning: deeper, wider, new sand or short
    piles, by an engineer.
- **Files:** new `src/soil/design.ts`; `src/estimator/design.ts`, `src/pages/EstimatePage.tsx`,
  `src/components/EstimateReport.tsx`.
- **New migration:** none.
- **Tests:** new `tests/soil-design.test.ts` (11 tests) on a made-up report shaped like the plan's 15.1 example:
  - water 1.07 m (BH-4), and the gap to the summary page's 3.05 m;
  - bearing 6 kN/m² at 1.5 m;
  - layer from 18.3 m (BH-3), tip 20.3 m, so only 21.3 and 24.4 m piles are asked for;
  - the warnings;
  - a 100 sq ft room puts 35–50 kN/m² on the soil and gets the warning on this soil.
- **Test result:** 584 passed, 3 skipped. Benchmark 523 of 615 (**85.04%**, unchanged).
- **[DECIDE]:**
  - Deeper footings are not tried. When footings fail at 1.5 m, the app goes on to a raft or piles as before (dearer,
    safer). A deeper footing needs a footing depth in the cost, which is not there yet.
  - A strip footing that the soil cannot carry stays in the cost with a warning. The app does not switch it to piles
    by itself.
  - With a clay strength test and the SPT, the lower is used. [VERIFY]
  - The pile tip goes 2 m into the N 30 layer (the plan's default). The report's own conclusion in the example was
    19.8 m (1.5 m in), and that length is now left out. [VERIFY with the engineer]
  - The lengths tried are the app's usual ones that reach the tip, not the lengths in the report's tables.
  - When there is no layer, or it is deeper than every length, all the usual sizes are kept, with a warning.
  - The strip check uses the report only, not a bearing typed in by hand.

## Step 9: reader fixes in readPdf.ts (section 15.6)

- **What changed:**
  - **Lab profiles** (new `src/soil/profiles.ts`):
    - `tables` is the known layout, unchanged.
    - `generic` reads other labs by alias words: SPT / N-value / blows, borehole / boring / BH, boring log, pile
      capacity / safe load, bored / cast-in-situ, precast / driven.
    - The profiles are tried in order, and the first that finds any of its pages is kept.
  - **Wider table reading (generic only):**
    - depths in metres or feet, with decimals; the unit comes from the page;
    - two depth columns (ft and m) are found by their numbers;
    - N, N60 and corrected N are taken under their headers;
    - soil from USCS codes (CL, ML, SM …) or the main word of a description;
    - pile sizes in mm, and the pile unit (kN, tonne, ton) from the page;
    - total depth and water level written in m or ft;
    - a precast conclusion.
  - **Row flags:** a row that cannot be read is left out and flagged with its depth and page. The table is still
    skipped when fewer than half its rows (or fewer than 3) can be read.
  - **Continued tables:** a second SPT page of the same borehole whose depths carry on is joined. The same depths
    again replace the table, as before.
  - **Statuses** (new `src/soil/validate.ts`): every value gets ok / flagged / missing, with its page. The checks:
    - SPT depths go down;
    - N from 0 to 50;
    - water within the borehole;
    - layers add up within 0.3 m;
    - a pile value rises with length;
    - a reading far from the other boreholes at the same depth;
    - one pile unit.
    `ReadResult` now has `profile`, `values` and `flags`.
- **Files:** `src/soil/readPdf.ts`; new `src/soil/profiles.ts`, `src/soil/validate.ts`.
- **New migration:** none.
- **Tests:**
  - New `tests/soil-read.test.ts` (10 tests) with made-up pages in `tests/soil-read-pages.ts`.
  - The first test was written against the old reader before the change, and still passes: the known layout reads
    the same.
  - The real-PDF test (`soil-pdf.test.ts`) stays skipped. The two PDFs are not on this machine.
- **Test result:** 594 passed, 3 skipped. No cost code changed, so the benchmark is as before (85.04%).
- **[DECIDE]:**
  - The first profile that finds pages is kept, not "the one that passes most checks". This keeps the known layout
    exactly as it was.
  - The known layout keeps its strict soil words and short tons. The wider reading is for other labs only.
  - A row without a soil word is left out and flagged; the soil of the row above is not carried down.
  - A page that does not state its depth unit is read in metres, with a flag. A pile page that does not state its
    unit is read in short tons, with a flag.
  - The outlier limit (more than the larger of 10 and the other holes' middle value) and N above 50. [VERIFY]
  - No screen change yet. The flags are in the read result; showing them with "Accept / Change" is for the later
    steps (the server reader and the flag screen).
  - **Not done in step 9:** OCR, the server worker and allowable bearing by depth from the report's text. These
    belong to steps 10–12.
- **Please run** `SOIL_PDFS=<folder> npx vitest run tests/soil-pdf.test.ts` on the machine that has the two PDFs,
  to confirm the real reports still read the same.

## After step 9: the owner's decisions and fixes before step 10

- **Decisions applied:**
  - Lift: a blank choice is on from 6 floors and off below (`hasLift`). A new estimate still starts on "no", the
    field's default since migration 4500.
  - The 250 mm outer wall and the brick limit of 11–14: kept, marked for the engineer to check [VERIFY].
  - Small-job limits of 2 floors and 400 sq ft: kept.
  - One room: the area typed is the room's **inside**; the outer walls go round it (`builtArea` in piling.ts). The
    form and the print label it "Inside area of the room (walls not included)" (`shownField`).
  - No price for each wiring point now. The flag screen comes in steps 10–12.
- **Fixes:**
  1. **Small room floor:** load-bearing walls get brick soling and 75 mm of plain cement concrete (`CC_FLOOR`),
     without bars or lean concrete. A frame keeps its 125 mm slab with bars.
     - **100 sq ft room, new total ৳2,32,453** (hand price ৳2,33,332, −0.4%). Items: walls 68,748; foundation
       32,248; band 12,325; roof slab 32,449; waterproofing 7,553; floor 15,079; plaster 6,385; labour 38,983; door
       and window 18,450; other 233.
     - It was ৳2,12,549. The inside area adds about 46,000 (a 135.5 sq ft outside). The plain floor saves about
       20,700, with its labour.
  2. **Pile tip:** 1.5 m into the N 30 layer (tip 19.8 m in the example). The length the report's conclusion
     recommends is always tried, for every usual width.
  3. **Deeper footings:** before a raft or piles, `chooseFoundation` tries footings at each reading depth below
     1.5 m, down to firm ground (`footingDepths`, with `bearingAt` at each). Depths with soft ground within 3 m under
     them are skipped. A raft at that depth is not taken.
     - The depth is a new worked-out input, `footingDepth` (hidden). It deepens the pits, the column necks and the
       column bars.
     - Bug found by the separate check and fixed: the neck under separate footings still used 1.5 m.
  4. **Benchmark cases** (kept apart from the 85% pool):
     - the 100 sq ft room (±15% of the hand price);
     - a 2-floor house of 1,000 sq ft a floor;
     - the plan's example soil driving the design (a made-up report with its numbers: `tests/soil-example.ts`).
     - **Why the share stayed at 85.04% (523 of 615) from step 5 to now:** all its buildings are frames of 1,100 sq ft
       a flat or more, with no soil report. Step 6 changes only buildings up to 400 sq ft or load-bearing ones. Steps
       7 and 9 change labels and the report reader. Step 8 and the deeper footings act only with a soil report. The
       lift is set in every case. So none of their numbers moved.
  5. **The 3 skipped tests:**
     - `soil-pdf.test.ts`: the two real report PDFs (A and B), skipped without `SOIL_PDFS`;
     - `manual/upgrade-check.test.ts`: "real", a check on copies of a live database, skipped without `COPIES`.
- **Found while adding the house case (not changed):** the 2-floor house of 1,000 sq ft a floor is on a **raft**
  and above every range: about ৳3,007 a sq ft, 6.6 kg of steel, 0.61 bag of cement, 15.3 bricks and 1.94 cft of
  chips. The 250 mm outer walls raise each footing's load from 157 to 192 kN, so the footings would cover 57% of the
  ground (over the 50% raft rule). With 127 mm walls it stays on footings at about ৳2,620 a sq ft, as at step 4.
  **[DECIDE with the engineer:** the raft share, or the outer wall for small houses.]
- **Tests changed because a decision changed** (each with a comment):
  - small-room: area 135.5 sq ft, and the wall length from the outside size;
  - scope-switches: a blank lift follows the 6-floor rule;
  - soil-design: tip 19.8 m, and lengths 19.8/21.3/24.4;
  - estimates: the hidden fields include footingDepth;
  - estimate-random: the separate model knows the inside area, the plain floor and the footing depth.
- **New tests:**
  - the plain floor and the room label;
  - the report's own length;
  - deeper footings (footings at 4.6 m instead of piles, and piles when no depth works);
  - the 3 benchmark cases.
- **New migration:** `20260101005500_deeper_footings.sql`: footingDepth right after footingLoad; empty means 1.5 m.
- **Test result:** 603 passed, 3 skipped. Benchmark 85.04%.

## Foundation load and combined footings (2026-12-17, not committed: tests fail, see the end)

- **The 2-floor house** (1,000 sq ft a floor, a house below, 250 mm outer walls), its load from the columns, kN:
  slabs 557, beams and columns 470, grade beams and stair 236, outer walls 689 (786 less 97 where the outer beams
  are), inner walls 516, parapet 89, finishes 186, live load 372: 3,115. Water tank 20 (2 homes).
  - Before (commit 7fc68cc): 4,613 kN design load, 49.7 kN/m² of footprint, raft, ৳3,007 a sq ft.
  - Now: 3,135 kN, 33.7 kN/m², separate footings on the assumed 100 kN/m², 37% of the ground, ৳2,644 a sq ft.
  - The walls were right: 250 mm on the outer walls only, 127 mm inside, 2.875 m high (the floor less the slab),
    openings taken off. Under the beams the bricks stay in the cost (the field's rule); the load leaves the outer
    walls' part under the outer beams out (`volumes.wallInBeams`).
- **Double count fixed:** footings and rafts no longer count their own concrete in the load that sizes them
  (`design.ts carriedWeight`); pile caps stay in, as the piles carry them. `frameOnly`'s passes size the columns
  only; the foundation is worked out once at the end.
- **No 10% on top** of the load (`DESIGN.extra` removed): the stairs, lift walls and parapet were already counted.
  The roof water tank is added instead: new field `waterTankLoad`, empty = 10 kN a home (`TANK`) [VERIFY].
  New migration `20260101005600_water_tank_load.sql`, right after buildingLoad.
- **The raft's pressure** counts the raft's own weight instead of 10% [DECIDE: the safer side].
- **Combined footings** (one long footing under each line of columns), tried before the raft (plan section 13):
  - at least 1.2 m clear between lines, at most 75% of the ground;
  - the cheaper of combined footings and the raft (concrete, and steel at 100 kg a m³) [DECIDE];
  - not for footings deeper than 1.5 m (owner's decision);
  - the 50% rule for separate footings is unchanged.
  The house: separate footings at 100, combined at 95 to 50, raft at 45 and 40, piles below.
- **Footing gap** uses the real column spacing (shorter way) instead of the 5 m GRID.span.
- **10 floors** (assumed piles, no report): 2 flats of 1,500: 110 piles of 406 mm, 24.4 m long → 110 of 406 mm,
  21.3 m long, piles ৳1.25 crore → ৳1.09 crore. 4 flats of 1,100 over parking: 152 piles of 406 mm → 110 of 457 mm,
  ৳1.73 crore → ৳1.44 crore.
- **Known issue, written in the house test:** its bricks (15.3 a sq ft) and cost (৳2,644) are above the published
  ranges; the ranges are not changed.
- **Tests changed by the owner's leave:** site-costs (the 4-floor check split: separate ≤ 50%, combined ≤ 75%; the
  3-floor building is on footings; a raft is named with the user's choice), soil.test (1 floor on 24 kN/m²: combined
  footings, 109.7 m³). The separate model in estimate-random knows combined footings, the raft weight and the spacing.
- **Real soil PDFs:** not run. The folder F:\erp-test-temp\soil-pdfs was empty, so both tests skipped.
- **Still failing (5), not changed, waiting for the owner:**
  - estimate-benchmark: the slim tower of 15 floors over parking now gets 80 assumed piles (the test says no
    foundation);
  - site-costs: 8 floors with 0 foundation floors now fit on a raft (the test says none);
  - site-costs: the slim 12-floor tower's assumed piles now fit (the test says they do not);
  - estimate-choices: 5 floors of 2 × 1,200 on 100 kN/m² is on combined footings, not a raft;
  - estimate-random "never cheaper": an old edge case, the same at 7fc68cc. A 1-floor building ignores the ground
    floor's own number of flats, so with 7 below and 20 a floor, going to 2 floors shrinks the brick footing. The
    new field shifted the random draws so this input is now tried.
- **Results:** 600 passed, 5 failed, 3 skipped (before: 603 passed, 3 skipped). Benchmark share 85.04% (523 of 615),
  as before. `npm run build` passes.

### Second round (2026-12-17, still not committed: the benchmark is below 85%)
- A 1-floor building uses the ground floor's own number of flats (owner's decision); the field shows for 1 floor too.
  The random input that found it is kept in `tests/one-floor-ground-flats.test.ts`. estimates.test's 1-floor test
  is turned round with a comment; the separate model in estimate-random follows the rule.
- Pile group efficiency (Converse-Labarre, 3 widths apart: 2 piles 0.90, 4 piles 0.80, 9 piles 0.73) [VERIFY].
  Pile spacing was already 3 widths. With it, every 15-floor building in the pool needs more piles than fit under it
  on the assumed soil: no foundation. **Benchmark 84.23% (518 of 615), below 85%.** Outside the ranges, before → now:
  cement 10 → 21, chips 21 → 25, cost 42 → 27, steel 19 → 24, bricks 0 → 0.
- Updated with comments (the 10% gone): site-costs 8 floors on a raft (9 floors none), estimate-choices 5 floors on
  combined footings at 100 kN/m² (the raft checked at 90).
- Still failing: the benchmark pool (12 floors 1 × 1200 has no foundation), a typical 10-floor building's steel 5.54
  (over 5.5), 10 floors take longer than 15 (the 15 has no piles), estimates' earthquake piles (no extra piles now).
- Real soil PDFs: not run, the folder was empty.


## Third round: clay-only group efficiency and the pile fallbacks (2026-12-18, committed)

- Group efficiency (Converse-Labarre, 3 widths apart) now cuts only the friction in clay and silt layers; sand
  keeps 1.0. Each pile size carries its clay share of the friction. Needs an engineer's check.
- Owner's decisions of 2026-12-18:
  1. Soil not known (no clay share given): all the friction taken as clay, the safer side.
  2. Pile raft: the mat carries at most half the soil's bearing over its area and at most 40% of the load.
  3. A pile raft gets earthquake piles too, by the larger-of-the-two rule (design.ts pileRaftQuake).
- When the usual piles do not fit: 762 mm piles, then longer piles down to the shallowest deepest reading of
  the holes, then the cheapest pile raft that fits, of every size and stage. Only after all of them "no
  foundation", with the reason and the nearest count.
- [DECIDE] Separate caps that fit, even with more than 9 piles a cap, still come before a cheaper pile raft (the
  usual way; a piled raft needs the engineer's design).
- Two older tests had no soil information and now got the clay rule. By the owner's OK they are set to sand
  (clay share 0) with a dated comment, expectations unchanged; their clay versions are new tests:
  - estimates.test.ts: on clay the edge column's 4 piles carry the earthquake push too, nothing added.
  - site-costs.test.ts: 10 floors, 4 x 1,120 sq ft, on clay: no width (406 to 762 mm, usual and longer) fits under
    separate caps; the cheapest pile raft that fits is chosen (289 x 406 mm x 21.3 m, 36 of them for the quake).
- New tests: tests/pile-fallbacks.test.ts (8) and the 2 clay tests above.
- Results: 617 passed, 3 skipped; benchmark 86.67% (533/615); build passes.
- Real soil PDFs: both read and passed (SOIL_PDFS=F:/erp-test-temp/soil-pdfs).

## Fourth round: BNBC 2020 Part 6 and the full printed estimate (2026-12-18, not committed)

- Part A: one load table (src/estimator/loads.ts: concrete 24, brick 19, finish 1.5, live 2.0, stairs 4.8, roof 1.5),
  used by strict.ts, design.ts, siteGuide.ts and the printed load note; finishLoad starts at 1.5 (migration 005700).
  Columns sized for 1.2 D + 1.6 L. SPT piles: the lower of the usual method and BNBC 2020 for clay and silt (TS and
  app.spt_capacity_kn), both shown. Settlement warning for footings and rafts; note for a field N without N60.
- Part B and C: the printed estimate has summary, soil, design basis, foundation, structure, quantities with rod by
  size, floor-by-floor BOQ, cost with rates and dates, timeline, payment schedule, owner's guide (ownerGuide.ts),
  checks, values, disclaimer and signatures, each with a data-section.
- New tests pass: loads, spt-bnbc (with settlement), estimate-report.test.tsx (vitest now picks up .tsx).
- Stopped before the commit: 14 older tests fail only because the heavier BNBC loads and lower clay values change
  their numbers, and the benchmark went from 86.67% to 86.18% (530/615; outside: steel 23, cement 12, chips 21,
  cost 29; before steel 20, cement 8, chips 22, cost 32). The owner decides.

## Fifth round: verify, every building gets a foundation, BNBC test values (2026-12-18)

Benchmark floor: 87.20%

(Set on 20 Dec 2026 by the owner's order: the share counts the quantity checks only (steel, cement, bricks, chips),
429 of 492 = 87.20%; the cost a sq ft is a reported warning (95 of 123 inside). The same state counted with cost was
85.20%. The floor was 86.83% with cost counted.)

- `npm run verify` (scripts/verify.mjs): typecheck, all vitest tests, the soil PDF test (fails when the PDFs are
  missing), the benchmark (estimate-benchmark writes its share to BENCHMARK_OUT; it must be at least the floor
  above), then npm run build. The standing rule is in CLAUDE.md.
- Every building gets a foundation: when neither footings, combined footings nor a raft carry the load, piles (from
  the report, or on the assumed soil: wider, longer, then a pile raft) are counted, also where footings or a raft
  were asked for and where the foundation is set for 0 floors. Only when no pile fits either is there none.
  New test: every benchmark building has a foundation.
- Roof live load: area.m2 is the floors only (no roof), so the roof's 1.5 kN/m² over the footprint is not counted
  twice; it stays, marked [VERIFY with the engineer]. The 2-floor house stays on combined footings (not separate):
  the service load is heavier with BNBC finishes (1.5) and the roof's live load.
- Older tests updated, each with a "2026-12-18 BNBC loads" comment and the reason. Only tolerance changed: the
  6 kPa friction floor, 5% to 6%.
- [DECIDE] Two results to look at with the engineer, not hidden:
  - the 2-floor house's steel is just above its range (about 5.06 kg a sq ft, range 3 to 5) on combined footings;
    the test marks it as a KNOWN ISSUE (the range is not changed);
  - the slim test tower of 14 floors (one 1,200 sq ft flat on 5 katha, the FIELDS defaults) with earthquake piles
    no longer fits any pile on the assumed soil (no foundation, like 15 floors before); without the earthquake piles
    a pile raft fits. The benchmark buildings all have a foundation.

## Final round: sanity grid (2026-12-18)

### Step 0: weak spots expected before any change

- **Tiny (one room, 30 to 150 sq ft, 1 or 2 floors, 1 to 20 katha):**
  - the area limit is 100 sq ft for every unit, so a 30 or 50 sq ft room cannot even be entered;
  - fixed items (a door, a window, the boundary wall round a large empty plot, site set-up) dominate, so the cost
    per sq ft sits far above the normal ranges: tiny rooms need their own ranges;
  - the boundary wall follows the plot, so 100 sq ft on 20 katha is mostly wall;
  - load-bearing walls on a strip footing: on 50 kN/m² the strip may not be carried, and it must not turn into piles;
  - small numbers in divisions (no inner columns, a 1-column grid, a zero-length beam).
- **Normal (1 to 20 floors, 1 to 4 flats of 600 to 2,000 sq ft, 3 to 10 katha):**
  - 1-floor buildings are above the ranges (known since step 5);
  - the foundation kind jumps (footings, combined, raft, piles, pile raft) and the discrete pile counts can make a
    larger building cheaper than a smaller one;
  - the earthquake piles switch on and off by height;
  - a floor bigger than the plot must give the clear "not possible on this land" message.
- **Very large (20 to 40 floors, 5,000 to 20,000 sq ft a floor, 10 to 50 katha):**
  - floors are limited to 20, so 21 to 40 floors cannot be entered;
  - on the assumed soil the piles may not fit at all, leaving no foundation;
  - column sizes, earthquake forces and the pile search have never been tried this tall; slow pile search;
  - working days and the timeline may grow without limit;
  - basements are not supported by the estimator, so none are tried.

### What the sanity step found, and what was fixed (not committed: verify fails on the ranges)

- **Sanity step:** `tests/sanity.test.ts` (runs only with SANITY=1), called by `npm run verify` after the benchmark;
  8,576 cases (tiny 256, normal 7,680, very large 640), about 70 s. The failures go to a table (SANITY_OUT).
- **Found and fixed:**
  - 21 to 40 floors and rooms under 100 sq ft could not be entered: floors go up to 40, the foundation and signed
    design floors up to 40, and one room may be 25 sq ft (a flat or house still needs 100). New migration
    `20260101005800_tall_buildings_and_small_rooms.sql` (limits only).
  - No foundation (111 cases, among them the 14-floor slim tower with earthquake piles): when nothing fits, not even
    a pile raft, the pile raft closest to fitting is counted (the fewest piles for the room), with its count and the
    room, marked [VERIFY with the engineer]. No case is left without a foundation.
  - Cheaper when bigger (33 cases, on 150 and 200 kN/m²): one more floor switched from separate caps to a cheaper
    pile raft. Now a pile raft cheaper than the separate caps that fit is taken. This also raised the benchmark
    from 86.18% to 86.83% (534 of 615).
  - The separate model in estimate-random never had the clay group efficiency of the third round; it agreed only
    while the pile counts were small. With 40 floors it now has its own copy of the rule.
- **Ranges of their own (src/estimator/sanityRanges.ts), [VERIFY with a quantity surveyor]:**
  - tiny rooms: steel 1 to 4 kg, cement 0.35 to 0.8 bag, bricks 20 to 45, cost ৳1,800 to ৳4,500 a sq ft without the
    boundary wall. Reason: load-bearing brick walls and their stepped footing are most of a small room, with steel only
    in the bands and the roof; the plan's hand price was about ৳2,333 a sq ft; the wall follows the land, not the room;
  - very large towers: steel 4 to 6, cement 0.28 to 0.55, bricks 3 to 14 (a large floor has fewer walls for its
    area; a tall frame has more column and earthquake steel); cost kept at the piled ৳2,400 to ৳3,200.
- **Still failing (verify stops here; fixing needs a range change, so the run stopped as asked):**
  - normal buildings: 4,058 of 5,120 cases are outside at least one normal range (steel 3,117 rules, cost 2,340,
    cement 1,427, bricks 960). The ranges hold only in a band of 2 to 5 floors with 1,200 to 2,400 sq ft floors and
    6 to 16 floors with 2,400 to 4,000 sq ft. Outside it: small floors (600 to 1,000 sq ft, any height) have much
    more beam, column, lift and pile steel per sq ft (10 floors of 600 sq ft: 9.6 kg); 1-floor buildings carry the
    whole foundation on one floor; large floors (4,500 to 6,000 sq ft) come out below the cost range. Checked: no
    bug, the take-off follows its rules; the thumb-rule ranges are for typical apartment buildings.
  - very large towers: all 440 are below ৳2,400 a sq ft (about ৳1,500 to ৳2,400). The estimator has no shear walls
    or core, no basement, and at most 2 lifts, and the fire system and substation are off unless chosen; a real
    tower costs more a sq ft than a mid-rise building, not less. 12 are just over 6 kg of steel.
- Approved by the owner on 18 Dec 2026: a pile raft cheaper than separate caps is taken (both need the engineer's design).
- Approved by the owner on 18 Dec 2026: the closest pile raft when nothing fits, marked [VERIFY with the engineer], rather than none.
- [DECIDE] For the normal ranges: give small floors, 1-floor buildings and large floors their own ranges, or let
  the sanity step hold only the band where the thumb rules apply, or rework the take-off. The owner decides.
- [DECIDE] For towers: add shear walls or a core, more lifts and the fire system, or accept the lower cost.

## Final round, part 2: the owner's decisions of 18 Dec 2026 (STOPPED, not committed)

- Benchmark floor raised to 86.83% (534 of 615, the result after the pile raft rule), as decided.
- **Defaults (item 4):** the database and the built-in defaults differed only in the bored piling rate (database
  ৳1,800 since migration 002500, built-in empty). The built-in default is now 1,800 too. The 14-floor slim tower
  that "did not fit on 5 katha" was not caused by the plot or the defaults: the pile-fallbacks test fixture skips the
  room fitting the page always does (space.ts fitSpace), so it keeps the form's default 150 m of wall and 200 m of
  beam a floor, about twice the real 1,200 sq ft floor. Fitted, it fits on 3 to 20 katha alike. The fixture now says
  so. New sanity rule: a bigger plot never turns "fits" into "does not fit" (passes: no case).
- **Normal ranges (item 2):** sanityRanges.ts has the typical band (2 to 5 floors of 1,200 to 2,400 sq ft, 6 to 16
  floors of 2,400 to 4,000 sq ft) checked with the normal ranges, unchanged, and physical bounds for the rest:
  steel 1.5 to 15 kg, cement 0.2 to 1.2 bags, bricks 3 to 30, cost ৳1,000 to ৳8,000 a sq ft (reasons in the file).
  - **Correction:** the band does not pass the normal ranges. Before any change in this part, 426 of the band's 1,248
    cases were outside at least one (cost low 224, steel high 173, cost high 56, cement high 46); my last report's
    "the ranges only hold for this band" was wrong: in the band 50 to 100% of each cell passed, not all.
- **Towers (item 3), written:** src/estimator/highRise.ts. A high-rise is over 33 m (BNBC 2020 Part 1). It gets
  concrete core walls round every lift and stair (250 mm to 60 m, 300 mm to 90 m, 350 mm above), at least 2 lifts
  (one the fire lift), and the fire system always counted (BNBC 2020 Part 4: sprinklers, wet risers, pumps). Lifts:
  one for every 40 homes and every 7,500 m² of floor. The random test's separate model follows. Basements are still
  not in the estimator. New sanity rule: a tower costs no less a sq ft than the same floors at 10 floors.
  - Result: towers ৳1,708 to ৳2,884 a sq ft (median ৳2,213), no longer always below the mid-rise twin.
  - **Blocker:** from 12 floors (36 m) every building gets the core: about 0.6 to 1.0 kg more steel a sq ft, more
    concrete and chips, ৳250 to ৳550 more a sq ft. The benchmark falls from 86.83% to **83.25%** (512 of 615; steel
    outside 17 → 31, chips 21 → 31), below the 85% test rule and the floor. In the typical band the failures go
    from 426 to 580 (12 to 16 floors now all fail steel). 600 sq ft floors of 16 to 20 floors reach 15.1 to 15.8 kg
    of steel, just over the physical bound of 15 (the core is a third of such a floor).
  - Not yet done, would lower the core's figures a little: lifts and stair in one core sharing walls (about a quarter
    less wall), and taking the brick walls the core replaces out of the bricks.
- [DECIDE] Which way out (the owner): the published ranges are for mid-rise buildings without a shear-wall core.
  Either the core starts higher (for example from 20 floors, or by BNBC's structural system height limits once the
  engineer sets them), or the typical band and the benchmark ranges are given for buildings with a core, or the
  core is shown as its own line outside the per-sq-ft check. Each needs the owner's choice; none was made here.
- Sanity grid run time grew from about 70 s to about 7 minutes (the mid-rise twin of every tower, and the pile raft
  priced against every cap plan).

## Final round, part 3: the owner's decisions of 20 Dec 2026 (STOPPED, not committed: the benchmark floor)

1. **Core start** kept at BNBC 2020's high-rise height, over 33 m (12 floors at 3 m).
2. **Double counting fixed** (bars.ts coreM3, calc.ts):
   - One shared core a floor: the lifts side by side in one bank, the wall between two lifts counted once; in a
     high-rise building a stair shaft against each end of the bank (at most two), their common wall counted once.
     Lengths on the wall's centre line, one door a lift and a stair; the lift pit shared over the floors as before.
   - The core's wall length is taken out of the inner brick walls of every floor (at most all of them), so its
     bricks, mortar, plaster and paint are no longer counted twice. This applies to the 200 mm lift walls of
     mid-rise buildings too: they stood where brick walls were counted.
   - Benchmark: 83.25% → **85.20%** (524 of 615; outside: steel 29, cement 9, chips 25, cost 28). Against the
     86.83% state (before the high-rise work), 30 checks changed:

| Building (floors, flats × sq ft, ground) | Floor sq ft | Check | Range | Before | Now | Result | Off by |
|---|---|---|---|---|---|---|---|
| 7, 1×1200, parking | 1,200 | cement | 0.35–0.55 | 0.58 | 0.51 | now passes | |
| 7, 1×1200, parking | 1,200 | cost | 2,400–3,200 | 3,323 | 3,190 | now passes | |
| 8, 1×1200, parking | 1,200 | cement | 0.35–0.55 | 0.57 | 0.54 | now passes | |
| 8, 1×1200, parking | 1,200 | cost | 2,400–3,200 | 3,220 | 3,157 | now passes | |
| 8, 2×1500, parking | 3,000 | cost | 2,400–3,200 | inside | 2,379 | now fails | −0.9% |
| 10, 1×1200, flats | 1,200 | cost | 2,400–3,200 | 3,215 | 3,158 | now passes | |
| 10, 1×1200, parking | 1,200 | cement | 0.35–0.55 | 0.56 | 0.54 | now passes | |
| 10, 1×2500, parking | 2,500 | cost | 2,400–3,200 | inside | 2,386 | now fails | −0.6% |
| 12, 1×1200, flats | 1,200 | cost | 2,400–3,200 | inside | 3,867 | now fails | +20.8% |
| 12, 1×1200, parking | 1,200 | cost | 2,400–3,200 | inside | 3,807 | now fails | +19.0% |
| 12, 1×2500, flats | 2,500 | chips | 0.8–1.6 | inside | 1.64 | now fails | +2.5% |
| 12, 1×2500, flats | 2,500 | steel | 4.0–5.5 | inside | 6.16 | now fails | +12.0% |
| 12, 1×2500, parking | 2,500 | chips | 0.8–1.6 | inside | 1.64 | now fails | +2.5% |
| 12, 1×2500, parking | 2,500 | steel | 4.0–5.5 | inside | 6.14 | now fails | +11.6% |
| 12, 2×1500, flats | 3,000 | steel | 4.0–5.5 | inside | 5.83 | now fails | +6.0% |
| 12, 2×1500, parking | 3,000 | steel | 4.0–5.5 | inside | 5.80 | now fails | +5.5% |
| 12, 3×1250, flats | 3,750 | steel | 4.0–5.5 | inside | 5.63 | now fails | +2.4% |
| 12, 3×1250, parking | 3,750 | steel | 4.0–5.5 | inside | 5.55 | now fails | +0.9% |
| 12, 4×1100, parking | 4,400 | cost | 2,400–3,200 | 2,368 | 2,557 | now passes | |
| 15, 1×2500, flats | 2,500 | chips | 0.8–1.6 | inside | 1.64 | now fails | +2.5% |
| 15, 1×2500, flats | 2,500 | steel | 4.0–5.5 | inside | 6.31 | now fails | +14.7% |
| 15, 1×2500, parking | 2,500 | chips | 0.8–1.6 | inside | 1.64 | now fails | +2.5% |
| 15, 1×2500, parking | 2,500 | cost | 2,400–3,200 | 2,389 | 2,746 | now passes | |
| 15, 1×2500, parking | 2,500 | steel | 4.0–5.5 | inside | 6.30 | now fails | +14.5% |
| 15, 2×1500, flats | 3,000 | steel | 4.0–5.5 | inside | 5.89 | now fails | +7.1% |
| 15, 2×1500, parking | 3,000 | cost | 2,400–3,200 | 2,385 | 2,688 | now passes | |
| 15, 2×1500, parking | 3,000 | steel | 4.0–5.5 | inside | 5.84 | now fails | +6.2% |
| 15, 3×1250, flats | 3,750 | steel | 4.0–5.5 | inside | 5.72 | now fails | +4.0% |
| 15, 3×1250, parking | 3,750 | steel | 4.0–5.5 | inside | 5.69 | now fails | +3.5% |
| 15, 4×1100, parking | 4,400 | cost | 2,400–3,200 | 2,354 | 2,546 | now passes | |

   - Reading: 10 checks now pass, 20 now fail. Every new failure from 12 floors is the core: steel 1 to 15% over
     5.5 kg (worst on the 2,500 sq ft floors of one flat), and the 12-floor 1×1200 cost 19 to 21% over. The two
     mid-rise "now fails" (8F 2×1500 and 10F 1×2500 with parking, cost 0.6 to 0.9% under ৳2,400) come from the
     brick walls the lift walls replace.
3. **Separate core ranges (option 2): not added.** The rule was "if the benchmark is still below 85%"; it is 85.20%.
   The benchmark floor in this file is still 86.83%, so verify fails at the benchmark step. Not lowered.
4. **Typical band rebuilt from data** (sanityRanges.ts TYPICAL_BAND): the sanity grid's normal buildings (8 to 48
   cases a cell: soils, katha, earthquake on/off, flats a floor), share passing the normal ranges (steel, cement,
   bricks, cost). Band = cells at 95% or more: all 8 such cells pass at 100%.

| floors \ sq ft a floor | 600 | 1,000 | 1,200 | 1,500 | 1,800 | 2,000 | 2,400 | 3,000 | 4,000 | 4,500 | 6,000 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 38 | 38 | 75 | 75 |
| 2 | 0 | 0 | 0 | 75 | 67 | 88 | 75 | **100** | 88 | **100** | 38 |
| 3 | 0 | 0 | 67 | 75 | 75 | 75 | **100** | 75 | 62 | 25 | 25 |
| 4 | 0 | 0 | 75 | 75 | 75 | 54 | **100** | 25 | 25 | 0 | 0 |
| 5 | 0 | 0 | 50 | 75 | 88 | 81 | **100** | 41 | 12 | 25 | 0 |
| 6 | 0 | 0 | 0 | 0 | 0 | 0 | **100** | **100** | 50 | 0 | 0 |
| 7 | 0 | 0 | 0 | 0 | 0 | 0 | 50 | **100** | 50 | 0 | 0 |
| 8 | 0 | 0 | 0 | 0 | 0 | 6 | 75 | 75 | 50 | 0 | 0 |
| 9 | 0 | 0 | 0 | 0 | 25 | 31 | 88 | 69 | 50 | 0 | 0 |
| 10 | 0 | 0 | 0 | 0 | 0 | 19 | 75 | 50 | 38 | 0 | 0 |
| 11 | 0 | 0 | 0 | 0 | 25 | 25 | 25 | 56 | 50 | 0 | 0 |
| 12 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 12 | 69 | 75 | 0 |
| 13 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 12 | 56 | 38 | 0 |
| 14 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 44 | 50 | 0 |
| 15 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 6 | 31 | 38 | 0 |
| 16 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 25 | 50 | 0 |
| 17 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 19 | 38 | 0 |
| 18 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 12 | 38 | 0 |
| 19 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 6 | 12 | 0 |
| 20 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

   - Band: 2 floors of 3,000 and 4,500 sq ft; 3 to 6 floors of 2,400; 6 and 7 floors of 3,000. With it, every
     normal building passes (the band at 100%, the rest inside the physical bounds).
5. **Larger and longer piles** (design.ts LARGE_PILES, ASSUMED_LONGEST; assumedSoil.ts):
   - Stage 3 after the usual sizes, 762 mm and the longer ones: 900, 1,000 and 1,200 mm at every length. The 600
     and 750 mm asked for are the 610 and 762 mm (24 and 30 inch) piles already tried.
   - Lengths past 27.4 m in 10 ft steps to 36.6 m. Past a sample borehole's deepest reading its last reading (dense
     sand, N 38 to 50) is taken to go on; the same SPT method then gives the value. [DECIDE] 36.6 m (120 ft) as the
     longest; [VERIFY with the engineer]. A real soil report is never extended.
   - The spacing check (3 widths apart) was already in: piling.ts pileRoom, and a count that does not fit is passed
     over whenever any size fits. [DECIDE] When no size of any width or length fits (only the 40-floor tower here),
     the closest pile raft is still counted and marked [VERIFY with the engineer], as decided on 18 Dec ("never no
     foundation"), rather than leaving the foundation out.
   - Why the towers get thin piles: at 3 widths apart a pile's room grows with the square of its width, but its
     load (mostly skin friction in sand here) grows about with the width. So thin, long piles carry the most per
     m² of footprint. At 36.6 m under the 10,000 sq ft floor (piles needed / room): 30 floors 406 mm 571/638
     (fits), 508 mm 444/414, 1,200 mm 159/80; 40 floors 406 mm 833/638, 762 mm 368/192, 1,200 mm 207/80. Nothing
     fits 40 floors on that floor plate; it needs the engineer (closer piles, deeper piles, barrettes or a larger
     footprint).
   - New foundations (no soil report, 100 kN/m², 23 katha): 20 floors 421 × 457 mm × 24.4 m pile raft (room 520);
     30 floors 571 × 406 mm × 36.6 m pile raft (room 638, fits; was 800 that did not); 40 floors 833 × 406 mm ×
     36.6 m, closest, marked (was 1,117 × 27.4 m); 14 floors 1×1200 seismic on 3 katha 51 × 508 mm × 27.4 m pile
     raft (room 56, fits; was 85 that did not).
6. **14 floors, 1×1200, seismic, 3 katha:** 8.24 kg steel a sq ft (was 9.44), ৳3,793 a sq ft (was ৳4,156). Steel
   split a sq ft: core 1.75, frame (beams, columns, stairs) 3.53, slab 1.13, foundation (piles, raft, grade beams)
   1.83. Lifts: the larger of 1, one for every 40 homes (14 → 1), one for every 7,500 m² of floor (1), and 2 in a
   high-rise building: 2 lifts, 250 mm core. Above 7 kg, so selfCheck.ts now marks the steel of a high-rise
   building over CORE_STEEL_VERIFY (7 kg a sq ft) with [VERIFY with the engineer] and the core's share.
7. **Building-only per sq ft:** the total less the boundary wall and gate and the septic tank (the site works
   outside the building), over the built area. Shown in the report, not in the app yet.
8. **Sanity step speed:** profiled with the inspector. 70% of the time was piling.ts pileGroups trying every load
   where a column gets one more pile, three for every pile (a 1,000-pile tower: 3,000 tries, each a pile count), on
   every estimate the pile choice makes. Now piling.ts columnPiles halves within each of the three load lists: the
   same answer (tested against the old loop on 5 clay shares × 5 grids × 200 pile counts). Also: the assumed pile
   values worked out once for each friction value, the second pass of a pile size reusing the first estimate when
   nothing changed, and the work rows' notes made only for the three rows that have one. Run time **79 s** (was
   about 7 minutes) for all 8,576 cases.
9. Also fixed: the printed parts of the cost are now shared out to the exact total rounded (tables.ts wholeCost),
   so the payment rows and the printed total agree to the taka (they could be 2 taka apart).
- Tests changed, each with a dated reason: the benchmark's 15-floor towers (52 × 508 mm × 30.5 m and 54 × 457 mm ×
  33.5 m), the slim towers that no longer fit moved from 14/15 to 16/17 floors, the 12-floor 1×1200 pile raft
  (51 piles), the 16-pile check (the brick the lift walls replace), the assumed pile past the readings (now a
  value by the same method, never for a real report), and the printed 10-floor estimate (6,48,98,410).
- **Still failing:** the benchmark (85.20% against the 86.83% floor), and in the sanity grid only the large towers
  against their own ranges (470: cost under ৳2,400 a sq ft 292, steel 98, bricks under 3 a sq ft 80). Those ranges
  were not changed.

## Final round, part 4: the owner's decisions on the 20 Dec report (2026-12-20)

0. **Safety copy:** the whole working tree as it was before this round is commit 4c1332e on the local branch
   `wip/estimate-2026-12-20` (not pushed, not merged).
1. **Working rule** added to CLAUDE.md: small problems are fixed without stopping; stop and ask only for ranges, the
   benchmark floor, safety factors, engineering defaults, deleting data, a migration on a live database, or a push.
2. **Quantities first; cost is a warning** (rule in CLAUDE.md):
   - In the benchmark (tests/estimate-benchmark.test.ts) and the sanity grid (tests/sanity.test.ts) a per-sq-ft cost
     outside its range is a reported warning. It never fails verify or the 85% rule. The quantity checks (steel,
     cement, bricks, chips) stay strict.
   - The benchmark share counts quantity checks only: **87.20%** (429 of 492). The same state counted with cost was
     85.20%. Cost is reported apart: 95 of 123 inside. The floor is set to 87.20% (the line in "Fifth round" above).
   - verify prints the quantity share, the floor and the cost warnings. Sanity prints the cost-warning count and their
     table after the failures.
3. **Rate versions** (migration 20260101005900_rate_versions.sql, tests/rate-versions.test.ts):
   - What existed: the `rates` table (one row a key, overwritten by set_market_rate, with the audit log), the
     estimator_inputs defaults, and saved estimates that already keep their own inputs (the rates included). The page's
     "Use current rates" button is the on-purpose re-price.
   - New: `public.rate_versions`, append-only (no update or delete). It keeps every value with its price date, who set
     it and when.
   - Triggers on `rates` (value or price date changed) and on the estimator_inputs rate defaults add a version. The
     same value twice is not a new version.
   - The first versions were seeded as 'system'. `rate_history(key)` lists the versions, newest first.
   - New estimates read the latest value as before. A saved estimate keeps its rates until someone re-prices it on
     purpose (tested: cement 600 stays after the market price becomes 640).
   - Not done: a history view in the rates dialog (the data and the function are there).
4. **The typical band's 0% cells, item by item** (no range changed; no take-off bug found):
   - The cells at 0% are 1 floor of every size up to 2,400 sq ft, and 6 to 11 floors of 1,200 to 2,000 sq ft.
   - Normal ranges (selfCheck.ts USUAL): steel 3 to 5 kg/sq ft on footings, 4 to 5.5 on piles; cement 0.35 to 0.55
     bags; chips 0.8 to 1.6 cft.
   - **1 floor:** steel 5.0 to 7.2 (over 5), chips 1.64 to 2.59, cement up to 0.79, bricks over the limit on 600 to
     1,000 sq ft floors.
   - **6 to 11 floors of 1,200 to 2,000 sq ft:** steel 5.37 to 7.0 (over 5.5), chips up to 1.88, cement over 0.55 on
     1,200 sq ft floors.
   - Three representative buildings, kg of steel a sq ft by part. Concrete volumes were checked by hand and match:

| Building | Steel | Beams | Slab | Columns | Piles | Caps | Grade beams | Ground slab | Lift/core | Stairs | Chips | Cement |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1F 1×1500, footings | 5.70 (range 3–5) | 1.48 | 1.05 | 0.87 | — | 0.23 | 1.26 | 0.63 | — | — | 1.90 | 0.57 |
| 6F 1×1500, 40 piles 457 mm × 19.8 m | 6.02 (4–5.5) | 1.48 | 1.05 | 0.88 | 1.35 | 0.30 | 0.21 | 0.11 | 0.38 | 0.10 | 1.63 | 0.52 |
| 10F 2×1000, pile raft 48 × 406 mm × 27.4 m | 5.66 (4–5.5) | 1.41 | 1.05 | 1.09 | 0.95 | 0.46 | 0.12 | 0.06 | 0.27 | 0.08 | 1.51 | 0.49 |

   - Why they are high. These are engineering assumptions, not arithmetic bugs:
     - **The column grid** (piling.ts columnGrid, `Math.ceil(side / 5) + 1`) never lets a span pass 5 m. So a
       1,500 sq ft floor (13.5 × 10.4 m) gets 4 × 4 = 16 columns and 127.6 m of beams a floor. With rounding instead
       of ceil, steel would be: 1F 5.70 → 5.02, 6F 6.02 → 5.68, 10F 5.66 → 5.29.
     - **The secondary-beam factor 1.34** (the reference beam length 200 m over the grid's 149.5 m) is applied to every
       building. Without it: 1F 5.30, 6F 5.57, 10F 5.27. With both changes: 1F 4.69, 6F 5.25, 10F 5.00.
     - **On 1 floor, the whole foundation and ground floor** (grade beams 1.26, ground slab 0.63, caps 0.23) is
       carried by one floor of area. This also gives the high chips (1.90) and cement (0.57).
     - Smaller effects: the beam bars (bottom 0.8%, top 0.6%), the ground slab mesh, and at least 2 piles a column.
   - [DECIDE] the 5 m span limit (ceil) and the 1.34 secondary-beam factor are engineering defaults, so they are
     **not changed**. Both are listed in docs/engineer-checklist.md for the engineer.
5. **Assumed soil below 27.4 m** (design.ts SAMPLE_DEPTH, deepPileNote):
   - The extrapolation is kept. Any estimate on assumed piles longer than the sample readings (27.4 m) shows
     "Approximate, soil report needed below 27.4 m", with the pile length, under the foundation on the page and in
     the PDF.
   - Piles from a real soil report never get the note. A real report is never extended.
6. **Core fields for the engineer** (fields.ts, highRise.ts; migration 20260101006000), all [VERIFY with the engineer],
   defaults unchanged:
   - `coreWallMm`: empty means the BNBC-based rule (200 mm up to 33 m, then 250 / 300 / 350 mm by height).
   - `coreLiftWalls`: yes / no, default yes (concrete walls round the lifts).
   - `coreStairWalls`: automatic / yes / no, default automatic (high-rise buildings only).
   - The bill of quantities names what the core goes round. The separate model in tests/estimate-random follows the
     same fields.
7. **Building-only per sq ft** (tables.ts buildingOnlyPerSqft): the total less the boundary wall and the septic tank,
   over the built-up area. Shown on the page under the full per sq ft, and in the PDF's summary boxes.
8. **Piling switch** (`withPiling`: automatic / yes / no; design.ts pilingSwitch, chooseFoundation; calc.ts
   isLoadBearing; migration 20260101006000):
   - A small load-bearing job (up to 2 floors and 400 sq ft) gets a strip footing and no piles. On 1 floor the
     switch is hidden. On 2 floors it is shown, off by default; "yes" makes it a frame on piles.
   - Without a soil report (or with a report that has no pile values): automatic counts piles when the design needs
     them. "No" leaves them out: the foundation says "foundation not included" (page, PDF and site guide), the total
     is marked incomplete, and the flat shares leave it out. "Yes" asks for piles.
   - When a soil report or a signed design needs piles, they are always counted. The switch is locked, with the
     reason shown under it.
9. **PDF check:** 6 cases in Bangla and English, printed by Edge with the app's print stylesheet. The PDFs and the
   list of checks and fixes are in docs/pdf-check/ (README.md). Fixed:
   - the foundation warning was missing from the print;
   - the quantities table's squeezed first column (it spread over 3 to 4 mostly empty pages in Bangla);
   - blank "In tonnes" cells;
   - a page with only the signatures;
   - beam details and "0 columns" in a load-bearing room's print.
10. **docs/engineer-checklist.md:** every open [VERIFY] and [DECIDE], one line each, with the current value and the
    file.
- **Result (STOPPED, not committed or pushed):** `npm run verify` passes the typecheck, all tests (655 passed, 4
  skipped), the soil PDF test, the benchmark (quantities 429 of 492 = 87.20%, floor 87.20%; cost warning 95 of 123
  inside) and stops at the sanity grid.
  - The grid has 8,576 cases and 178 quantity failures, all in the very-large-tower group:
    - steel 6.07 to 6.66 kg a sq ft (range 4–6): 96 cases of 25 to 40 floors of 4 × 1,250 sq ft;
    - steel 3.99: 2 cases of 20 floors of 4 × 5,000 sq ft;
    - bricks 2.64 to 2.96 a sq ft (range 3–14): 80 cases of 20 to 40 floors of 4 × 5,000 sq ft.
  - Every other group passes. Cost is outside its range in 292 cases, which are now warnings, not failures.
  - Making the grid pass needs the large-tower ranges (sanityRanges.ts) or the engineering defaults (item 4) to
    change, and both are the owner's call.

## Final round, part 5: the owner's decisions on part 4 (2026-12-20)

1. **Large-tower ranges** (src/estimator/sanityRanges.ts `TOWER`, owner approved), each [VERIFY with a quantity
   surveyor]. The normal ranges are not changed.
   - A building with a concrete core of 25 floors or more: steel up to **7.0 kg** a sq ft (was 6). Reason: the core's
     walls (250 to 350 mm, reinforced throughout) add about 0.6 to 1.0 kg a sq ft on a 5,000 sq ft floor. The grid
     gave 6.07 to 6.66 on 25 to 40 floors of 4 × 1,250 sq ft.
   - A floor of 15,000 sq ft or more: steel from **3.5 kg** (was 4) and bricks from **2.0** a sq ft (was 3).
     Reason: a large floor has few walls for its area, and its slabs and beams are spread over more floor. The grid
     gave steel 3.99 and bricks 2.64 to 2.96 on 20 to 40 floors of 4 × 5,000 sq ft.
   - The sanity test passes each tower's floors, floor area and whether it has a concrete core.
2. **The span limit and the secondary-beam factor are engineer's fields** (fields.ts; migration
   20260101006100_column_span_and_beam_factor.sql), both [VERIFY with the engineer]. The defaults keep every result:
   the 6 printed cases and the benchmark come out the same.
   - `maxColumnSpan`: 5 m, ceil rule (piling.ts `spanOf`, `columnGrid`).
   - `secondaryBeamFactor`: empty = the reference plan's 200 m over 149.5 m, about 1.34 (space.ts
     `secondaryBeamFactor`). The field is left empty rather than 1.34, because 1.34 typed in would differ a little
     from the exact ratio (1.3378) and move every beam length.
   - The separate model in tests/estimate-random follows the span.
3. **docs/engineer-checklist.md** now starts with two questions:
   - the span limit and the beam factor, with the measured steel for ceil against round and with or without 1.34
     (1F 5.70 / 5.02 / 5.30 / 4.69; 6F 6.02 / 5.68 / 5.57 / 5.25; 10F 5.66 / 5.29 / 5.27 / 5.00);
   - for 1 and 2 floors on footings: whether a light plinth beam and an unreinforced ground floor are acceptable,
     instead of grade beams (1.26 kg a sq ft) and a reinforced ground slab (0.63 kg).
   No default changed.
4. **Case 1 of the PDF check (one room, 100 sq ft): no bug.**
   - The PDF probe built case 1 without the switches the other cases had, so the boundary wall was off. The README
     wrongly said it was on. With the wall off, the full and the building-only per sq ft are rightly the same
     (৳1,524).
   - The drop from ৳2,32,453 to ৳2,06,450 is ৳26,003, which is roof waterproofing (৳7,553) and the door and window
     (৳18,450). The ৳2,32,453 set-up has finishes and the roof on; the probe had them off. Materials (৳1,55,931) and
     labour (৳38,983) are the same in both.
   - Case 1 was reprinted with the same switches as the others: total ৳5,30,363, ৳3,914 a sq ft, building only
     ৳2,283. The boundary wall round 1 katha is ৳2,01,002. The README is corrected.
5. **Rate history in the rates dialog** (RatesDialog.tsx): every rate has "Price history" with each change: value,
   price date, who set it ("the app's starting rate" for the first values) and when, newest first.
- **Result:** `npm run verify` passed: typecheck; all tests (657 passed, 4 skipped); the soil PDF test; the benchmark
  (quantities 429 of 492 = 87.20%, floor 87.20%; cost warning 95 of 123 inside); the sanity grid (8,576 cases, 0
  failures; 292 cost warnings); the build. One fix on the way: the separate model in tests/estimate-random did not yet
  know that "Include piling cost: yes" makes a small 2-floor job a frame on piles.

## Go-live fix: saving and reopening (2026-12-20)

On a copy of the live data, a new 6-floor estimate (2 × 1200 sq ft, no soil report) could not be saved: `save_estimate`
refuses any value that is not an estimate field, and the page sent the estimator's working values with the fields.
- **Saved:** only the estimate's fields (`valuesToSave` in src/estimator/workOut.ts). The working values left out, found
  in every foundation case: `pileClayShare`, `pileRaft`, `quakePiles`. They are worked out again when the estimate opens.
- **Opened:** the values the app works out itself (`AUTO_KEYS`) start from the defaults again unless a signed design is
  used, and a saved bearing that the soil report itself gives is not the user's own. Before this, the saved working
  values changed the foundation or the total on reopening (deeper footings went to piles; report piles changed).
- **Same everywhere:** the page, the list of estimates and "Copy from an estimate" in construction all work a saved
  estimate out the same way (`reopen`, with `loadWorkContext` for the signed design and the soil report's piles).
- **Message:** a refused value that is not a field shows a plain message in Bangla and English; its name goes to the
  browser log, never on screen.
- **Test:** tests/save-reopen.test.ts saves 11 foundation cases through the real server and opens them with the same
  total; it is also a named step of `npm run verify`.

## Full round, phase 1: bugs found on the live site (2026-12-21, branch full-round)

Tests: tests/phase1-live-bugs.test.ts (items 1 to 12) and tests/save-reopen.test.ts (items 1, 13, 14).

1. Piling "No" never drops the foundation (design.ts chooseFoundation). Piles a building needs (load, floors or soft
   ground) stay counted, the switch is locked with the reason and a warning says "No" was refused. Piles that were
   only chosen fall back to the footings or raft, which are counted. "None" is left only for a building where even
   assumed piles do not fit. Old expectations updated with dated comments (core-fields-and-piling, save-reopen).
2. Strip footing of a 100 sq ft room: the self-check now sees it (selfCheck.ts noFoundation); its quantities were
   already in the totals.
3. Room mode: always 1 room (inputs.ts roomOnly); the flat questions are hidden (fields.ts FLAT_ONLY).
4. Ground floor: flats by default (already so in the code and on live); a 1-floor building cannot be all parking.
5. High-rise: a red warning without a lift from 6 floors (the existing lift rule) and with one stair over 33 m;
   the lift is listed as suggested in the automatic choices. The 33 m core rule is unchanged.
6. Forced items say so: the fire system of a high-rise set to "No" (works.ts forcedNote).
7. Schedule: the phase table shows each phase's working days, start and end from the work-days table (calc.ts spans);
   0-day phases and owner-guide steps are hidden.
8. Payment schedule: the piling stage shows the pile concrete and rod as materials.
9. Floor-wise table: walls and plaster are shared by each floor's own brickwork, so a parking ground floor gets less.
10. FAR above the usual RAJUK limit: a red warning next to the total, on the screen and in the PDF.
11. The interior line names only what is counted; with tiles off the floors are "Plain cement floors", not parking.
12. The disclaimer footer is not on the land applications and customers pages.
13. Saving keeps a totals snapshot (migration 20260101006200_estimate_totals.sql: a nullable estimates.totals and
    set_estimate_totals, which does not bump the revision). On reopening with no changes, a different total shows the
    old and new totals, "Recalculated with current rules/rates".
14. The snapshot records the bearing capacity and its source: report, user or default (workOut.ts bearingSource).
15. Explained in the report: with the live defaults (trial copy) 6 floors 2 x 1200 gives 2,48,95,785 on 5 and on
    10 katha alike (the land works are off by default), so the live 2,31,56,878 came from another input; checked on
    the backup copy in phase 7.

## Full round, phase 2: every foundation source handled, reasons, deep piles (2026-12-21)

Tests: tests/phase2-sources.test.ts.

- design.ts FOUNDATION_SOURCES and unhandledSource (a never check): pilingSwitch, foundationLine (the automatic
  choices' foundation line) and tables.ts costName are switches over every source, so a new source is a type error.
- The substation and the fire system say why they are counted: the user's "Yes", or "Automatic" from 6 floors
  (works.ts basisOf); a high-rise's forced fire system keeps its own note.
- Piles below the sample readings (27.4 m) carry the warning on the page, in the PDF and now in the exported rows
  (tables.ts resultRows); the capacity below is never extended without it.

## Full round, phase 3: one building model (2026-12-21)

Tests: tests/phase3-model.test.ts. Plan and method: docs/building-model-plan.md.

- buildingModel.ts (zod): each value with its source (drawing > soil report > user > default) and the conflicts;
  shown in the Building model card. The estimate's numbers do not change.
- Optional plot length and width (feet), migration 20260101006300_plot_sides_and_sketch.sql; an assumed 1.3 : 1
  rectangle from the area alone.
- soilSketch.ts reads a soil report's location sketch (pdf.js getOperatorList) when a PDF is added; kept in
  soil_reports.plot_sketch. The second sample report's page 30 reads its four written sides and is marked
  "needs confirmation" because of the inner 110'-2" line.
- dxf.ts reads a DXF plan: walls as parallel pairs 100 to 400 mm apart, rooms by polygonize, with reasons.
- New libraries, all MIT: zod, dxf-parser, @turf/polygonize, @turf/helpers. No GPL package in node_modules.

## Full round, phase 4: 2D drawings (2026-12-21)

Tests: tests/phase4-drawing.test.ts.

- drawing.ts builds one display list per sheet (buildPlan 1:100, buildSitePlan 1:200, a larger standard scale only
  when the building does not fit A3), drawn by the screen (components/DrawingSvg.tsx), a vector PDF (pdf-lib) and a
  DXF (@tarikjabiri/dxf, MIT) in drawingOut.ts.
- Standard: cut walls 0.5 mm with grey poché, columns 0.6 mm filled, grid dash-dot with bubbles (A, B, C / 1, 2, 3;
  ক, খ, গ in Bangla), span and overall dimensions, room names and areas, north arrow, scale bar, title block
  "Preliminary, not for construction".
- Counts from the estimate: columns (columnGrid, none for load-bearing walls), stairs, lifts (calc.ts volumes.lifts),
  flats, floor area. The rooms inside a flat are schematic [VERIFY with the architect]; a tall building's core is
  stacked (lifts behind the stairs) when side by side it would take over a third of the length.
- The PDF and DXF are in English: pdf-lib's standard font has no Bangla letters (and cannot shape them). The screen
  shows the drawing in the chosen language.

## Full round, phase 5: bill of quantities (2026-12-21)

Tests: tests/phase5-bill.test.ts.

- estimator/bill.ts billOfQuantities: numbered items (1.1, 1.2 …) with description, unit, quantity, rate and amount,
  a section a floor (the foundation, each floor, the roof parapet, the other work) with subtotals and a grand total
  equal to the estimate's total. The materials are boq.ts materialsByPart, shared by floor as reportParts.ts floorBoq
  does; the labour is each task's percentage from calc.ts; the boring and the other work are calc.ts's own rows. What
  the parts leave out (whole bags and bricks, and its labour) is its own item, so the bill adds up to the taka.
- Each item has a measurement sheet (number × length × breadth × depth for the whole building, a balancing line where
  the estimate's quantity differs, and the floor's share), the waste included in taka and %, and materials and labour
  (blank for work priced as finished work).
- PWD_SOR is the PWD schedule of rates code list, empty on purpose [VERIFY: the owner or engineer fills it in].
- Version compare: the saved versions come from the audit log (admin only; each update keeps the changed fields), each
  worked out again with today's rules and its own saved values and rates; items compared by a key that does not depend
  on the numbering. No migration.
- estimator/billExcel.ts: the Excel file (ExcelJS, MIT, loaded only when asked) with formulas: amount = quantity × rate,
  each quantity linked to its measurement sheet cell, SUM subtotals and the grand total. Rates are unchanged.

## Full round, phase 6: checks on a trial copy of the live data (2026-12-21)

Build af493d2 on a copy of the live data (port 5197), the copy's own defaults and rates, no soil report. Each case was
saved, reopened (same total), and its bill of quantities total equals the estimate total.

| Case | Total | Per sq ft | Built area | Foundation | Piles | Self-check | Months |
|---|---|---|---|---|---|---|---|
| a) 1 room 100 sq ft, 1 floor | ৳2,10,638 | ৳1,555 | 135 sq ft | brick strip footing | 0 | 3/5 (steel low, bricks high) | 1 |
| b) 2F 2×1200, 5 katha | ৳66,83,748 | ৳1,392 | 4,800 sq ft | footings | 0 | 5/5 | 5 |
| c) 6F 2×1200, 10 katha | ৳2,48,95,785 | ৳1,729 | 14,400 sq ft | assumed piles, pile caps | 52 × 457 mm × 24.4 m | 7/8 (quake high) | 7 |
| d) 20F 2×1200, 10 katha, piling automatic | ৳9,79,54,579 | ৳2,041 | 48,000 sq ft | assumed piles, pile raft | 99 × 508 mm × 33.5 m | 7/8 (steel high) | 22 |
| e) as d, piling "No" | ৳9,79,54,579 | ৳2,041 | 48,000 sq ft | as d: piles are needed, so they stay counted, with the warning | 99 | 7/8 | 22 |

For c: the report PDF (Bangla and English) and the drawings PDF are in docs/pdf-check (not committed), and the Excel
bill was opened. The compare of version 1 (6 floors) and version 2 (7 floors) showed every changed item; the totals
moved from ৳2,48,95,785 to ৳2,90,91,197.
