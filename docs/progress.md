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
