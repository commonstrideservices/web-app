# Common Stride

Next.js App Router, strict TypeScript, Tailwind CSS, shadcn/ui, Drizzle ORM, and Supabase. Run locally with Node.js 22 or newer.

1. Run `npm ci`.
2. Copy `.env.example` to `.env.local`. Set `DATABASE_URL` using the connection string from the Supabase **Connect** dialog. The app supports the Transaction pooler. Drizzle connects from the server, and hosted database connections require TLS.
3. Apply the [Supabase SQL migrations](supabase/migrations/) in order with the Supabase CLI using a direct or Session pooler connection. The SQL migrations own the schema, access grants, and database functions. Update the [Drizzle mappings](src/lib/db/schema.ts) when the columns they use change.
4. Run `npm run dev` and open `/admin`. On a fresh database, the app opens `/admin/setup`. In a separate project terminal, run `npm run admin:setup` to generate a one-time setup code. Paste it into the form and choose a username, email, and password for the first administrator. The code expires after 15 minutes. Generating a new code replaces the previous one.
5. Sign in at `/admin/login`. Submit a test inquiry at `/connect` and open **Prospects** to see it. Administrators can create additional accounts from **Staff accounts**.

Staff sign-in uses `DATABASE_URL`. Sessions expire one year after sign-in and are revoked on sign-out. Staff upgrading from Supabase Auth sign in again with their existing credentials. The app upgrades their password hash on successful sign-in.

For self-hosting behind a proxy that replaces incoming `X-Forwarded-For` values, set `TRUST_PROXY_FORWARDED_FOR=1` to enable per-network rate limits. Vercel uses its platform forwarding header. `APP_TIME_ZONE` defaults to `Asia/Manila`. Set a stable `RATE_LIMIT_SECRET` when using a passwordless database connection or when you need rate limit buckets to survive a database password rotation. To verify the server certificate, download the root certificate from Supabase Database Settings and configure `sslmode=verify-full` and `sslrootcert` in `DATABASE_URL`.

Edit the [service catalog](src/features/catalog/config/services.json) and [questionnaire](src/features/intake/config/initial.v2.json) in their feature folders. The public palette is defined in [globals.css](src/app/globals.css). The public heading and body fonts are configured separately in [the root layout](src/app/layout.tsx).

