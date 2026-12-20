# Engineer checklist

Every open [VERIFY] and [DECIDE] in docs/progress.md as of 20 Dec 2026. Each line gives the current value and where
it is set. Closed items are left out: the owner has decided them since (the lift default, the room's inside area,
deeper footings, the typical band, the tower core, the core's start height, a pile raft cheaper than caps).

Who checks: **E** structural engineer, **Q** quantity surveyor, **C** contractor, **A** architect, **O** owner.

## First: two questions for the engineer (owner, 20 Dec 2026)

**A. The column span limit and the secondary-beam factor.** They are the main reason 1-floor buildings, and 6 to 11
floors of 1,200 to 2,000 sq ft, come out above the usual steel range. Both are now engineer's fields. Their defaults
keep today's results; please check them:
- `maxColumnSpan`: 5 m. The grid adds column lines until no span is longer (ceil). File: src/estimator/piling.ts
  `spanOf`, `columnGrid`.
- `secondaryBeamFactor`: empty = about 1.34 (the reference plan's 200 m of beams over its grid's 149.5 m). File:
  src/estimator/space.ts `secondaryBeamFactor`.

Measured steel (kg a sq ft, no soil report):

| Building | Today (ceil, × 1.34) | Rounded grid, × 1.34 | Ceil, no factor (1.0) | Rounded grid, no factor | Usual range |
|---|---:|---:|---:|---:|---|
| 1 floor, 1 × 1,500 sq ft, footings | 5.70 | 5.02 | 5.30 | 4.69 | 3–5 |
| 6 floors, 1 × 1,500 sq ft, piles | 6.02 | 5.68 | 5.57 | 5.25 | 4–5.5 |
| 10 floors, 2 × 1,000 sq ft, pile raft | 5.66 | 5.29 | 5.27 | 5.00 | 4–5.5 |

("Rounded grid" means `Math.round` instead of `Math.ceil` for the column lines. A span limit of about 6 m gives a
similar grid on these floors.)

**B. The ground floor of 1-floor buildings on footings.** A 1-floor building carries the whole foundation on one
floor. Of its 5.70 kg of steel a sq ft, 1.26 kg are grade beams and 0.63 kg are the reinforced ground slab. The
question: for 1 and 2 floors, is a light plinth beam and an unreinforced ground floor (brick soling and plain
concrete, as the load-bearing room already has) acceptable? Files: src/estimator/bars.ts (grade beams,
`groundSlabSteel`), src/estimator/calc.ts (`CC_FLOOR`).

These defaults are **not changed** until the engineer answers.

## Structure and loads

| # | Item | Current value | File | Who |
|---|---|---|---|---|
| 1 | [VERIFY] Column grid span limit (question A above) | `maxColumnSpan` 5 m, ceil | src/estimator/piling.ts `spanOf`, `columnGrid`; fields.ts | E |
| 2 | [VERIFY] Secondary beams on every floor (question A above) | `secondaryBeamFactor` empty = about 1.34 | src/estimator/space.ts `secondaryBeamFactor`; fields.ts | E |
| 3 | [VERIFY] Concrete core wall thickness | empty = 200 mm up to 33 m; 250 mm to 60 m, 300 mm to 90 m, 350 mm above; engineer's field `coreWallMm` | src/estimator/highRise.ts `HIGH_RISE.core`, `coreWallThickness`; fields.ts | E |
| 4 | [VERIFY] Which shafts are concrete | lifts: yes (`coreLiftWalls`); stairs: automatic = high-rise only (`coreStairWalls`) | src/estimator/highRise.ts `concreteLiftWalls`, `concreteStairs`; fields.ts | E |
| 5 | [VERIFY] Lifts in a building | 1 for every 40 homes and every 7,500 m² of floor; at least 2 in a high-rise (one is the fire lift) | src/estimator/highRise.ts `HIGH_RISE` | E, lift supplier |
| 6 | [VERIFY] High-rise steel mark | over 7 kg a sq ft, the estimate is marked for the engineer | src/estimator/selfCheck.ts `CORE_STEEL_VERIFY` | E |
| 7 | [VERIFY] Roof live load | 1.5 kN/m² over the footprint, counted once (the floors' area has no roof) | src/estimator/loads.ts, design.ts | E |
| 8 | [VERIFY] Roof water tank load | empty `waterTankLoad` = 10 kN a home | src/estimator/design.ts `TANK` | E |
| 9 | [DECIDE] Two results to look at | the 2-floor house's steel is about 5.06 kg a sq ft on combined footings (range 3–5, marked KNOWN ISSUE in a test); the slim 14-floor tower with earthquake piles is on a pile raft | tests/estimate-benchmark.test.ts; docs/progress.md, fifth round | E |
| 10 | [DECIDE with the engineer] Raft share or outer wall for small houses | separate footings give way at 50% of the ground (`RAFT.share`); outer wall 250 mm | src/estimator/piling.ts; fields.ts `outerWallThickness` | E |
| 11 | [VERIFY] Outer wall default | 250 mm | src/estimator/fields.ts `outerWallThickness` | E, A |

## Foundation and soil

| # | Item | Current value | File | Who |
|---|---|---|---|---|
| 12 | [DECIDE] [VERIFY] Longest assumed pile; readings below the sample reports | 36.6 m (120 ft); below 27.4 m the last reading is taken to go on, and the estimate says "Approximate, soil report needed below 27.4 m" | src/estimator/design.ts `ASSUMED_LONGEST`, `SAMPLE_DEPTH`, `deepPileNote`; assumedSoil.ts | E |
| 13 | [VERIFY] Closest pile raft when nothing fits | counted and marked, never no foundation (owner, 18 Dec) | src/estimator/design.ts `chooseFoundation` | E |
| 14 | [VERIFY] Pile group efficiency | Converse-Labarre, 3 widths apart (2 piles 0.90, 4 piles 0.80, 9 piles 0.73), on the clay share only | src/estimator/piling.ts `groupFactor` | E |
| 15 | [VERIFY] Pile tip into the bearing layer | 1.5 m into the first layer of N ≥ 30 | src/soil/design.ts `BEARING_LAYER` | E |
| 16 | [VERIFY] Clay strength test against the SPT | the lower bearing is used (UCS factor 5.14 / 2 / 3) | src/soil/design.ts `UCS_FACTOR` | E |
| 17 | [DECIDE] Raft pressure | the raft's own weight counted in full (gross pressure; the soil dug out is not taken off) | src/estimator/piling.ts (raft pressure) | E |
| 18 | [DECIDE] Combined footings against a raft | the cheaper by concrete and steel (steel at 100 kg a m³), not by the rates | src/estimator/piling.ts | E |
| 19 | [DECIDE] Strip footing the soil cannot carry | stays in the cost, with a warning naming deeper, wider, new sand or short piles | src/estimator/design.ts `stripWarn` | E |
| 20 | [VERIFY] Small-job limits (load-bearing walls, no piles) | up to 2 floors and 400 sq ft; on 2 floors piles are an option, off by default | src/estimator/calc.ts `SMALL_JOB`, `isLoadBearing`; design.ts `pilingSwitch` | E |
| 21 | [VERIFY] Strip footing and band | 0.9 m deep, brick 0.6 m high and twice the wall wide, lean concrete 150 mm wider; band 150 mm, 4 bars of 10 mm (4.3 kg/m); one band a floor, no plinth band or DPC | src/estimator/calc.ts `STRIP` | E |
| 22 | [DECIDE] Ground floor of a load-bearing room | 125 mm slab with bars (not plain concrete) | src/estimator/calc.ts | E |
| 23 | [VERIFY] Soil report reader's outlier limit | more than the larger of 10 and the other holes' middle value; N above 50 | src/soil/validate.ts `OUTLIER` | E |
| 24 | [DECIDE] Soil report reader | first profile that finds pages is kept; a row with no soil word is left out and flagged; an unstated depth unit is read in metres and an unstated pile unit in short tons, with a flag | src/soil/profiles.ts, parse.ts | O |

## Quantities, ranges and rates

| # | Item | Current value | File | Who |
|---|---|---|---|---|
| 25 | [DECIDE] [VERIFY] Brick range | wall bricks 6 to a limit that follows the outer wall (11 at 127 mm, 14 at 250 mm) | src/estimator/selfCheck.ts `brickLimit`, `USUAL` | Q |
| 26 | [VERIFY] Ranges for tiny rooms and very large towers | tiny: steel 1–4, cement 0.35–0.8, bricks 20–45, cost ৳1,800–4,500; large: steel 4–6, cement 0.28–0.55, bricks 3–14, cost ৳2,400–3,200 (cost is a warning only); approved 20 Dec: steel up to 7.0 with a concrete core at 25+ floors, steel from 3.5 and bricks from 2.0 on floors of 15,000 sq ft or more | src/estimator/sanityRanges.ts `TOWER` | Q |
| 27 | [VERIFY] One room's door and window | one door and one bedroom-size window | src/estimator/calc.ts | A |
| 28 | [VERIFY] Wiring | an average rate a sq ft (৳150), no price a point | src/estimator/fields.ts `rateElectrical` | C |
| 29 | [DECIDE] Time | finishing after the structure is 41 working days; 10 floors take about 341 working days; check against real projects | src/estimator/calc.ts (labour), reportParts.ts | C |
