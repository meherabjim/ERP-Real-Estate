# Estimate improvement plan: progress

Work on the local branch `estimate-improvements`. Nothing is pushed or deployed, and no migration is run on the live
database. Each step ends with the full test suite and one local commit. Items waiting for the owner are marked [DECIDE].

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