Design and check layout changes on a phone-sized viewport first (around 360 CSS px), then on desktop. Exercise navigation and the main actions in the affected flow. See [AGENTS.md](AGENTS.md#mobile-and-search) for the requirements that apply to public pages, the questionnaire, and admin.

Give each indexable public page its own search title and description, canonical URL, social preview metadata, and descriptive internal links. Vercel supplies the production domain automatically when its system variables are enabled. Set `SITE_URL` to your preferred public origin when using a custom canonical domain or hosting elsewhere. Edit each service’s `seo` entry in the catalog to update its search and social copy.

After a production deployment, check `/robots.txt` and `/sitemap.xml` on the canonical domain. Submit the sitemap in Google Search Console and use URL Inspection for key pages. Google chooses whether to display [sitelinks](https://developers.google.com/search/docs/appearance/sitelinks). For AI search, make sure public pages are crawlable, including by [`OAI-SearchBot`](https://developers.openai.com/api/docs/bots), and publish verified service details, coverage, and approved examples of client work.

Add past clients to the [client company list](src/features/site/config/client-companies.json) with a `name`, an optional `logo` path under `/images/`, and a `services` array listing the work delivered. The homepage shows labeled sample companies while the list is empty.

Replace the placeholder profiles in [Meet the Assistants](src/features/site/config/people.json) with each approved assistant’s `nickname`, `specialty`, and `photo` path such as `/images/people/sam.webp`. Put the photos in `public/images/people/`. An empty list hides the section.

Run `npm run lint`, `npm run typecheck`, and `npm run build` to check the project. The homepage hero is an AI-generated illustration of colleagues at work.

Service banner photos are from Unsplash. [Web Services](https://unsplash.com/photos/laptop-keyboard-and-mouse-on-a-desk-with-sunlight-ohxs8oPgQ9k), [Social Media](https://unsplash.com/photos/a-smartphone-on-a-laptop-with-coffee-notebook-and-pen-fcNMuWbM5MQ), [Lead Data Resources](https://unsplash.com/photos/hand-operating-laptop-displaying-data-spreadsheet-on-a-desk-qLf_ML_Rfq8), [VA Services](https://unsplash.com/photos/person-is-working-on-a-laptop-and-writing-in-a-notebook-45u1mboQtQE).

## Google Analytics

The public website uses GA4 stream `G-1KJEN8YYC8`. No additional package or database migration is needed. `GOOGLE_ANALYTICS_ID` overrides the stream, and `GOOGLE_ANALYTICS_ENABLED=false` disables the integration. Set `SITE_URL=https://commonstrideservices.com` in the production environment (or your actual canonical origin). The tag only runs in a production build on that exact origin; Vercel previews and development are excluded. Other hosting providers must also disable analytics for staging using `GOOGLE_ANALYTICS_ENABLED=false`.

Before deploying, open **Google Analytics → Admin → Data streams → Common Stride Website** and turn **Enhanced measurement off**. The app sends its own sanitized `page_view` and `generate_lead` events. Automatic history tracking can otherwise duplicate page views, and automatic form events can collect unintended data. Leave Google signals and user-provided data collection disabled; do not add another Analytics tag through Tag Manager or your hosting settings.

Visitors can accept or reject analytics using the public banner and reopen it from **Analytics settings** in the footer. The choice lasts 180 days in browser storage. Google resources load only after acceptance. Revoking consent disables the tag and clears the site's `_ga` cookies. No events are backfilled after acceptance. Staff sign-in opens a new document so public scripts are not carried into admin pages.

To preview the consent UI locally, run `npm run dev -- --webpack` and open `http://localhost:3000`. Development shows the same banner and footer settings, but never creates a tracker or loads Google's script, even after acceptance. If a previous local choice hides the banner, click **Analytics settings** in the footer to reopen it. Production and hosted preview deployments retain their normal tracking exclusions.

After deployment:

1. Visit the canonical site in a fresh browser session. Before acceptance, confirm there are no Google Analytics/tag requests or `_ga` cookies. Reject and refresh: the banner should stay closed and collection stay off.
2. Open **Analytics settings**, accept, and navigate between public pages. Use **Realtime** in Google Analytics (or Tag Assistant) to confirm page views. Inspect event URLs to confirm they contain no query strings or fragments. Browser privacy features and blockers, including Brave Shields, can prevent collection even after consent; use a browser profile that permits Analytics for this verification.
3. Submit a controlled test inquiry. Confirm one `generate_lead` event only after **Inquiry received**, without contact fields or questionnaire answers. Failed submissions must not produce this event. The test inquiry is a real database submission; use contact details you control.
4. Reject via the footer and confirm subsequent navigation produces no analytics requests. Visit `/admin/login` and verify the admin document loads no Google tag.
5. Once `generate_lead` appears in **Admin → Events**, mark it as a **key event** if you want inquiry conversions highlighted in reports. Standard reports can take time to populate.

Run the project's lint, typecheck, and build checks before deploying. Use the production verification steps above to check real collection after deployment.

## CRM bulk import

Administrators can open **Bulk upload** from Companies or Contacts. Download the CSV template, select or drop a CSV, and preview the counts and matches before importing. Add the two prepared CSVs together or one at a time.

Company is optional: leave **Company Name** blank in the template, or `company_key` blank in a prepared contact row. These contacts are saved without a company. For a prepared batch containing only unassigned contacts, keep `companies.csv` with its header row and no company rows. Apply the optional-company migration before importing these contacts.

In the standard CSV template, only **Full Name** needs a value. Job Title and Location can be left blank, along with the other optional fields. Keep all template column headers in the file.

Contacts have an optional **Tag** (up to 100 characters), stored in `contacts.tag`. Apply the optional-tag migration before deploying this change. The downloaded template includes Tag; Niche is accepted as an alternative header for that column. Older templates without either column still work. Prepared `contacts.csv` files can include an optional `tag` column. Repeat imports fill a missing tag on a matched contact and preserve an existing tag and other staff edits.

Run the import behavior checks with `node --conditions=react-server --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test tests/crm-import.test.mjs`.

Use Node.js 22.18 or newer. Set `DATABASE_URL` for the intended database and keep the prepared `companies.csv` and `contacts.csv` in the same local directory. The default command checks for existing records and reports conflicts in a read-only transaction.

```sh
npm run crm:import -- --directory /path/to/prepared-csvs
```

Once the dry run is clear, add `--apply` to run the same checks and write the batch in one transaction. Use `--validate-only` to check the files without connecting to the database.

## Admin email

1. Apply the email migrations and set `EMAIL_ENCRYPTION_KEY` in the server environment. Generate a key with `openssl rand -base64 32` and keep the same key across deploys. Replacing it requires re-entering each mailbox password.
2. Sign in as an administrator and open **Tools → App Configuration → Email**. Add a Porkbun hosted mailbox with its mailbox password, then use **Test connection** to verify both IMAP and SMTP from the deployed server. The Porkbun preset uses IMAP 993 over TLS and SMTP 587 with STARTTLS. The first enabled mailbox opens by default.
3. Under **Templates**, save one HTML layout with `{{body}}` where the editable message belongs. Use inline CSS to style that part of the layout and optionally save a starting subject or message. **Tools → Email** opens the mail client in a new tab. Compose shows the selected template around your message as you type. Only the message body is editable in the layout.
4. Send a test email to controlled Gmail, Outlook, and Apple Mail inboxes. Check that the message appears once in Porkbun's Sent folder and that the layout holds on phone and desktop widths.
