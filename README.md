# Real Estate ERP

A website for one real estate company, in Bangla and English. It runs on the company's own computer and keeps everything in one database there.

**One admin** runs everything and logs in with their own email and password. There is no admin button on the login page. **Anyone else can create a user account** on the login page. A user can apply to sell land, invest in a project, buy a flat or rent one, all from the user dashboard.

## What it does

- **Land applications:** each application goes through its stages (documents, site visit, decision), with the papers, notes and a history of every step.
- **Projects:** each project has its photo, place, work progress and start and end dates.
- **Construction:** one **Add an entry** button records purchases, material use, work done and payments. The app shows stock with its value, contractor bills and purchase requests, and makes monthly and final reports. Only the admin does this work.
- **Building estimate:** works out materials and cost from the floors, flat size, rooms, structure and rates.
  - Buttons show the cost of the **whole building**, **one floor**, **one flat**, or **floors added on top of a built building**. Each shows what every material needs.
  - Rooms must fit in the flat. A bedroom needs at least 9.5 m² and a kitchen at least 4 m² (BNBC 2012, Part 3). With more rooms than fit, the estimate is refused.
  - The door and window area is worked out from the rooms, and can be typed in instead.
  - Waste (5%) and labour (15%) are set under **Percentage settings** for new estimates, and with **Change** in each estimate.
  - The estimate is checked against the soil report and the piles. Warnings say what is missing and who must give it.
  - It prints as a PDF report of 3 pages. With one floor, one flat or added floors chosen, the PDF starts with that cost.
- **Soil reports:** boreholes, lab tests and pile capacities are checked for mistakes and missing data. An uploaded report PDF is read page by page: the SPT tables, the bored and precast pile tables, the boring logs (depth, water level, layers) and the conclusion. The admin sees what was found before it is saved.
- **Flats and rent:** flats and shops for sale or rent, applications, agreements and rent.
- **Payments:** dues, cash payments, receipts and statements.
- **User dashboard:** each user's own page: applications to sell land, investing, buying or renting a flat, payments due and estimates. The admin can open the same page to see it as a user does, without changing anything.
- **Reports and audit log:** money collected and spent by month, and a readable log of every change.

Estimates are approximate. A licensed structural engineer must check them, and RAJUK approval is needed before construction.

## Run it

You need Node.js 22.12 or newer.

```bash
npm install
npm start          # checks and builds everything, then runs the website
npm run serve      # runs it again without building
```

The website opens at **http://localhost:5175**. The port is set in `server.env` (`PORT=5175`).

The server must keep running while the website is used. Closing it stops the website, and nothing is lost.

### The encryption key

Phone numbers, NIDs and bank details are encrypted. The key comes from the Windows environment variable **`ERP_ENCRYPTION_KEY`**. Without the right key the server does not start, and nothing is changed. The server log says where the key came from, and never shows it.

**Keep a safe copy of the key somewhere else. If it is lost, those details can never be read again.**

## The data

Everything is in the **`erp-data`** folder next to `erp`.

| Folder or file | What it is |
|---|---|
| `database/` | All records and uploaded files |
| `backups/` | One backup a day while the server runs. The newest 14 are kept |
| `encryption.key` | An older copy of the key, used only when the environment variable is not set |

- **Never put `erp-data` in Git, delete it, or open it in another program while the server runs.**
- The backups are on the same disk. Copy one to another drive regularly.
- **To put a backup back:** stop the server, then run `npm run restore -- erp-2026-12-31.tar.gz` with the backup's name. The current database is kept under another name, so nothing is lost.
- **To add another admin:** stop the server, put `{"email": "...", "name": "Bangla name", "name_en": "English name"}` in `new-admin.json`, run `npm run add-admin -- new-admin.json`, then delete the file. Only one admin can be active at a time.

## Settings

These go in `server.env` in the `erp` folder. It is never put in Git.

| Setting | What it does |
|---|---|
| `PORT` | The website's port. Here: 5175 |
| `DATA_DIR` | Another data folder. Default: `../erp-data` |
| `ERP_ADMIN_ONLY=true` | Closes sign-up, so only the admin can use the website |
| `ERP_REQUIRE_ENV_KEY=true` | Refuses to save personal details unless the key comes from the environment variable |
| `SMS_API_URL`, `SMS_API_KEY`, `EMAIL_API_URL`, `EMAIL_API_KEY` | Sends SMS and email. Until they are set, messages wait in a queue |

The website works only on this computer. To let other computers use it, it needs https: put an https proxy in front and set `HTTPS=true`, `TRUST_PROXY=true` and `ALLOWED_HOSTS`. The server refuses to open to the network without https.

## Changing the database

The database tables are made by the files in `supabase/migrations`, in order. **The real database has used all of them, so never change an existing file.** Add a new one with the next number instead, and try it on a copy of the data first (`tests/manual/upgrade-check.test.ts`).

## Tests

```bash
npm run typecheck              # checks the code
npm test                       # unit tests
npm run test:browser           # every browser test (uses Microsoft Edge)
npm run test:browser -- estimate user   # only some of them
```

The browser tests make their own build and empty data in a temporary folder, on other ports. **They never touch `erp-data` or port 5175.** With low memory, run unit tests with `--maxWorkers=2`.

| Browser test | What it checks |
|---|---|
| `estimate` | Estimates, the part costs, room limits, percentages and the PDF |
| `user` | The user dashboard and login |
| `approvals` | Purchase requests, bills and the first steps on the admin page |
| `build` | Construction records, corrections, closed months and reports |
| `server` | Logging in, sessions and security |
| `erp`, `market` | Land applications, payments and offers, in the browser-only test version |
| `view` | The two soil report PDFs. Needs `SOIL_PDFS` set to their folder (the unit test `tests/soil-pdf.test.ts` uses it too) |

## Project structure

```
src/              the website
  pages/          one file per page
  components/     shared parts of pages
  estimator/      the building estimate: calculations, checks and inputs
  soil/           reading and checking soil reports
  backend/        talking to the server and the database
server/           the server: logins, the database, backups and daily jobs
supabase/
  migrations/     the database tables and rules, in order
  demo/           the browser-only test version's setup and sample data
tests/            unit tests, browser tests (tests/browser) and the update check (tests/manual)
```

The data folder (`../erp-data`) and the soil report data (`../soil-report-data`) are outside `erp`, so they never go to Git.
