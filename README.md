# Real Estate ERP

This is a website in Bangla (default) and English for land applications, sales, estimates and payments. It runs on **its own server with one shared database**, or on Supabase. It uses React, TypeScript and Tailwind. The business rules run in the Postgres database, not only on the screen.

The user guide in Bangla is [docs/user-guide-bn.md](docs/user-guide-bn.md).

> **Please read first**
> - Estimates are approximate. A licensed structural engineer must verify them, and RAJUK approval is required before construction. This app does not replace professional advice.
> - **Do not take money for land or shares** until a qualified lawyer has reviewed the offer, the legal text and the approvals the sale needs. The app blocks sales until these reviews are recorded, but it cannot tell whether a review is real.
> - The legal text is an **unreviewed draft**, and the rates are **not verified**. Fees are off until the company sets them. See [Before real use](#before-real-use).

## What is included

| Phase | Status |
|---|---|
| 0: Server, shared database, login, roles, website and config editor, audit log | Done |
| 1: Land management, fee payments and dashboards | Done |
| 2: Soil reports and pile capacity checks | Done. This does not include pile design |
| 2: Building estimator | **Started:** the building shell and tiles are done. Room-by-room fit-out is not started. |
| 2: The 10 signed construction steps, from land papers to the ground floor | Done |
| 2: Purchases, material stock, labour, supplier accounts, work diary, progress, budgets, closed months and reports | Done |
| 2: Separate duties, purchase requests with price comparison and approval, and contractor bills | Done. Purchase orders to print and formal handover are not started |
| 3: Land and share sales, bookings and ownership records | Built. **Sales stay closed until a lawyer finalises the legal text and reviews each offer.** Transfers between owners, profit sharing and allotment letters are not built |
| 4: Flats, shops and parking: sale instalments, rent, service charges and deposits | Built. **Sales stay closed until a lawyer finalises the legal text.** Repairs, meter readings and late fees are not built |
| 5: Full reports, reminders, JSON backup and restore | Not started |

Everyone except admins uses the same website. **Every customer can offer land, buy and make estimates.** Staff see their work there, but they and admins cannot buy. The older standalone estimator is still in the parent folder, but **the ERP estimate is the official one**. The old app shows a notice saying so.

## Run the website

You need Node.js 22.12 or newer.

```bash
npm install
npm start            # checks and builds everything, then runs the website on http://localhost:5175
npm run serve        # runs it again without building
npm test             # run all tests
```

Every browser that uses this address shares **one Postgres database** ([PGlite](https://pglite.dev)), which is saved on this computer's disk. Logging out, closing the browser or restarting the computer does not delete anything. After changing the code, stop the server and run `npm start` again.

**First admin:** on the login page, press **Enter as admin**. While the site runs only on this computer, this works without a password. **Anyone using the computer can press it**, so before adding real information, open **My profile** and set your own email and password. After that, nobody can enter without the password. You can also create the admin with your own details at `/admin` before pressing the button.

### Where the data is kept

The default folder is `erp-data`, next to the `erp` folder. Never delete it, put it in Git, or open its database in another program while the server is running.

| Item | What it is |
|---|---|
| `database/` | All data and uploaded files |
| `encryption.key` | Encrypts phone numbers, NIDs and bank details. It is not in the database or its backups. **Keep a safe copy somewhere else. If it is lost, those details can never be read again.** Anyone with both the key and the data can read them, so limit who can use this computer, and turn on disk encryption. |

**The key from an environment variable:** set `ERP_ENCRYPTION_KEY` (and `ERP_SHOWCASE_ENCRYPTION_KEY` for the showcase) to the key, then restart the server. It is used instead of the file, and the server log says where the key came from, without showing it. With `ERP_REQUIRE_ENV_KEY=true`, the file is never used: if the variable is missing, nobody can save or see phone numbers, NIDs or bank details, and nothing is saved in plain text. A key that does not belong to the database stops the server. Keep the file until the variable works, and keep a safe copy of the key somewhere else.
| `backups/` | One backup a day while the server runs. The newest 14 are kept. **They are on the same disk, so copy them to another device regularly.** |

To restore a backup, stop the server and run `npm run restore -- erp-2026-12-31.tar.gz`, using the name of your backup. The app checks the backup and key first. It keeps the current database under another name, so it can be recovered.

### Settings

Put these in an optional `server.env` file in the `erp` folder. Never put it in Git. `server/main.ts` lists every setting.

- **Port and data folder:** `PORT` and `DATA_DIR`.
- **Other people:** the server works only on this computer by default, and it **refuses to open to the network without https**. To let other people use it, put an https reverse proxy in front, then set `HTTPS=true`, `TRUST_PROXY=true` and `ALLOWED_HOSTS=your-domain.com`. The proxy must add the visitor's address to `X-Forwarded-For`. Set your admin email and password first, because the admin button stops working. This setup has been tested only with automated tests, not on a real domain.
- **SMS and email:** set `SMS_API_URL` and `EMAIL_API_URL` with their keys, and change `send()` in `server/main.ts` to match your provider. Until then, an admin using the server's own computer can read unsent messages, and every view is logged.
- **Online payment** is off on this server because no gateway is connected. Cash payments work.

Two servers cannot use the same data folder. If an old migration file has changed, the server stops without changing the data. **Never edit a migration that a real database has used. Add a new file instead.** To test on separate data, change both `DATA_DIR` and `PORT`.

`npm run dev` shows code changes straight away on port 5180, but it uses the **real data** of the server on port 5175.

### Construction management

Admins start managing a project under **Construction** and choose its staff and their duties. Only they can open its records. Other people who can see the project see only its progress.

| Duty | Can do | Cannot see |
|---|---|---|
| Manager | Everything below, except certify a bill they submitted | |
| Accountant | Costs, suppliers, payments and supplier quotes | |
| Engineer | Work, materials used, purchase requests, submitting and certifying bills | Any money |
| Site staff | Work, materials used, purchase requests and submitting bills | Any money |

Accountants cannot add work records or certify bills, but they can also send purchase requests and submit bills. The database applies these rules and removes the money from reports. **Everyone on the project can open the documents attached to a contractor's bill, because engineers need them. If those papers must not show amounts to site staff, attach only the measurements.** Staff who were on a project before duties were added are managers. **Change their duties under Plan and steps if needed.**

- **Purchase requests:** request, add supplier quotes, approve, then buy. Nobody can approve their own request, and choosing a price that is not the lowest needs a reason. The purchase must use the approved supplier and price, and cannot go over the approved quantity.
- **Limit for buying without approval:** it is off until an admin sets it for a project. It counts everything bought of the same item without a request, from 7 days before to 7 days after, so splitting a purchase does not avoid it. It does not cover labour, government fees, contractor bills or purchases by admins.
- **Contractor bills:** each bill claims how much of the whole contract is done so far. **Three different people** submit, certify and approve it, and only an admin can approve. The engineer can certify less than the claim, but never more. Approval adds the cost. All the bills for a contract add up to exactly its amount.
- **Retention:** part of each bill is kept back, and cannot be paid until bills for all the work are approved and an admin releases it. The rate comes from the signed contract. Tax and VAT deductions are **not** calculated, so ask an accountant.
- Only the latest approved bill can be reversed, together with its cost, and only before the retention is released.

- **Step 6, structural design:** since migration 1900 it is signed with the pile design: count, type, diameter, length, and whether a load test is needed, with a reason if not. An estimate for the project shows this design and can use it in one press. Step 6 signed earlier has no design.
- **Ten steps:** they must be signed in order, with the signer's name, role, date, and licence or approval number. Steps signed before migration 1700 have no role, because they cannot be changed. A signed step can never be changed. The first seven, including RAJUK approval, must be signed before any building work, labour, equipment or material use is recorded. Piling, the ground floor and upper floors also wait for the step before them. Materials, services and fees can be added earlier. **The app cannot tell whether a signature is real, so check the signed original first.**
- **Nothing is changed or deleted:** costs, material use and supplier payments are corrected by an admin with an opposite entry and a reason. Diary entries are cancelled but stay on record.
- **Stock can never go below zero**, on any day. Stock is kept separately for each project.
- **Closing a month** closes every earlier month too, and cannot be undone. Later corrections go into an open month, so old reports always stay the same. After the first month is closed, no stages can be added, and their shares cannot change.
- **Reports** for a month, a year, any dates or the whole project show materials bought, used and left, costs, budget, progress, supplier accounts and the work done. They can be printed, saved as a PDF or downloaded as CSV. Monthly reports always add up to the final report. Once a project is finished, its whole-project report is called the final report.
- Planned material quantities can be copied from a saved estimate. Estimates are still rough, and an engineer must verify them.

### Flats, shops and rent

Admins add units and agreements under **Flats and rent**. Customers see only their own agreements.

- An agreement starts as a draft. It becomes active only with a signed copy and a customer whose phone and NID have been verified, and who accepted the current terms. **A sale also needs a lawyer's details and final legal text.** Once a signed copy is uploaded, the terms cannot change. Cancel the draft and create a new one instead.
- A unit can have only one active agreement. Admins and staff cannot be the customer.
- Sale instalments must add up to exactly the price. They are all added to what the customer owes when the agreement becomes active.
- The daily job adds each month's rent and service charge up to 7 days before the month starts. It never charges the same month twice. A part month is charged by the day, using that month's number of days. Months before the one when the agreement became active are not charged.
- When a rent agreement ends, unpaid rent is still owed, and any months the job missed are added. **A full month that was already charged is not reduced automatically.** Correct it, and record any deposit refund, under **Payments**.
- A sale can be cancelled only after all its payments are refunded, no payment is pending, and every instalment is waived.
- Late fees are not added. These records do not replace a registered deed.

### Showing the website with made-up data

`npm run showcase` starts a **separate website** on http://localhost:5176, after `npm run build:server`. It has its own database in `erp-showcase-data`, with applications, offers, a finished four-year project, one still being built, purchase requests, contractor bills, flats and rent. When an update has new examples, they are added once the next time it starts, and nothing already there is changed. If adding them fails, the database from before is put back. While both sites run on this computer, the real site's admin dashboard links to the showcase until the first steps there are done. Every page and printed report says that the data is made up. It never sends messages, and it ignores `server.env`.

**Never put real information there, and never add made-up records to the real website.** Real payments, costs and audit records can never be deleted. A marker file stops either server from opening the other's data. To start the showcase again, stop it and delete only the `erp-showcase-data` folder.

### Add another admin

Stop the real server. Put `{"email": "...", "name": "Bangla name", "name_en": "English name"}` in `new-admin.json`, run `npm run add-admin -- new-admin.json`, delete the file and start the server again. Nobody knows the new account's password. An existing admin creates a **password code** for it, so the new admin chooses their own password, then reads and accepts the terms.

If the first admin entered with the button and an unused admin account already has their email, they can choose that email when they set a password. They then use that account, and the button's account is turned off but kept for its records. If there is exactly one unused account, it is offered with its email masked, and they only need to choose a password.

### See a user's dashboard

**User dashboard** in the menu opens it directly, as a new user sees it. **Everyone's dashboards** also has the staff dashboard, and opens one person's dashboard when you press their name. It opens in a new tab. The database applies that person's own access rules and refuses every change. Private details such as phone and NID numbers stay closed. Opening a real person's dashboard is logged. A role view is undone after each request, so it leaves no account or record behind. This works only on this project's own server, not on Supabase.

### Uploading soil reports

Anyone who can make estimates can upload a soil report on the estimate page or the soil reports page. **No project is needed**, but the site address is. Without a project, only the person who added the report and admins can see it, and only that person's estimates without a project can use it. Customers cannot accept a report as signed or add load tests.

- PDFs can be up to 25 MB. Each customer can have 20 reports without a project, and each report can have 10 files. Other files still have a 5 MB limit. Uploads make the database and its backups larger, so watch the free disk space.
- **Numbers are never guessed from a PDF.** The server fills them in only when the PDF is exactly the same as one listed by `pdf_sha256` in the `soil-report-data` folder. Otherwise, the file is kept and someone must enter its numbers. The report starts as unsigned, and **an engineer must still check it**.
- Pile values cannot be saved without the report's three safety factors.

### Forgotten passwords

The person asks for help on the login page. An admin checks who they are, then creates a code under **Users & permissions → Password code**. It lasts 30 minutes, works once and allows 5 tries. The reason is logged, the person is told, and using the code logs out all their devices. **If the only admin forgets their password, nobody can create a code for them, so keep a second admin account.**

## Sample data for developers

This is for developers and tests only, and no other build includes it. `npm run dev:demo` runs a separate version with sample data inside the browser. **It is not secure**, so never enter real information. `npm run build:demo` builds it.

### Sample accounts (placeholders)

The password for all of them is `changeme`.

| Login | Sample data |
|---|---|
| admin | Every queue, a payment waiting for approval, and all estimates |
| staff | All staff queues, and permission to verify cash |
| landowner | Five applications: approved, returned, site visit, submitted and draft |
| investor | A project, a verified contribution and one waiting for approval |
| contractor | A project and an estimate |
| tenant | A project and a service charge to pay |

To change them, edit `DEMO_ACCOUNTS` and `DEMO_PASSWORD` in `src/backend/localDb.ts`, the email addresses in `supabase/demo/seed_demo.sql`, `DEMO_LOGINS` and the text below the buttons in `src/pages/Auth.tsx`, and `scripts/demo-supabase.mjs`. A normal production build does not include the demo accounts.

**Unsent SMS** in the menu shows messages that would be sent. Online payments open a practice page where you choose success or failure.

## Set up Supabase

Use one project for testing and a separate one for real data. Choose a region that meets your legal advice on storing personal data.

1. Create a project and install the [Supabase CLI](https://supabase.com/docs/guides/cli). Then run:

   ```bash
   supabase login
   supabase link --project-ref YOUR-PROJECT-REF
   supabase db push
   ```

2. **Create the encryption key before anyone signs up.** Run this once in the SQL editor:

   ```sql
   select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'pii_key');
   ```

   Save a copy of the key somewhere safe outside Supabase, such as a company password manager:

   ```sql
   select decrypted_secret from vault.decrypted_secrets where name = 'pii_key';
   ```

   **If you lose or change this key, the saved phone numbers, NIDs and bank details can never be read again**, even from a backup.

3. Copy `supabase/functions/.env.example` to `supabase/functions/.env` and fill it in. Then run:

   ```bash
   supabase secrets set --env-file supabase/functions/.env
   supabase functions deploy
   ```

   For `PHONE_LOGIN_DOMAIN`, use a domain or subdomain **you own**. Landowners added by staff log in with their phone number, which the app turns into an address such as `8801XXXXXXXXX@your-domain`. Anyone who controls that domain could receive its email. Use the same value for `VITE_PHONE_LOGIN_DOMAIN`.

4. In the Supabase dashboard, open the authentication settings:
   - Keep **Confirm email** on, and set the minimum password length to 8.
   - Set the site URL and redirect URL to your app's address.
   - Set up your own email (SMTP) service. Supabase's built-in email is only for testing.
   - Turn on CAPTCHA and leaked password protection if your plan has them. Require multi-factor login for everyone who can open the Supabase dashboard. The app does not have multi-factor login yet.

   `supabase/config.toml` does not change these settings unless you push it.

5. Add the browser settings from `.env.example`. Use `.env.development.local` for `npm run dev`. For the live site, add them in Vercel or Netlify, with `npm run build` as the build command and `dist` as the output folder. **Never put the service role key, gateway password or SMS key in a setting that starts with `VITE_`**, because every visitor can read those.

6. Register in the app, confirm your email, and make yourself the first admin. This works only once:

   ```sql
   select app.bootstrap_admin('you@your-company.com');
   ```

7. In the **Reset password** email template, use the text in `supabase/templates/recovery.html`. The app asks for the code (`{{ .Token }}`), so the default email, which has only a link, will not work. People who log in with a phone number cannot reset their password yet.

8. **Schedule the daily jobs.** They release unpaid bookings, send payment reminders, and add rent and service charges. In the SQL editor:

   ```sql
   create extension if not exists pg_cron;
   select cron.schedule('erp-daily-jobs', '30 20 * * *', 'select public.run_daily_jobs()');
   select cron.schedule('erp-property-jobs', '25 20 * * *', 'select public.run_property_jobs()');
   ```

   This runs at 2:30 am in Dhaka (20:30 UTC). Also schedule `send-messages` to run every minute with the `x-cron-secret` header, for example with Supabase Cron. Keep the secret in Supabase Vault, not in the SQL. Without this schedule, phone codes are never sent.

New staff register themselves first. An admin then sets their role and queues under **Users & permissions**.

## Put the website online with Supabase

A Bangla checklist for the owner is in [docs/go-live-bn.md](docs/go-live-bn.md). Set up and test a Supabase **test** project first. Then repeat the steps above on a separate project for real data.

1. Put the code in a **private** Git repository. The demo data contains soil test results from real reports.
2. Import the repository in Vercel or Netlify. If this app is in a subfolder of the repository, set that subfolder (`erp`) as the root directory. `vercel.json` and `netlify.toml` set the build command, output folder and security headers.
3. Add the settings from `.env.example`. Keep `VITE_SERVER_MODE` and `VITE_DEMO_MODE` set to `false`.
4. Deploy. `npm run build:live` **refuses to build** if the demo is on, a setting is missing or a placeholder, or a secret Supabase key is used. The live build has no demo data, accounts or database.
5. Connect your domain. Then set it as the site URL and redirect URL in Supabase, and as `APP_URL` for the server functions.
6. Go through the checklist before inviting real users.

If you use another host, copy the headers from `public/_headers`. If your Supabase project uses a custom domain, add it to `connect-src` in both `public/_headers` and `vercel.json`.

### Demo data on a Supabase test project

Never do this on a real project. Finish steps 1–3, set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `ALLOW_DEMO_SEED=yes` in the terminal, and then:

1. Run `npm run demo:users`.
2. Run `supabase/demo/seed_demo.sql` in the SQL editor.
3. Run `npm run demo:files`.

Log in with the full address, such as `admin@demo.local`. Never run `local_shim.sql` on Supabase; it is only for the browser demo and tests.

## Roles and permissions

| Role | Default access |
|---|---|
| Super Admin | Everything, including permissions, configuration, the audit log and refunds |
| Staff | Applications assigned to them, or unassigned ones in their queues. They can also help landowners they added, make estimates, and enter soil reports for projects they can see. |
| User | Everyone else. **There is one kind of user and one dashboard**, for landowners, investors and everyone else. Users can apply to sell land, buy land or shares, invest in a project, buy or rent a flat, make estimates and pay. They see only their own records, published projects, and soil test data for their projects, but not the report file. |

The old Investor, Contractor and Tenant roles became User in migration 1600, and can no longer be given to anyone. Each person's payment permissions, limits and parts of the app stayed the same. Anything their old role gave them differently became their own setting.

The user dashboard starts with **the published project whose work started most recently**. It also lists every application with its next step.

All signed-in users can see published projects. Admins can change the default permissions for each role, or set them for one user. Changes apply to the user's next action.

- **Online and cash payment:** a method that is off is hidden on screen and also blocked on the server.
- **Approval limit:** the limit covers everything not yet approved by an admin for the same due, so splitting a payment does not avoid it.
- **Verifying cash:** staff need both the permission and the payment verification queue. By default, only admins can verify cash.
- **No self-approval:** nobody can verify cash, approve or refund their own payment, or verify their own NID. Staff cannot process applications they wrote, their own from before they joined, or those of customers they added.

## Land applications

```
Draft → Submitted → Document review → Site visit → Approved → Project → Published
                      ↑       ↓             ↓
                      └── Returned      Rejected
```

- A return or rejection needs a reason. Each submission keeps a copy of the form and a list of the document versions. The history only grows.
- Only an admin can hard reject, at any stage after submission and before the final decision. After a failed site visit, staff can also reject the site.
- "Papers OK" needs every uploaded document, including all required ones, to be accepted, and all required fees to be paid.
- A site visit needs the required checklist answers, GPS, a score, a result and at least one photo. The result cannot be changed after saving.
- A project needs a location, description, map position, photo and linked approved application before it can be published.

**Applications made by staff:**

1. Staff create the landowner's account.
2. Staff read the legal text to the landowner, who agrees by giving them the code sent to their phone. The app records this as assisted consent.
3. Staff check the landowner's NID and submit the application. The app blocks submission until the phone and NID are verified.
4. The landowner can claim the account later with a new code. They then accept the legal text themselves and see the same application.

**Only use the landowner's own phone number**, because whoever has that phone can claim the account. Ask a lawyer if this kind of consent is enough.

## Change rates, fees, forms and stages

Admins do this under **Configuration**, with no code or JSON. Internal codes are created automatically and are not shown. Most records can be switched off, but none can be deleted. Every change goes into the audit log.

Names, sources and units are stored in Bangla and English. Fill in both, so that each language shows only its own text. Anything else people type, such as names, notes and project details, always appears exactly as they typed it.

- **Rates and crews:** change the value, its source and whether it is confirmed. A material rate can be confirmed only with the date of the price and its source in both languages. The app updates "last updated" for you. You cannot add rows, switch them off or change their units, because the estimator uses each one in a set unit. For example, a steel rate per tonne instead of per kg would be 1,000 times too high.
- **Estimate defaults:** new estimates start with these values, and the database checks their limits. Saved estimates do not change.
- **Fees:** choose which stage adds the fee, and whether it must be paid before "Papers OK". New amounts apply only to future fees.
- **Forms, documents and checklists:** changes apply straight away. A new required item also applies to drafts and returned applications the next time they are submitted.

### Add a stage

This example adds a legal check between the site visit and approval:

1. Open **Configuration → Stages and rules** and choose **New stage**. Name it "Legal check", choose **General step**, and set its position to 55. With no queue, only admins can work on it, plus any staff member they assign.
2. Under **Site visit**, choose **Add button**. Name it "Send to legal check", set it to move to **Legal check**, and choose who can use it. Add the condition **Visit result: suitable**.
3. Under **Site visit**, edit **Approve** so that it is shown at **Legal check**. Keep **Visit result: suitable**.
4. Under **Legal check**, add a button that moves to **Rejected**. Only admins may use it, and it must need a reason.

A test covers steps 1–3. Try any change on a test project first.

These rules cannot be switched off:

- A return or rejection needs a reason.
- Only admins can hard reject.
- Approval needs a suitable site visit.
- The first submission must check consent, identity, the form and the documents.
- Approved and rejected applications cannot be reopened.
- A stage that is in use cannot be switched off.

When you edit **Fix and re-submit**, keep its conditions. They are not locked like the first submission's.

## Land and shares

Everyone who logs in sees what is for sale and coming soon, with photos, prices, units left and a map. People who are not logged in see nothing. The map comes from OpenStreetMap and loads only when someone asks for it.

1. **An admin creates an offer** with its location, price and limits, then adds photos. A plot is always sold whole. Shares always belong to a project.
2. **A lawyer reviews it.** An admin uploads the signed review and records the lawyer's name, enrolment number and date. Until then, only admins can see the offer. Changing the details or photos cancels the review, and needs a newly uploaded file.
3. **The admin opens sales.** This is refused while the terms, privacy policy or consent text is a placeholder. Once sales open or the first booking is made, the offer's details cannot change.
4. **A buyer books.** They need their own verified phone and NID, permission to pay, and to have agreed to the terms. Admins and staff cannot buy. Admins check every customer's identity under **Customers and identity**, and get a notification when someone uploads their own NID.
5. **An admin approves the booking,** which creates the amount to pay. The buyer pays under Payments, with the usual limits and checks.
6. **Ownership is added automatically** once the full amount is confirmed. After any refund that leaves the booking not fully paid, it is reversed automatically. The units stay reserved until they are paid for again, or until everything is refunded and the booking ends. Nobody can edit or delete ownership records.

Bookings never go over the total, even when people book at the same moment, because each offer is locked while its units are counted. Repeating a request makes only one booking. A booking not paid in time is released if no money was paid or is pending; an admin must decide what to do with a part-paid one. **The ownership record in the app is not a registered deed or share certificate.**

## Investing in a project

Create an offer with the type **Project investment**, and choose its project. It follows every rule for selling shares: a lawyer's review and file, final legal text, a verified phone and NID, and limits. **The user applies, an admin approves, and the user then owes the number of shares × the price.** The record is added once this is fully paid. **A lawyer must confirm which approvals are needed before you ask the public to invest.** Profit sharing is not built.

## Applying for a flat

Under **Flats and rent**, admins set each unit's price, rent, details and photos, then choose whether to show it. Users apply under **Flats**. This costs nothing. Approval needs a verified phone and NID, and only makes a **draft agreement**, which holds the unit. An admin completes it and uploads the signed copy before it starts. A sale starts with one instalment for the full price, which can be changed. Anyone can apply to buy or rent, **without investing**. Applying does not hold the unit. Since migration 1800, people can apply to buy before the legal text is final, but **an admin cannot approve it, or start a sale agreement, until then**. Cancelling the draft agreement frees the unit.

## Soil reports

**Soil reports** in the menu holds borehole logs, SPT values, lab tests, pile capacities, the report's conclusions and pile load tests. Each report belongs to one project, and an estimate can use only a report for its own project. Admins can enter data, and so can staff who have the "Construction and estimates" module and can see the project.

- **Units:** the database stores lengths in m, pressures in kPa and the final pile capacity in kN. It also keeps each capacity in the unit printed in the report. A force must be in kN, metric tonnes (1,000 kg = 9.81 kN) or short tons (2,000 lb = 8.896443 kN). "Ton" alone is refused, because treating a short ton as a metric tonne would overstate capacity by about 10%. Unit choices in the forms have no default.
- **Pile capacity:** this is the lowest borehole value for the same pile type, diameter and depth. Every borehole must have a value, and values are never interpolated. Without a suitable load test, the allowed capacity is 50% of that value.
- **Strict check value:** this takes the lowest of the lowest borehole, the report's conclusion, and the borehole value at the safety factor stated in the report. It also drops to 50% without a load test. Estimates use it only for warnings. **It does not replace the engineer's design.**
- **Load tests:** only an admin can record one, and it cannot be changed. It must be for the same pile type, diameter and length, and have reached at least twice the lowest borehole value. Any failed test on that pile size keeps the 50% rule. **The "twice" rule is an assumption, so the engineer must confirm it.**
- **Automatic checks:** these find missing signature details, safety factors that differ, wrong layer totals or capacity sums, values that differ between pages, copied results and other problems. They only find problems; **a report with no problems found is not proven safe**.
- **Engineer's details (migration 1900):** each borehole's boring date and season, whether each lab test was done (done, not done or missing), the engineer's own groundwater level, and an exception to the safety factor for sand. A groundwater level or exception needs a reason, and an exception also needs the engineer's name and licence number. Pile checks then use the exception and say so. The automatic checks flag a test marked "not done" that has results, a test with no known status, and boreholes with no date or season. These details are not in the saved report file yet.
- **Accepting a report:** an admin needs the engineer's name, licence number, full report date, an uploaded file, at least one borehole and an answer to every question. Automatic findings do not block acceptance unless you add them as questions. Accepting a report locks it. The app cannot check whether a signature is real, so the admin must.

- **Impossible lab samples:** a lab sample deeper than its borehole can be saved, because it may be printed that way. The automatic checks flag it as serious. SPT readings and piles deeper than the borehole are refused.

The demo has **two reports for two different sites**, each in its own project, without any names, addresses or plot details. SPT and pile values come from the text of the two PDF files: 1,272 pile results, covering every bored and precast table. Lab values were read from the page images. The mistakes printed in the originals are kept so the checks have real problems to find. Report B's conclusion for a 20-inch pile at 65 ft is above its weakest borehole. Its precast piles, like those in report A, are square. Do not use either report for another site.

## Building estimator

Admins, staff and contractors have a **Building estimate** button on the dashboard. It needs the "Construction and estimates" module, which an admin can give to anyone under **Users & permissions**. People see only their own estimates, and admins see all of them.

- **Defaults:** a new estimate uses the current rates, crews and defaults from the configuration. A saved estimate keeps its own values, so later price changes do not affect it. Choose **Use current rates** to update one.
- **Checks:** the form and the database check the same limits. If someone else has saved the estimate since you opened it, the app does not overwrite their changes.
- **Confirming values:** "Information needed" lists missing values and unconfirmed defaults, grouped by who should supply them. If a confirmed value changes, it no longer counts as confirmed.
- **Floors:** beams, columns, slabs, walls, plaster and tiles are multiplied by the number of floors. **Piles and pile caps are not, and the app does not change column or beam sizes.** The structural engineer must design these for the whole building.
- **Piling work:** there is no verified rate, so it is empty and the total is too low until you enter one. The app does not show a cost difference between estimates when a missing rate would make it wrong.
- **No double counting:**
  - Column and beam volumes leave out the part inside the slab. Enter the floor-to-floor height, and measure beams between column faces.
  - Walls stop below the slab. Door and window openings, and the space taken by beams above walls, come off once you enter them.
  - If the piling rate already includes labour, labour is not added again to the pile materials.
- **Pile shape:** choose round or square. Precast piles are often square, and treating a square pile as round leaves out about 21% of its concrete. The app warns if a precast pile is round or a bored pile is square.
- **No duplicate estimates:** you cannot save two active estimates with the same owner, project, soil report and values, even if you press Save twice. Change a value to save another version to compare.
- **Strict checks:** these list everything that makes the estimate preliminary, such as too few piles, a missing building load or piling rate, an unsigned soil report, a different number of storeys, undated prices, or a brick count that cannot fit in the wall. The list is also in print, copy and CSV. The weight check assumes 24 kN/m³ for concrete and 18 kN/m³ for walls. It leaves out people, furniture, finishes, water, wind and earthquakes, so the real load is higher. The 30-day limit for old prices is also an assumption.
- **Bricks:** the number is 1 ÷ ((length + joint) × (width + joint) × (height + joint)). With 241 × 114 × 70 mm bricks and 10 mm joints, it is about 402 per m³. Those bricks fill 0.772 m³, and 0.30 m³ of dry mortar is about 0.226 m³ when wet, so together they fill 0.998 m³. **The dry-to-wet factor of 1.33 and the brick size still need checking [VERIFY].** You can enter your own number, but the app warns if it cannot fit in the wall.
- **Mortar (corrected 2026-12-02):** the mortar ratio (0.30) is dry mortar. Cement and sand per m³ of mortar (7 bags and 0.9 m³) are for wet mortar, so the app now uses 0.30 ÷ 1.33 = 0.226 m³ of wet mortar per m³ of wall, the space left by the 402 bricks. Before this, 0.30 was used as wet mortar, which counted about 32% too much mortar: for 10 floors about 40 m³, 290 bags of cement and BDT 2.5 lakh. **The 1.33 factor and the mix are assumptions to check with the engineer [VERIFY].**
- **Door and window area:** while it is empty, it is assumed from the rooms with the owner's sizes (main door 1.89, bedroom door 1.68 and window 1.80, washroom door 1.47 and ventilator 0.36, kitchen door 1.68 and window 1.08, balcony door 1.89, living windows 4.50 m²): 28.86 m² a flat, so 57.72 m² a floor for 2 flats. It is marked as assumed on screen and in print, and the architect's value replaces it. **The sizes are assumptions [VERIFY].**
- **Wall under beams:** nothing is guessed. The checks say how much it could change: up to 62 m³ of wall for the starting 10-floor estimate. While the steel is still the 100 kg/m³ average, the checks ask for the engineer's bar schedule.
- **Walls:** the length comes either from the total entered or only from the rooms, never both. The form shows which is used. The room lengths may not include every outer wall, so a new estimate uses the total entered.
- **Load check:** it adds 2 kN/m² for people and furniture and 1 kN/m² for finishes on every floor to the weight of the concrete and walls. **Both are assumed.** The real load is higher. A larger load from the engineer is used instead.
- **Soil details** come only from the selected report. Without one, no boreholes are shown. The boring guidance treats 5 or more floors as a large building, **which is assumed [VERIFY].**
- **Pile sizes:** the table compares 18″, 20″ and 24″ bored piles that are 60′ and 65′ long. It uses each size's lowest borehole value, the stricter safety factor, and 50% without a load test. It is not a design, and you can also enter another size.
- **Cost:** it is always called a partial cost. Without a piling rate, it is an incomplete subtotal. The cost per sq ft is shown separately for the built-up area and, once entered, the carpet area.
- **Labour and time:** each type of work can have its own labour rate. Tasks can overlap, except with piling. The warning about a long job uses all the days of work, whatever the overlap.
- **Shell and interior:** the interior cost includes only tiles for now. The estimate page lists everything that is not included.
- **Comparing:** tick 2 or 3 saved estimates to compare them.

Tests keep the earlier hand calculation: with the old 16 piles and 500 bricks, one floor with 2 units costs ৳35,04,801 without piling work. A new estimate starts with 60 piles and the brick formula, so its cost is different. **Sixty piles is only a starting value, not a design.** When older estimates are updated, their wall length stays the same. An unconfirmed default of 500 bricks is replaced by the formula, so their cost can change.

If you add an input to `src/estimator/fields.ts`, also add it to `estimator_inputs` in a new migration. A test checks that they match.

## Payments

Each payment or refund is its own row. Card and wallet numbers are never stored. A database trigger stops anyone from editing or deleting a finished payment.

| Status | Meaning |
|---|---|
| Awaiting approval | Above the user's limit, so an admin must approve it first |
| Pending verification | Cash is waiting for a receipt check, or an online payment is waiting for the gateway |
| Paid / Verified | Confirmed online / cash checked and given a receipt number |
| Rejected | Refused, cancelled or failed |
| Refunded | A separate refund row |

Only paid and verified money, minus refunds, counts as collected. **Recording a refund does not send any money**, so return it through the gateway or in cash first. After a refund, the due shows that amount as unpaid again. If it should not be paid again, an admin can waive it.

### Connect the SSLCommerz sandbox

The code is written for the SSLCommerz v4 API, but **it has not been tested with a real sandbox account**. Compare it with the current SSLCommerz documentation as you test.

1. Create a sandbox store and get its store ID and password.
2. Add `SSLCOMMERZ_STORE_ID` and `SSLCOMMERZ_STORE_PASSWORD` to `supabase/functions/.env`, with `SSLCOMMERZ_LIVE=false`. Run `supabase secrets set` again.
3. In the SSLCommerz panel, set the IPN address to `https://YOUR-PROJECT.supabase.co/functions/v1/payment-webhook`.
4. Add a phone number to the payer's profile, because the gateway asks for one.
5. Test success, failure and cancellation. Also test a repeated message, a closed payment page and a payment above the approval limit.
6. Set `SSLCOMMERZ_LIVE=true` and add your live store details only after all of these work and your merchant account is approved.

**How it works:** the browser only opens the payment page and never decides the result. The webhook checks the SSLCommerz signature. For a successful payment, it also asks SSLCommerz directly, and the database checks the amount and currency. Repeated messages count only once.

Payments that are risky, do not match or arrive late are **not** counted. They appear under **Payments → Work queue** for an admin to check. Closing the check saves a note but does not change the payment. If the gateway accepted the money, refund it there and ask the payer to pay again. The payer can cancel an unfinished payment 30 minutes after opening the payment page.

If a gateway message never arrives, the payment stays pending. **Compare the gateway's report with the ledger every day.** An automatic comparison is not built yet.

To use bKash instead, replace `_shared/sslcommerz.ts`, update `_shared/gateway.ts`, and change `payment-init` and `payment-webhook` to match. The database functions can stay the same.

## SMS and email

By default, an SMS is sent for returned, approved and rejected applications, visit dates and new fees. Change this with the tick boxes under **Configuration → Rules and messages**. Phone codes always use SMS.

**The SMS and email provider is a placeholder.** Until it is set up, phone codes are not sent, so staff-assisted applications cannot be completed. To set it up:

1. Change `send()` in `supabase/functions/send-messages/index.ts` to match your provider. Add its address and key to the function settings.
2. Set `CRON_SECRET` to a long random value.
3. Call the function every minute, for example with Supabase Cron. Send the secret in the `x-cron-secret` header.

Messages are encrypted while they wait, and their text is deleted once they are sent or finally fail. Expired phone codes are deleted the next time the function runs. If the provider accepts a message but its reply is lost, the message may be sent again.

The daily jobs send payment reminders. Reminders for expiring documents are not built.

## Security and personal data

- **Access:** every table has row-level security. Users can read only the rows they are allowed to see, and make changes only through checked functions. Admins can also edit the config tables directly. Tests check the real database permissions.
- **Phone, NID and bank details:** these are encrypted in the database. The key comes from `encryption.key` on this project's own server, or from Supabase Vault on Supabase. Each read is logged, and seeing someone else's details needs the separate permission and a reason, as explained below. The message sender also decrypts phone numbers to send SMS.
- **Files:** the storage bucket is private. Opening a file through the app is logged and allows access for two minutes. Supabase encrypts stored files, but this app does not add its own encryption. Users cannot change or delete files. Photos are re-saved before upload, which removes hidden location data.
- **Not encrypted by the app:** names, email addresses, application details, notes, reasons and file names. Login addresses for accounts created by staff contain the phone number. Numbers in notes and reasons are masked, as explained below. Application form fields are not, so tell staff and users **not to enter NID or bank details in them**.
- **Audit log:** database triggers record changes to every app table, except the audit log itself. Entries show who, when, and the old and new values, with encrypted values and hashes hidden. The app cannot edit the log. Someone with full access to the Supabase project could still turn off these protections, so **limit who has that access**. Logins, passwords and stored file contents are managed by Supabase and are not in this log.
- **Phone codes:** these last 5 minutes, allow 5 wrong tries, and are limited to 3 per person in 15 minutes. Add an IP address limit in front of `activate-account` before launch, because the app does not have one.

### Who can see personal details

- **Masked by default:** admins see details such as `+880*****678`, `****7890` and `t***@example.com`.
- **Separate permission:** seeing a detail in full, opening an NID picture or confirming an NID needs this permission. It starts off for everyone. Another admin gives it under **Users & permissions** with a reason. If there is only one admin, they can give it to themselves. The account that opens without a password can never have it, and anyone who stops being an active admin loses it.
- **One detail at a time:** each view needs a reason. The log entry (who, whose, which detail, when and why) is saved before the detail is shown. Staff cannot see full numbers, but they can still open the NID pictures of customers whose accounts they created.
- **Notes and the audit log:** phone numbers, numbers with 10 to 19 digits, and email addresses are masked before they are saved, in English and Bangla digits. Receipt, invoice and transaction numbers are kept, because they are needed to match payments. Application form fields are masked only in the audit log. **Older audit entries cannot be changed, so any numbers typed in notes before migration 1700 may still be there.** Masking cannot catch every way of writing a number, so staff must still never enter them.

## Backups on Supabase

For this project's own server, see [Where the data is kept](#where-the-data-is-kept). Its daily backup and restore are tested automatically. **On Supabase, backups are not set up by this code, and restoring one has not been tested.** Before real use:

1. Choose a Supabase plan with daily backups, and consider point-in-time recovery.
2. **Back up uploaded files separately.** Supabase database backups do not include the files themselves.
3. Keep the `pii_key` copy separate from the backups. Without it, personal data in a restored database cannot be read.
4. Restore the database, files and key to a **separate test project**. Compare the number of rows and the payment totals, open some files, and read one person's details. Turn off live payments and message sending there.
5. Write down the steps and who is responsible. Repeat this at least every three months.

JSON backup and restore in the app are not built. They would not replace database backups.

## Before real use

| Placeholder or missing item | Where |
|---|---|
| SSLCommerz sandbox and live details, and full gateway tests | Function settings |
| SMS and email provider, and the schedule that sends messages | `send-messages` and function settings |
| **Terms, privacy policy and consent text, reviewed by a lawyer** | Configuration → Legal text |
| Legal advice on assisted consent, NID storage, how long to keep data, and deletion requests | Lawyer |
| Application and site visit fees. **They are off until you set the amounts and switch them on** | Configuration → Fees |
| Material rates with a price date, crew output, piling rates and estimate defaults | Configuration → Material rates, Crews |
| **Building load, pile design, safety factor, and load test rules** | Structural and soil engineers |
| A corrected, signed soil report | Soil reports |
| Brick size, and whether the mortar ratio is for wet or dry mortar | Contractor |
| Encryption key and its safe copy | `encryption.key`, or Supabase Vault |
| Login email service, CAPTCHA and phone login domain | Supabase settings |
| Daily backups and a tested restore | Supabase and your storage provider |
| **Independent security review**, and limits on activation requests | Security specialist |
| Password reset for people who log in with a phone number | Works on this project's own server. Not built for Supabase; needed before launch there |
| Password reset email with its code, and a real test of it | Supabase email templates |
| **Lawyer’s review of every offer, and the approvals each sale needs** | Land and shares, with a lawyer |
| Contract, retention, tax and VAT rules for contractors | Lawyer and accountant |
| Sale and rent agreements | Lawyer |
| Daily jobs and message schedule | Supabase; see setup step 8 |
| Daily check of the gateway report against the ledger | Finance team; automation not built |
| Buyer agreements, registered deeds and allotment letters | Lawyer; not built |

Also plan paging and faster searches before there are many records. Some screens load full lists, and Supabase returns at most 1,000 rows per request by default.

## Photos

Both photos are stored in the project, so nothing loads from another website. They are only illustrations and do not show any project. **Admins can replace them, and add a logo, under Configuration → Logo and pictures.** The headings, services, steps, rules and questions are under **Configuration → Website text**. Button names, form labels, error messages and safety notices are in the code.

| File | Photo | Licence |
|---|---|---|
| `dhaka-city.webp` (login) | Dhaka, by fsaleheen: [source](https://wordpress.org/photos/photo/71763e791f/) | CC0 |
| `server/showcase-photos/` (showcase only) | Six photos. Sources and authors are in `credits.json` | CC0 |
| `dhaka-lake.webp` (dashboard) | Mirpur DOHS, Dhaka, by Kawshar Ahmed: [source](https://wordpress.org/photos/photo/14762a1b9f/) | CC0 |

## Tests

`npm test` starts a real Postgres database (PGlite) and runs the actual migration files. A small layer stands in for Supabase's login, storage and vault, and copies its default permissions. This tests the database rules, but **not a real Supabase project**. PGlite also uses a newer Postgres version than Supabase, so run `supabase db push` on a test project and try the main steps there before launch.

| File | What it covers |
|---|---|
| `tests/land.test.ts` | Submit, return, fix, re-submit, visit, approve and reject; staff-assisted applications; projects; configuration |
| `tests/payments.test.ts` | Payment methods, limits, cash, gateway results, refunds and reports, including direct database calls |
| `tests/security.test.ts` | Who can see what, personal data, files, the audit log, database permissions and the demo data |
| `tests/estimates.test.ts` | Estimate results, input limits, defaults, access, and two people editing at once |
| `tests/market.test.ts` | Legal checks, booking limits, buyers' identity, payments, refunds, ownership records and daily jobs |
| `tests/server.test.ts` | This project's own server: logins, separate browsers, requests from other websites, passwords, files, backups, restore and restarts |
| `tests/everyone.test.ts` | Equal abilities for customers, staff conflicts of interest, website text and pictures, and fees that start switched off |
| `tests/own-soil.test.ts` | Soil reports without a project: who can see, change and use them, file limits, and required safety factors |
| `tests/construction.test.ts` | The ten steps, stock, entries, corrections, closed months, access, and four years of reports that add up |
| `tests/approvals.test.ts` | Duties, hidden money, purchase limits, quotes and approval, contractor bills, retention and reversals |
| `tests/property.test.ts` | Units, agreements, instalments, monthly rent, ending agreements, and who can see them |
| `tests/one-user.test.ts` | One kind of user, unchanged permissions, investing, flat applications and signers' roles |
| `tests/privacy.test.ts` | Masked notes and audit entries, the personal details permission, reasons and logs, and NID pictures |
| `tests/showcase.test.ts` | The made-up data, adding newer examples without changing older ones, its photo credits, and adding another admin |
| `tests/estimate-random.test.ts` | The estimator against separately written maths, for 20,000 random and extreme estimates |
| `tests/live.test.ts` | Live build settings, security headers and password reset (using a stand-in for Supabase) |
| `tests/soil.test.ts` | Pile capacity, units, load tests, report access and locking, report checks, strict estimate checks, duplicate estimates and updating older estimates |
| `tests/names.test.ts` | Bangla and English stay separate, and every database name has a readable label |
| `tests/gateway.test.ts` | SSLCommerz signatures and payment confirmations |
| `tests/app.test.ts` | Messages in both languages, dates, numbers, CSV safety and login names |

### Browser tests

`npm run test:browser` uses the website like a person would, in Microsoft Edge. To run only some tests, add their names: `npm run test:browser -- approvals build`.

| Test | What it covers |
|---|---|
| `user` | The user dashboard, selling land, investing, flats, masked details and the admin's shortcuts |
| `estimate` | Clear checks, report details, pile sizes, bricks, walls, labels, Bangla and phone layout |
| `approvals` | Separate logins for each duty, purchases, contractor bills, flats, rent and the admin dashboard |
| `build` | Construction records, corrections, closed months, reports and the showcase |
| `server` | Two browsers sharing one database, logins, passwords and editing the website |
| `view` | Soil report uploads and viewing other users' dashboards. Needs the two private soil PDFs: set `SOIL_PDFS` to their folder. Otherwise it is skipped |
| `market`, `erp` | Land, share sales, applications, payments, estimates and reports, in the developers' version |

They make a separate build with empty data in new folders, and use ports 5190, 5198 and 5199. **They never delete anything.** Each run prints where its folders are, so you can decide whether to delete them. They refuse the live ports and never open the real data. Screenshots are saved in `browser-results`.

To check the server functions, run this in `supabase/functions`: `npx deno check --config deno.json */index.ts`

## Project structure

```
supabase/
  migrations/   database tables, rules, permissions and starting config
  functions/    landowner accounts, activation, payments and messages
  demo/         sample data, plus the Supabase stand-in for the demo and tests
server/         this project's own web server, its database, backups and jobs
src/
  estimator/    estimator inputs, calculations and strict checks
  assets/       photos used on the login page and dashboard
  soil/         soil report data, units, automatic checks and pasted data
  backend/      one interface for the server, Supabase and sample data, and the shared database code
  context/      language, theme, current user and data loading
  components/   shared screen parts
  pages/        one file for each screen
  lib/          messages, formats, files and data types
tests/          automated tests
docs/           Bangla user guide and go-live checklist
```

Once a real project uses these migrations, **do not edit them**. Add a new file instead. New tables and functions start with no user access, so each new migration must turn on row-level security and add the audit trigger and permissions. Add Bangla and English names for new tables, columns and fixed values in `src/lib/names.ts`. The tests check the first two on every table.
