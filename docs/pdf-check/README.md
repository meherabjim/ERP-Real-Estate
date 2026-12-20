# PDF check, 20 Dec 2026

The printed estimate (src/components/EstimateReport.tsx) for 6 cases, in Bangla (`-bn.pdf`) and English (`-en.pdf`).
No soil report in any case, the usual defaults, with finishes, electrical, water and the boundary wall on. The rates
are the built-in defaults, so the money figures are examples. Quantities are the main output.

How they were made: each case was built the way the estimate page builds it (fitSpace, then chooseFoundation). The
screen's results panel and the printed report were both rendered from it. The report was printed to A4 by Edge with
the app's own print stylesheet and Bangla font. This check is not part of `npm run verify`.

The PDFs are kept in this folder on the machine that made them, not in git: their binary data happens to contain a
digit string the repository's privacy check forbids.

| Case | Foundation | Total (৳) | Per sq ft | Building only, per sq ft | Pages bn / en |
|---|---|---:|---:|---:|---|
| 1. One room, 100 sq ft (on 1 katha) | Brick strip footing (load-bearing walls) | 5,30,363 | 3,914 | 2,283 | 8 / 8 |
| 2. House, 2 floors, 1 × 1,000 sq ft | Footings | 53,69,528 | 2,685 | 2,480 | 8 / 8 |
| 3. 6 floors, 2 × 1,200 sq ft | Assumed piles | 4,17,08,415 | 2,896 | 2,846 | 10 / 9 |
| 4. 10 floors, 2 × 1,500 sq ft | Assumed piles | 7,35,73,714 | 2,452 | 2,421 | 10 / 9 |
| 5. 14 floors, 1 × 1,200 sq ft, earthquake piles on | Assumed piles under a pile raft | 6,71,15,350 | 3,995 | 3,953 | 10 / 10 |
| 6. 20 floors, 4 × 2,500 sq ft | Assumed piles, longer than the sample readings | 40,60,82,602 | 2,030 | 2,017 | 8 / 8 |

**Case 1, corrected on 20 Dec 2026.** The first print of case 1 was made without the switches the other cases have
(boundary wall, finishes, electrical, water), so its full and building-only per sq ft were the same (৳1,524) and the
total was ৳2,06,450. That was the probe's set-up, not an app bug. It is now printed with the same switches as the
others. The ৳2,06,450 was also ৳26,003 below the room's hand-price figure of ৳2,32,453: that figure has roof
waterproofing (৳7,553) and the door and window (৳18,450), which are counted only when finishes are on. Materials
(৳1,55,931) and labour (৳38,983) were the same in both. The boundary wall round 1 katha is ৳2,01,002, more than the
room itself, which is why the full per sq ft (৳3,914) is far above the building-only one (৳2,283).

## What was checked in every case, in both languages

- **The numbers match the screen.** The total, the cost per sq ft and the building-only cost per sq ft appear in
  both the results panel and the print, with the same figures.
- **The parts add up to the total.** Materials + labour + piling work + other work = total, to the taka. The payment
  rows add up to the total, to the taka.
- **No bad values.** No "NaN", "undefined", "null", "Infinity" or "[object" anywhere in the text.
- **No blank fields.** The only empty cells left are the spacer cells in "Total" rows.
- **Bangla renders.** The Bengali font loads; the Bangla print has no English words.
- **Page breaks.** No table is wider than the page. Headings stay with their sections. The disclaimer and the
  signatures print together.
- **Warnings appear.** On assumed soil, the "approximate, soil report needed" line appears, and so does the foundation
  warning. Case 6 also shows "Approximate, soil report needed below 27.4 m". Ranges that are outside the usual
  appear in "How this was checked".

## What was fixed

1. **The foundation warning was missing from the print.** It was shown on the screen only. Examples: assumed piles,
   the closest pile raft, piling cost switched off, a strip footing check. It is now printed under the reason for
   the foundation (prop `warn`, `data-foundation-warn`).
2. **The quantities table's first column was squeezed.** In Bangla its column headings are longer, so the "Part"
   column shrank to one word a line. In cases 3–5 this spread one table over 3–4 mostly empty pages. The column now
   has a minimum width (MaterialsByPart.tsx). The Bangla 6-floor print went from 13 to 10 pages, and the English
   prints lost 1–2 pages.
3. **Blank "In tonnes" cells.** Cement, sand, chips and bricks had a blank "In tonnes" cell in "Rod by size and the
   main materials". It now shows "—".
4. **A page with only the signatures.** In the one-room print the signature boxes fell onto a page of their own. The
   disclaimer and the signatures now stay together.
5. **The one-room print described beams that do not exist.**
   - The site guide gave beam bar details for load-bearing walls. The beam part is now left out, the slab's top bars
     go "over the walls", and the formwork line has no columns or beams.
   - The Structure table printed "0 a floor, 300 × 300 mm" for columns. It now says "None: load-bearing brick walls",
     and "None: an RCC band on the walls" for beams.
