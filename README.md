# House of Anime

[Film, photo-to-3D worker and product analytics](docs/STUDIO-OPERATIONS.md) · [Collector features](docs/COLLECTOR-FEATURES.md) · [Commercial release gates](docs/READINESS.md)

**Local sandbox only. Production decision is NO-GO.** The repository was empty when work began. This is a new implementation with synthetic records, a dedicated PostgreSQL container, concept visuals and local simulators by default. Razorpay test mode, Shiprocket read-only access and restricted Resend email are opt-in. No merchant account is connected.

[Readiness report](docs/READINESS.md) · [Merchant setup](docs/PROVIDERS.md) · [Screenshot gallery](docs/provider-evidence/gallery.html) · [QA evidence](docs/provider-evidence) · [Artwork prompts](docs/ARTWORK.md)

## Run locally

The verified environment used macOS, Node 26, npm 11, Docker with PostgreSQL 17, and Google Chrome. Start Docker first. Run these commands from the project directory.

```sh
npm ci
npm run setup
npm run dev
```

Open [the exhibition](http://127.0.0.1:3410/). Use this exact origin because the API checks the request origin. The setup script binds PostgreSQL to loopback on 55473, creates the hoa-exhibition-data volume, provisions a local owner and seeds eight concept figures. The application connects as the non-superuser hoa. Keep the generated `.env.local` and `.local/` private and paired with this volume. Run `npm run worker` in another terminal for expiry, payment reconciliation, refunds and test mail. [Configure credentials](docs/PROVIDERS.md) before enabling any external service. Setup does not rotate an existing owner's password. Stop the web process with Control-C and stop the database with `docker stop hoa-exhibition-db`. Run setup again to restart it.

## Try the store

- Search for Itachi, switch gallery views, inspect the image or add it to the bag. Guest wishlists and bags use this browser. Signed-in wishlists are in PostgreSQL. Sign in before purchasing to retain history on your account.
- Use sample details only. An example is Aki Test, aki@example.test, 9000000000, 15 Sample Street, Meerut, Uttar Pradesh, 250001. The seed code SHELF10 discounts an eligible ₹2,000+ order by 10% until its local expiry or use limit. Shipping is ₹99 below ₹3,000 and included above that threshold, measured before discounts. These rules are examples.
- Place a test order. Confirmation and tracking are available through the account menu. A guest can see purchases for the lifetime of that browser session, up to 12 hours. A verified account can recover matching guest purchases with a fresh code. In local mode the latest verification message is in `.local/mail/`. Only use synthetic details and test instruments.
- Open [owner operations](http://127.0.0.1:3410/admin) in a separate private window. Read OWNER_EMAIL and OWNER_PASSWORD locally from `.local/provision.env`. Add OWNER_TOTP_SECRET from `.env.local` as a time-based authenticator entry, SHA-1, six digits, 30 seconds. Use each code once. The storefront links to owner sign-in. On the loopback demo, setting `LOCAL_OWNER_PASSWORD_ONLY=1` enables password-only owner login. Hosted setups use the authenticator. Do not share these credentials.
- Inventory → New figure creates a draft unless Published is checked. Provide a JPEG, PNG or WebP under 2 MiB and 16 megapixels. Inventory adjustments are recorded. Orders → select an order → confirm each action. Paid orders can be packed, shipped and delivered. Cancellation before shipment and a confirmed return after delivery trigger full refunds in the selected test mode. Mark damaged items for quarantine to prevent restocking. Double-check the item physically before recording a return.
- The collection shelf lists currently published figures from delivered orders. Historical receipts retain the order snapshot. The owner's net payment total includes shipping and excludes refunded orders.

## Reproduce QA

Use the separate, disposable hoa_test database. The browser suite creates synthetic accounts, orders and products. For repeatable evidence, start each UI run with clean fixtures. The reset script **deletes only the sandbox test tables** in hoa_test, never the preview database. Do not run tests concurrently with the reset or a recovery rehearsal.

```sh
npm run setup:test
sh scripts/reset-tests.sh
npm run typecheck
npm test
sh scripts/reset-tests.sh
npm run build
npm run server:test
```

In another terminal run the following. The browser expects the optimized build on port 3411 and an installed Chrome. The scripts write synthetic screenshots to the directory selected by REVIEW_DIR. Close the test server after the checks.

```sh
export REVIEW_DIR=docs/provider-evidence/views
npm run audit:ui
npm run interactions
npm run performance
npm run recovery
npm audit --omit=dev
```

The recovery rehearsal creates a private dump of hoa_test in .local, restores it into a new scratch database, compares selected totals and drops the scratch copy. Protect or remove your own test dumps when no longer needed. Run `npm run cleanup` manually to expire up to 50 pending reservations in the preview and remove expired sessions and rate windows. The worker requires a running foreground process. No background supervisor is installed.

For the isolated provider browser test, stop the 3411 server and run `sh scripts/reset-tests.sh` followed by `npm run server:fixtures`. In a second terminal run `npm run test:providers`. This uses port 3412, an intercepted checkout script and mocked provider servers. Stop that server after testing. The simulators and mock transports require no merchant keys.

## Project map

| Path | Responsibility |
| --- | --- |
| app/[[...path]]/page.tsx | Dynamic server-rendered routes, access-aware data and metadata |
| app/store.tsx, showroom.tsx, ui.tsx | Navigation, storefront, gallery, saved items and shared controls |
| app/commerce.tsx, dashboard.tsx | Bag, checkout, account, order history and owner controls |
| app/api/store/route.ts | Same-origin JSON POST for registration, login, owner login, logout, save, quote, purchase, transition and edit |
| app/api/webhooks | Separate authenticated Razorpay test and Shiprocket callback routes |
| app/api/webhook/route.ts | Local signed receipt POST only. Requires x-sandbox-signature over the exact request body |
| app/media/[id]/route.ts | WebP retrieval for published, owned order or owner-accessible assets |
| lib | Database transactions, session identification, validation, stock, order, simulator and image processing |
| db/schema.sql and db/providers.sql | Local schema and grants. Uses psql variables and is designed for a dedicated cluster |
| scripts | Local setup, development seed, test reset, expiry and restore |
| tests | Real PostgreSQL, browser, keyboard, accessibility and local timing checks |

The server guard restricts this build to local mode and the named loopback databases. Leave that guard in place. A successful optimized build does not configure a commercial deployment. See the launch gates before planning staging.

## Persistent hosted simulator

Create a dedicated Neon Free project. In its connection dialog choose the database owner and disable connection pooling. Copy the direct PostgreSQL URL with its TLS options. On the Render service, open **Environment** and add `NEON_DATABASE_URL` as a private environment variable. Save and deploy the latest commit. The app initializes a fresh catalogue in the Neon database and keeps orders and accounts there across restarts. Keep the connection string out of source files and logs.

The hosted process forces simulator payments and shipping and uses local-only email. The Neon demo skips notification jobs and the periodic worker so idle database compute can suspend. The default Docker path still uses temporary storage when the variable is absent. Existing records from the temporary database are separate from the new catalogue.

## Hosted demo owner access

The Docker demo uses the dedicated owner account `owner@example.test`. Provision both runtime settings on Render before deploying. Keep the login password in a password manager and enrol the QR code privately in an authenticator app. Never add the password or the QR to Git.

- `DEMO_OWNER_PASSWORD_HASH` is the output of `hashPassword` from `lib/auth.ts` for a fresh, unique password. The app stores only its salted scrypt hash on Render.
- `OWNER_TOTP_SECRET` is the same 32-character Base32 key as the authenticator entry. Use SHA-1 with six digits and a 30-second period.

Keep both settings stable across deploys. Replacing the password hash invalidates prior owner sessions when the seed runs. Rotate both settings together if credentials are lost. Omitting both leaves hosted owner access unavailable. Hosted sign-in always requires the second factor. These settings do not enable persistent order storage.
