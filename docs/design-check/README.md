# Design round: screenshots and totals (20 Dec 2026)

Taken on the trial copy (port 5197), Bangla, 1440 px wide. Each case has the four building-view tabs
(`-plot`, `-plan`, `-3d`, `-section`), the parking floor where there is one (`-parking`), the total card (`-totals`)
and a `.json` with the summary line, the plan checks and the total. The 20-floor parking case also has the PDF as the button
downloads it (its DXF is kept outside the repository).

The two soil-report cases use the anonymised copy of report A. Its sketch gives about 18.8 katha while 10 katha is
entered, so the plot tab draws the sketch and warns; the estimate keeps counting with the 10 katha entered.

## Totals: before this round (f8af0d8, the live build) and now

| Case | Inputs | Before | Now | Changed by |
| --- | --- | ---: | ---: | --- |
| room-100sqft | one room, 100 sq ft, 1 katha | 2,10,638 | 2,10,638 | none |
| f2-5katha | 2 floors, 5 katha, other values default | 76,91,430 | 76,91,430 | none |
| f6-2x1200-10katha | 6 floors, 2 flats of 1,200 sq ft, 10 katha | 2,48,95,785 | 2,48,95,785 | none |
| f20-2x1200-parking-10katha | 20 floors, 2 × 1,200, parking below, 10 katha | 9,72,72,857 | 9,72,72,857 | none |
| f20-soil-loadtest-no | the same with report A, no load test | 9,58,08,824 | 11,85,74,408 | 4B |
| f20-soil-loadtest-yes | the same with report A, load test | 8,77,90,965 | 8,77,90,965 | none |

4B: report A says piles not load-tested may carry only half the capacity in its tables. Without a load test the
estimate now counts with that half, so it needs 398 piles instead of 99 with the load test, and the page suggests
the load test. With a load test the number is the same as before.

6.2 (rod per floor by column size) changes only the split of rod between floors, not these totals.

The building view, the plan generator, the PDF and the DXF do not change any number. The plan's wall length goes into
the estimate only when "Use this plan's walls" is pressed or an architect's DXF is read.
