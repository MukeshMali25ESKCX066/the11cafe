# The Elevene 11 Cafe — QR Ordering & Cafe Management System

A starter full-stack implementation for the cafe's **internal system**. The public marketing homepage is intentionally not included; the app opens on the login screen. The included circular logo is in `frontend/public/logo.png`.

## Included
- Admin and Manager roles only
- JWT-based login and protected dashboard routes
- Table creation and QR-code generation
- Table QR opens a customer menu
- Menu management with image uploads, editable categories and item stock controls
- One active customer session per table
- Customers can place multiple orders during that active session
- Every new order is added to the same running bill/session
- Kitchen/order status workflow
- Manager records payment and ends the session
- Seafoam/white visual theme

## Stack
- Frontend: React + Vite
- Backend: Node.js + Express
- Database: MySQL 8+
- Realtime-ready API structure (polling refresh in this starter; Socket.IO can be added next)

## Requirements
- Node.js 20+
- MySQL 8+

## Setup

### 1. Database
Create a MySQL database and import the schema:

```bash
mysql -u root -p < backend/sql/schema.sql
```

### 2. Backend
```bash
cd backend
cp .env.example .env
# Set DB credentials and JWT_SECRET in .env
npm install
npm run seed
npm run dev
```

Default seed accounts (change immediately after first login):
- Admin: `admin@elevene11.cafe` / `Admin@12345`
- Manager: `manager@elevene11.cafe` / `Manager@12345`

Backend runs at `http://localhost:5000`.
Menu item photos are stored in `backend/uploads/` and are limited to 5 MB per image.

### 3. Frontend
In another terminal:
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`.

Vite proxies `/api` requests to the backend.

## Google Review setup
1. In the dashboard, open **Settings & Google Review**.
2. Paste the cafe's Google review link (get it from the cafe's Google Business Profile).
3. Save the link and optionally generate/download a separate Google Review QR for table tents or receipts.
4. After the manager records payment and closes a customer session, the customer sees a **Leave us a Google Review** button.

## Customer QR testing
1. Login as Admin or Manager.
2. Open **Tables** and create a table.
3. Click **Generate QR** and print/download the QR.
4. Scan the QR using a phone on the same network.
5. For phone testing, set `VITE_PUBLIC_BASE_URL` to the computer's LAN URL in `frontend/.env`, and configure backend CORS if needed.
6. Place an order. Scan again from another phone to join the same active table session.
7. Manager marks orders ready, records payment, then chooses **End session**.

## Important notes before real cafe deployment
This is a functional starter/MVP, not a fully audited production POS. Before live commercial use:
- Change seeded passwords and set a long random JWT secret.
- Serve over HTTPS and configure a real domain.
- Configure tax rules and invoice numbering with your accountant.
- Add printer integration, payment gateway verification, audit logs, backups, rate limits and Socket.IO push notifications.
- Do not trust a browser's payment confirmation; verify gateway webhooks for online payments.
- QR codes are table identifiers. The backend only permits ordering while that table has an active session.
- Use a unique customer/session PIN or staff-assisted session start if you do not want anyone nearby joining an active table.

## Project structure
- `backend/` API, authentication, MySQL schema and seed script
- `frontend/` manager/admin dashboard and customer QR menu
- `docs/` workflow and deployment notes


### Customer repeat-order option
After the manager closes a paid table session, the customer's page shows the Google Review button and an **Order Again / Visit Again** option. If the customer is still at the cafe and taps it, the same permanent table QR page reloads and starts a fresh table session, allowing a new order. The previous bill/session remains closed.

### Customer-specific Google Review trigger
The review screen is shown only on the browser/device that actually placed at least one order in that table session. Each browser tab keeps a private session device token; the backend registers it only when an order is successfully placed. When Admin/Manager closes the paid session, that device detects the closure and displays the Google Review button. Other phones that only scanned the QR but did not order will not receive the review prompt. The customer browser must remain open and connected to the internet for the automatic screen transition.

If upgrading an existing database, run the updated `backend/sql/schema.sql` once so the `session_ordering_clients` table is created. `CREATE TABLE IF NOT EXISTS` makes this safe for existing data.
