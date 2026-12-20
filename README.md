# The Elevene 11 Cafe — QR Ordering & Cafe Management System

A full-stack cafe website and management system. The public cafe homepage opens at `/`; staff can access the protected dashboard after signing in at `/login`.

## Included
- QR-based ordering, cart, active table sessions and combined session bills
- Sequential session-scoped Slip Nos. and independent kitchen orders
- Customer order tracking with server-timed preparation estimates and circular clock
- Kitchen accept, estimate, pause/resume, Ready and Served controls
- Customer cart reopens after a slip is served; the table session remains active
- Live Billing with payment verification and controlled session closing
- Customer Khata with customer records, due bills, payment collection and ledger history
- Admin/Manager dashboard, menu management, Indoor/Outdoor floor plan, table QR creation and sales reports
- Paginated historical order search, Asia/Kolkata daily reports, revenue/product analytics, calendar activity and filtered CSV exports
- Persistent live order, final-bill and cash-payment notifications with order approval and cash confirmation
- Optional authenticator-app two-factor authentication with encrypted secrets
- Google Review link configuration and customer payment flows

## Stack
- Frontend: React + Vite
- Backend: Node.js + Express
- Database: MySQL 8+
- Live updates: Socket.IO with polling fallback

## Requirements
- Node.js 20+
- MySQL 8+

## Setup

### 1. Database
Create the `elevene11_cafe` database, then import the schema:

```bash
mysql -u root -p -e "CREATE DATABASE elevene11_cafe CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
mysql -u root -p elevene11_cafe < backend/sql/schema.sql
```

### 2. Backend
```bash
cd backend
cp .env.example .env
# Set database credentials, JWT_SECRET, TOTP_ENCRYPTION_KEY, ADMIN_EMAIL and ADMIN_PASSWORD. Never commit actual credential values. The cafe owner configures UPI in Payment Settings; legacy `UPI_VPA` applies only to the primary cafe when no saved settings exist.
npm install
npm run migrate
npm run seed:homepage-menu
npm run seed
npm run dev
```

`ADMIN_EMAIL` is the admin login username. Set `ADMIN_PASSWORD` to a unique password of 12-72 UTF-8 bytes before running `npm run seed`. The script stores only a bcrypt hash and creates the admin only when that email does not already exist. Changing these environment values later does not reset or replace an existing account. A manager account is optional; set both `MANAGER_EMAIL` and `MANAGER_PASSWORD` to provision one.

`npm run seed:homepage-menu` adds the homepage's 49 menu items and 11 categories to the dashboard. It updates matching item details, prices, categories and images, while preserving stock availability and unrelated menu items. Existing item-specific images are used when present; otherwise, the importer uses an available homepage image for that category.

Run `npm run seed:homepage-menu -- --dry-run` to validate the catalog and image assets without writing to the database.

Backend runs at `http://localhost:5000`. Keep `TOTP_ENCRYPTION_KEY` private and stable; changing it makes existing authenticator secrets unreadable.

## Smart Menu Importer

From **Dashboard → Menu → Smart Import**, upload one `.xlsx` or `.csv` file, a `.zip` containing exactly one spreadsheet plus its product photos, or a folder containing one spreadsheet and the photos. The sheet needs **Name**, **Category**, and **Price** columns; **Short Description** is required before publishing, and **Image** is optional when photos can be matched by item name. Photos must be JPG, PNG, or WebP and no larger than 5 MB each.

Review the matched image and all five menu fields before publishing. Missing fields or photos block publishing until those rows are completed or excluded; duplicate existing items default to **Skip** and can be changed to **Update**. New categories are created on confirmation. The importer accepts up to 100 items per batch. Import History supports admin rollback: added items are taken out of stock and updated items are restored only if they have not changed since import.

`npm start` starts the API only. Run `npm run migrate` separately (and before deployment) to apply database migrations; Render is configured with `preDeployCommand: npm run migrate`.

### 3. Frontend
```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` and `/socket.io` to the backend.

## Homepage Google reviews

The homepage Reviews section displays only genuine reviews returned by Google Places API (New); it does not contain sample or manually invented reviews. Replace the `GOOGLE_PLACES_API_KEY` and `GOOGLE_PLACE_ID` placeholders in `backend/.env` and enable Places API (New) for the key. Keep the API key server-side and restrict it in Google Cloud. Until configured, the homepage explains that reviews are unavailable rather than showing fabricated content.

