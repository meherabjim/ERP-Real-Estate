# Design check: screenshots and totals (combined round, 21 Dec 2026)

Taken on the trial copy (port 5197), Bangla, 1440 px wide. Each case has the four building-view tabs
(`-plot`, `-plan`, `-3d`, `-section`), the parking floor where there is one (`-parking`), the total card (`-totals`)
and a `.json` with the summary line, the plan checks and the total. The 20-floor parking PDF here is still the design
round's print; this round's print (light header with a navy line, the status words with icons, nothing under 9 pt,
the switches that were on and off) is kept outside the repository with the DXF.

The two soil-report cases use the anonymised copy of report A. Its sketch gives about 18.8 katha while 10 katha is
entered, so the plot tab draws the sketch and warns; the estimate keeps counting with the 10 katha entered.

## Totals: the design round and now

New estimates now start with the owner's switch defaults (count only what is selected): piling off, doors and
windows on, DPC on, and electrical work, water lines and paint on for flats of 2 floors or more (off for rooms and one
floor). Lintels over every opening are always counted. The design round's new estimates were the structure only.

| Case | Inputs | Design round | Now | Foundation now |
| --- | --- | ---: | ---: | --- |
| room-100sqft | one room, 100 sq ft, 1 katha | 2,10,638 | 2,25,308 | load-bearing walls |
| f2-5katha | 2 floors, 5 katha, other values default | 76,91,430 | 1,07,69,458 | footings |
| f6-2x1200-10katha | 6 floors, 2 flats of 1,200 sq ft, 10 katha | 2,48,95,785 | 2,81,07,932 | raft, soil test recommended |
| the same, piling "Automatic" (`-pilingauto`) | | | 3,33,70,000 | assumed piles (52) |
| f20-2x1200-parking-10katha | 20 floors, 2 × 1,200, parking below, 10 katha | 9,72,72,857 | 10,17,54,748 | raft, flagged red: piles likely needed, not in the total |
| the same, piling "Automatic" (`-pilingauto`) | | | 12,41,11,722 | assumed piles (98) |
| f20-soil-loadtest-no | the same with report A, no load test | 11,85,74,408 | 14,78,22,866 | report A piles (332), do not fit: needs engineer review |
| f20-soil-loadtest-yes | the same with report A, load test | 8,77,90,965 | 12,58,84,657 | report A piles (173), do not fit: needs engineer review |

What each change adds, worked out in code at the admin's default rates (the trial's rates are a little different):

| Case | Lintels | DPC | Doors and windows | Electrical, water, paint |
| --- | ---: | ---: | ---: | ---: |
| room-100sqft | in the structure | 2,144 | 23,850 | off (a room) |
| f2-5katha | about 0.4% | 17,432 | 5,77,200 | 24,06,561 |
| f6 (piling "Automatic") | not split out | 16,279 | 17,31,600 | 64,69,962 |
| f20 parking (piling "Automatic") | not split out | 478 | 55,03,400 | 2,05,17,193 |

A soil report forces piling on (the switch is locked) only when it actually says piles are needed: when it gives pile
values. A report without pile values, or no report, never forces it: the switch stays the user's choice, off by
default; with it off, the footings or raft the ground carries are counted, and a building too heavy even for a raft
gets a raft, flagged, with no pile cost and the reason shown (owner, 21 Dec 2026).

## Report A, 20 floors: why the piles went from 99 to 173 with a load test

Same building in every step; today's load on the foundation is 75,523 kN. The lintels, the shared core and the other
load changes do not move the count: on the design round's rule today's code still gives 99.

1. Design round, 99 piles of 508 mm × 18.3 m. The planned load test was credited twice: it lifted report A's own rule
   (piles not load tested carry half their value) and also brought the safety factor down from 3 to 2. One pile was
   counted at 523 kN × 3 / 2 = 784.5 kN, so about 96 piles plus rounding under the columns: 99.
2. Combined round 1 (commit 4a0acea, the owner's phase 1: "apply it once"), 154 piles. The test now only lifts the
   half-value rule; the factor stays 3. At 508 mm the piles no longer fit, so the cheapest size that does is 406 mm ×
   27.4 m at 514.9 kN a pile (from the SPT readings, borehole BH-6, factor 3), under one pile raft: 126 piles for the
   load and 28 earthquake piles = 154, where 154 fit at 3 widths apart. Without a test, half of 514.9 = 257.45 kN: 295.
3. This round, 173 piles: a bug, fixed. The report's piles were planned on the default soil bearing (100 kN/m²), not
   the report's own at footing level (24 kN/m², soft top soil). Under a pile raft the soil carries half its bearing
   over the raft (244.7 m²): 0.5 × 244.7 × 24 = 2,937 kN, not 12,237 kN. The piles carry 72,586 kN / 514.9 = 141,
   145 at the group factor (0.976), plus 28 earthquake piles: 173, where only 154 fit. So with a load test too no
   layout fits: the closest is counted and the total needs the engineer's review. Without a test: 332 (ratio 1.92).
   Test: tests/design-soil.test.ts (report A; on the default bearing the same building gives the old 154).

## The self-check ranges are admin defaults

The usual ranges a sq ft are now fields the admin sets (section "Usual ranges for the self-check"): frame steel on
piles up to 5.6 kg (was 5.5), without piles up to 5 kg, cement up to 0.56 bag (was 0.55); a small load-bearing job
steel 0.8 to 4.1 kg (was 4), cement 0.3 to 0.9 bag, bricks 8 to 40, chips 0.4 to 2.5 cft. The benchmark floor stays
87.20%; the benchmark gives 87.40%.

## f2-5katha: the doors and windows (৳5,77,200)

2 flats a floor × 2 floors = 4 flats, each 3 bedrooms, 3 washrooms, 1 kitchen and 2 balconies (the defaults). The code
keeps the area of each opening (calc.ts OPENING_SIZES); the sizes are the usual ones that give those areas.

| Opening | Size (m) | Area (m²) | A flat | 4 flats | m² in all |
| --- | --- | ---: | ---: | ---: | ---: |
| Main door | 0.9 × 2.1 | 1.89 | 1 | 4 | 7.56 |
| Bedroom door | 0.8 × 2.1 | 1.68 | 3 | 12 | 20.16 |
| Washroom door | 0.7 × 2.1 | 1.47 | 3 | 12 | 17.64 |
| Kitchen door | 0.8 × 2.1 | 1.68 | 1 | 4 | 6.72 |
| Balcony door | 0.9 × 2.1 | 1.89 | 2 | 8 | 15.12 |
| Bedroom window | 1.5 × 1.2 | 1.80 | 3 | 12 | 21.60 |
| Living and dining windows | 4.50 m² together | 4.50 | 1 set | 4 sets | 18.00 |
| Kitchen window | 0.9 × 1.2 | 1.08 | 1 | 4 | 4.32 |
| Washroom ventilator | 0.6 × 0.6 | 0.36 | 3 | 12 | 4.32 |
| Total | | | 28.86 m² | | 115.44 |

115.44 m² × ৳5,000 a m² (the example rate "Doors and windows", with frames and fitting) = ৳5,77,200.

The building view, the plan generator, the PDF and the DXF do not change any number.
