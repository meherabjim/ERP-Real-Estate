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

Benchmark floor: 86.18%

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