The existing Google review link in **Security** and the customer session-close review prompt remain unchanged. The homepage retains its original menu if the live catalog has not been imported yet, while still showing dashboard-only items. After homepage source changes, run `npm run build` from `frontend/homepage-source`; its build updates `frontend/public/homepage`. For Vercel, set the Root Directory to `frontend` so the static assets in `frontend/public/images` are included with the deployment.

Menu item photos uploaded in **Menu Management** are saved with the item and reused by the customer menu, cart, and homepage. Photos below 1024 px in either dimension show a quality warning but remain uploadable; images are contained at their original size without artificial upscaling or cropping. Replace low-resolution or already-cropped source photos with the original high-resolution image for best results. The homepage refreshes its live menu periodically. In Menu Management, select individual items or all visible items and use **Delete selected** to remove them; confirmation is required, and existing order records retain their saved item details.

## Customer Khata

Admin and Manager staff can open **Customer Khata** in the dashboard to search customers, view outstanding due, inspect bills and transactions, and collect partial or full payments. Customer names and mobile numbers are required; normalized mobile numbers are unique within each cafe. Customer and ledger data is scoped using the authenticated staff account's cafe ID.

From **Live Billing**, select **Add unpaid bill to Khata**, find or create the customer, then confirm the transfer. The bill becomes **DUE** (or **PARTIAL** if any amount was already received), the customer ledger receives an immutable debit, and the payment request is marked as due. The bill is not marked paid. Staff can then close that table session without clearing the customer debt.

When receiving a Khata payment, enter the amount and payment mode. Cash receipt or UPI/card/other payment must be verified before confirmation; a screenshot alone is not proof. Partial payments are allocated oldest-due-bill first, and the server rejects payments above the current balance. The ledger debit/credit totals are the source of truth for customer outstanding balances.

The notification centre keeps alerts in a persistent priority queue: session closure and payment alerts appear before new orders. Unresolved order, bill, payment and session-close alerts are repeated up to three times, 30 seconds apart; reminders stop as soon as the related action is completed. Notification sound previews and per-type mute controls are available from the notification bell. A partial table payment records the verified amount and transfers only the remainder to the selected customer's Khata.

The Admin **Payment Settings** page stores the cafe's UPI ID and payee name per cafe, and controls UPI QR, UPI-app links, cash, and amount-prefill options. Customer UPI links and QR codes use the final bill amount when amount-prefill is enabled. Customers may submit a UPI transaction reference or optional screenshot, but neither proves payment; staff must verify the actual bank credit. No payment gateway or automatic verification is used.

For an existing database, run `npm run migrate` from `backend` before starting the updated API. The migration adds notification reminder fields, UPI settings and customer transaction-reference storage alongside the customer/ledger tables and existing bill/status updates.

## Order tracking and billing

1. Login as Admin or Manager, create a table and generate its permanent QR.
2. Scan the QR and place an order. Each order receives its own Slip No. and opens the tracking page.
3. Kitchen staff accept the order and set the preparation estimate. They can pause/resume the timer, adjust ETA and explicitly mark the order Ready and Served.
4. Countdown expiry only displays an estimate warning; it never automatically marks an order Ready or Served. Serving one slip does not close the active table session.
5. After a slip is served, the customer can place another order in the same session and still track other active slips under **My Orders**.
6. Request the final bill to lock ordering. The customer sees one itemized bill for the table session, with individual slips.
7. Verify cash or actual bank/UPI credit in **Live Billing**. A payment screenshot is supporting evidence only.
8. A fully paid session or bill transferred to Khata can be closed by staff. Closing the session does not remove a Khata balance.

Customers can use **Download Bill (PDF)** and choose Save as PDF in the print dialog, or use **Print 80mm Slip** for a thermal printer.

## Order history and analytics

Admin and Manager staff can open **Order History**, **Daily Reports**, and **Analytics** from the dashboard sidebar. History is paginated and filterable by date, order status, payment status, method and search text. Date presets and custom date ranges use Asia/Kolkata boundaries; daily, weekly, monthly and calendar summaries are aggregated by the API rather than loading all orders into the browser.

