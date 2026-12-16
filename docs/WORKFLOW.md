# Workflow

## Table/session lifecycle
- Admin/Manager creates a table.
- API creates a unique QR token. The QR opens `/customer/:token`.
- First scan starts one ACTIVE session for that table.
- Further scans of that table while ACTIVE join the same session.
- Every customer order creates a separate kitchen ticket, but its line items roll into the same session bill.
- Manager records payment and closes the session. The QR can then start a fresh session on the next scan.

## Roles
- ADMIN: all operational features plus creating Admin/Manager accounts.
- MANAGER: tables, menu, orders, payment and session close.
- No cashier or kitchen user role exists.

## Bill calculation
The starter calculates item subtotal and allows the manager to enter tax/discount at checkout via the API. Tax configuration and GST invoice formatting should be confirmed before live deployment.
