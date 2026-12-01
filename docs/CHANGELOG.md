# Changelog

Newest first. Dates are all 2026-12-01 (built in one working session).

## Founder tools and reports
- **Today** desk: live numbers and a prioritised list of what needs you (pending and stuck orders, missing tracking, low or sold-out stock, overdue tasks, approvals, commission to pay, Instagram chats waiting, target pace).
- **WhatsApp** buttons on every order (4 ready messages) and a **printable invoice**.
- Instagram **Reports**: print / PDF report and 4 CSV downloads. **Create** tab: AI captions, reel ideas, stories, hashtags.
- **Brain** redesigned: clean light flow map with a summary strip, node cards, arrows and a Needs-attention filter.

## Brain: live neural map
- New **Brain** tab in Instagram Studio: a live flow graph of what the system sees, thinks and does, with pulses for real events, 24-hour counts, a live thinking feed and a safe Try-a-message dry run.
- Every decision is now recorded in `ig_trace` with its reason.

## Moved from Netlify to Vercel, and AI
- Hosting moved to **Vercel**: Express runs as one Vercel Function, database in **Upstash Redis**, photos in **Vercel Blob**, daily **Vercel Cron**. Netlify files removed.
- **AI (Groq)**: smart DM replies from the live catalogue and brand notes, with "Needs you" hand-off, daily caps and a test box; AI growth report with post ideas and a 7-day plan (also every Monday).
- Default AI model is `openai/gpt-oss-20b` because Groq's old Llama models were shut down in August 2026.
- The first-login password screen and login screens use block-print and mandala art.

## Instagram Studio
- Connect Instagram with Business Login; the token is stored encrypted and renews itself.
- Growth, Posts, Inbox, Automations and Setup tabs in a separate window.
- DM and comment webhooks with signature check; keyword, welcome, fallback and comment-to-DM rules; reply window and spam guards.
- Daily Vercel Cron job for token renewal, follower history and the Monday AI report.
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
- Node + Express API, SQLite (sql.js), storage in local files, or Upstash Redis + Vercel Blob online.
- Vercel entry point (`api/index.js`) and `vercel.json`.
- Starter database with the real designs, affiliates, first order and team.
- Project setup, README.

## History

The full commit list is in Git (`git log`).
