# Changelog

Newest first. Dates are all 2026-12-01 (built in one working session).

## Instagram Studio
- Connect Instagram with Business Login; the token is stored encrypted and renews itself.
- Growth, Posts, Inbox, Automations and Setup tabs in a separate window.
- DM and comment webhooks with signature check; keyword, welcome, fallback and comment-to-DM rules; reply window and spam guards.
- Daily Netlify job for token renewal and follower history.
- Shared helpers moved to `core.js`.

## Login and security
- First-login password screen with live checklist, clear errors and show/hide; Indian block-print and lotus mandala art behind login screens.
- Sessions tied to the password, CSRF protection, real-image uploads only, input validation, safe CSV export, no stack traces to the browser.
- One-time server-made passwords for new and reset logins; starter database rebuilt without secrets.
- CSP, HSTS and Permissions-Policy headers.
- Forced password change on first login, lockout after 5 wrong tries, 8+ character passwords.

## Mobile and app
- Sharp vector Q. logo on the landing page.
- Bottom tab bar on phones.
- Installable as an app (manifest, service worker, icons).

## Team features
- Tasks with deadline, points, start, mark done, approve, send back.
- Early, on-time and late points; Leaderboard with graphs.
- Team members see only Tasks, Leaderboard and their password page.
- Savings page (admin only).

## Brand and pages
- Qalaika brand theme: crimson linen, Inter text, Playfair logo, minimal graphs.
- Dashboard, Orders (search, CSV, new order), Designs (drag and drop photos), Affiliates (flat ₹ commission), Production, Payouts, Targets, Settings.
- Settings page redesigned; unused Customers page removed from the menu.

## Foundation
- Node + Express API, SQLite (sql.js), storage in local files or Netlify Blobs.
- Netlify Function wrapper and `netlify.toml`.
- Starter database with the real designs, affiliates, first order and team.
- Project setup, README.

## History

The full commit list is in Git (`git log`).
