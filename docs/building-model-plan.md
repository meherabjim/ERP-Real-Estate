# Building model plan (full round, phase 3, 2026-12-21)

## What it is

One description of the building, `src/estimator/buildingModel.ts`, checked with zod (MIT). Every value carries its
source, and where sources disagree the model keeps the trusted one and lists the conflict:

| Order | Source | Gives |
| --- | --- | --- |
| 1 | Architect's drawing (DXF, `src/estimator/dxf.ts`) | floor area, wall length, rooms |
| 2 | Soil report (`src/soil/soilSketch.ts`, and the report's SPT) | plot outline and area, bearing capacity |
| 3 | User input (the estimate's fields) | floors, flats, flat area, plot area, plot length and width, stairs, lift |
| 4 | Default (the configured start values, or worked out) | everything not given above; an assumed plot rectangle |

A conflict is two sources more than 3% apart (or a different yes/no). Defaults never raise a conflict. The page shows
the model in the "Building model" card (`src/pages/estimate/ModelCard.tsx`) with a source chip per value and the
conflicts in red.

**The estimate's numbers do not come from the model.** The calculation still works from the inputs as before; the
model feeds the 2D drawing (phase 4) and shows where each value came from. Moving the calculation onto the model is
a later step and needs the engineer's agreement, because a drawing's wall length would change quantities.

## Plot sides

Two optional fields, `plotLength` and `plotWidth` in feet (migration 6300). With only the area, the model assumes a
rectangle 1.3 times as long as wide (the same aspect as the building's column grid, `piling.ts GRID.aspect`) and says
so. Both fields together that disagree with the area show a conflict. They change no cost.

## The soil report's location sketch

Read with pdf.js `getOperatorList` when a PDF report is added (`pdfText.ts pdfSketch`), and kept in
`soil_reports.plot_sketch` (migration 6300, function `set_soil_plot`). Steps:

1. The page with "Location sketch", "Site plan", "Key plan" or "Not to scale" and at least 3 written lengths.
2. The page's paths, with the current transform: thin filled shapes become centre lines; round shapes (curves, or
   many points at one distance) are borehole marks.
3. Each written length (92'-4", 30'-10", or metres) goes to the nearest line beside it. Lines ending at a borehole
   are borehole distances, not plot sides.
4. The lines with written lengths are split where they meet; loose ends are dropped; the outer boundary is walked.
5. "Not to scale": the sides take their written lengths and only their direction from the drawing. The outline is
   closed by the Bowditch rule (misclosure spread by length), and the area worked out from it. A misclosure over 5%
   of the perimeter (2% for a sketch drawn to scale) is reported.
6. A side without a written length takes its drawn length at the scale of the others, and the plot needs confirming.
7. A line with a written length inside the outline divides the plot: the area is unclear, so the plot is marked
   "needs confirmation".

Example, the second sample report's page 30: sides 120'-3", 92'-4" + 30'-10", 105'-0", 27'-2" + 90'-10"; the
inner 110'-2" line divides the plot; whole outline about 13,540 sq ft (18.8 katha); needs confirmation
(`tests/phase3-model.test.ts`). The other sample report's sketch (page 27) gives no closed outline of written lengths, so
nothing is read (null), and the model keeps the user's values.

Reports added before this round have no reading (null).

## DXF plans

Read in the browser with dxf-parser (MIT) and @turf/polygonize (MIT) when the user picks a file in the Building model
card; kept only while the page is open.

- Units from `$INSUNITS` (mm, cm, m, inches, feet); without it millimetres are assumed and said so.
- Walls: parallel line pairs 100 to 400 mm apart that run beside each other for at least half the shorter line; the
  wall is the centre line, as thick as the gap.
- Rooms: wall centre lines joined at their ends (within three quarters of the thickest wall), cut where they cross,
  polygonized; faces of at least 1.5 m², named by a TEXT or MTEXT inside.
- Floor area: the faces plus half the outer wall along the outer edge.
- Fallback with a reason: not a DXF file, no lines, no wall pairs (walls drawn as single lines), no closed rooms.

## Not done here, and why

- GPL/AGPL readers (dxf-json, libredwg-web, PyMuPDF) and CubiCasa5K are not used (licence). DWG files are not read:
  only DXF.
- No cloud service or paid API is used; everything runs in the browser or the server.
- The drawing is not saved with the estimate. Saving it needs a table for files of plans [owner's decision].