Collected revenue includes recorded cash receipts and authorized payment rows (including verified UPI), while pending and rejected order-payment requests are reported separately. Cancelled orders are excluded from gross item sales and average order value. Item names and prices come from the saved order-item snapshot. Category snapshots are captured for new orders; legacy orders without a saved category use the currently linked menu category when available. Session-level tax, discount and final totals are displayed separately instead of being incorrectly assigned to individual orders.

Order History CSV is generated by a server-side streaming export and respects the active date, search, payment and order-status filters. Daily, weekly and monthly reports can also be exported from the aggregated report view. Run `npm run migrate` from `backend` before deploying this update; the migration adds only an item category snapshot column and indexes required for historical lookups.

## Deploy frontend to Vercel and API to Render

The repository includes `frontend/vercel.json` for the Vite single-page app and `render.yaml` for the Express API.

1. Create a hosted MySQL database and import `backend/sql/schema.sql`.
2. Configure `DATABASE_URL` in Render. For TLS, set `DB_SSL=true` and provide the database provider CA certificate via `DB_SSL_CA_PATH`. Set a persistent, private `TOTP_ENCRYPTION_KEY` in the API environment; `JWT_SECRET` is generated by Render.
3. In Vercel, set the project Root Directory to `frontend`.
4. Set `VITE_API_URL` to `https://<your-render-service>.onrender.com/api`.
5. Set Render `FRONTEND_URL` and `PUBLIC_BASE_URL` to your Vercel production origin.
6. Set Render's `ADMIN_EMAIL` and `ADMIN_PASSWORD` environment values before the one-time seed. Render runs `npm run migrate` as the pre-deploy command and starts the API with `node src/server.js`. It does not seed or migrate on every service restart. Run `npm run seed:homepage-menu` and `npm run seed` once in the backend for the deployed database only when initial seed data is needed.

Menu photos and payment proof images are stored on the API filesystem. Render's ephemeral filesystem can lose uploads after restart or redeploy; use persistent/object storage before relying on uploads in production.

## SEO testing

The frontend is a Vercel static deployment and the Express API is a separate Render service. Vercel routes page requests through `api/seo.js`, which injects server-rendered metadata into the built Vite `dist/index.html`; `/api/*` and `/uploads/*` remain proxied to Render. The public page aliases are `/`, `/order` (menu), `/about`, `/contact`, and `/offers` (menu/offers section). `/menu` remains the protected dashboard route.

To check the initial HTML locally after building:

```sh
cd frontend
npm run build
node --input-type=module -e "import { createServer } from 'node:http'; import seoHandler from './api/seo.js'; createServer(seoHandler).listen(4175, '127.0.0.1')"
```

In another terminal, confirm crawler metadata and discovery endpoints:

```sh
curl -A "facebookexternalhit/1.1" http://localhost:4175/order
curl http://localhost:4175/robots.txt
curl http://localhost:4175/sitemap.xml
npm run test:seo
```

The social preview is served as `https://the11.cafe/og-image.jpg`; favicon assets are served from the same origin. Vercel must be the deployment receiving `the11.cafe` traffic for its serverless metadata injection to run.

## Google Review

Admin and Manager users can add or update the Google review destination under **Dashboard → Security → Google review link**. The customer invoice also shows a review link when applicable. Automatic opening is subject to browser popup settings.

## Authenticator app security

Admin and Manager accounts can enable 2FA from **Dashboard → Security**. Recovery codes are shown once and stored only as hashes; authenticator secrets are encrypted using `TOTP_ENCRYPTION_KEY`. On existing databases, run the migration before starting the updated API. Keep the key stable and private.

## Important notes before real cafe deployment

This is a functional starter/MVP, not a fully audited production POS. Before live commercial use:
- Configure unique admin credentials through environment variables before seeding, and set a long random JWT secret. Never put actual credentials in source control.
- Serve over HTTPS and configure a real domain.
- Configure tax rules and invoice numbering with your accountant.
- Configure the merchant UPI ID in **Dashboard → Payment Settings**; this implementation does not use a payment gateway or automatic settlement webhook.
- Payment screenshots are supporting evidence only; never treat an upload as proof of payment.
- Add printer integration, payment audit logs and backups.
- QR codes identify tables. The backend only permits ordering while that table has an active session.

## Project structure
- `backend/` API, authentication, MySQL schema, migrations and seed script
- `frontend/` customer QR menu and manager/admin dashboard
- `docs/` workflow and deployment notes