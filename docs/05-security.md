# 5. Security

This page says what protects the CRM and what **you** must do.

## What you must do

1. **Keep the GitHub repo private.** It contains `server/starter.sqlite`, the starting data of your business.
2. **Choose your own password at first login.** Everyone is forced to, but do it properly: long, with letters and numbers.
3. **Send temporary passwords privately** (not in a group chat). They work once.
4. **Set `SESSION_SECRET`** in Vercel (see [Deploy](04-deploy-vercel.md)).
5. **Never share** `IG_APP_SECRET`. If it leaks, make a new one in the Meta app and press *Disconnect* then *Connect* in Instagram Studio.
6. **Remove logins** of people who leave the team (Settings → Team logins → Remove).

## Logins

| Protection | Detail |
|---|---|
| Passwords | Stored only as salted scrypt hashes. Nobody, including you, can read them. |
| First login | Every new, reset or starter login must set its own password before anything else opens. The server blocks all other requests until then. |
| Strength | 8 to 128 characters, letters and numbers, no "qalaika" or your name, different from the temporary one. |
| Lockout | 5 wrong passwords lock that email and device for 15 minutes. Fake `X-Forwarded-For` headers are ignored. |
| Sessions | A signed, HttpOnly, SameSite cookie (with Secure on https), valid 7 days. The cookie is tied to the current password, so **changing or resetting a password signs out every other device**. |
| Temporary passwords | Made by the server (random, strong), shown once, never stored in readable form. |
| Roles | Enforced on the server. A team member cannot read orders, savings, users or Instagram data even by calling the API directly. |

## Data and requests

| Protection | Detail |
|---|---|
| CSRF | State-changing requests from another website are blocked (`Sec-Fetch-Site` and `Origin` checks). |
| Input checks | Statuses, sizes, payments, channels, dates, months, URLs and amounts are validated. Only known values are saved. Text length is capped. Discounts cannot exceed the price. |
| Safe HTML | Everything shown from the database is escaped in the browser. |
| Uploads | Only real images are accepted (the first bytes of the file are checked, not just its name). Files get random names. Served images are sandboxed with their own policy. |
| CSV export | Cells starting with `=`, `+`, `-` or `@` are neutralised so Excel cannot run them as formulas. |
| Errors | The browser sees a short message. Details stay in the server log. |
| Headers | `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`. |

## Instagram

| Protection | Detail |
|---|---|
| Webhook | Every incoming call is checked with Instagram's `X-Hub-Signature-256` signature using the app secret. Wrong signatures get `401`. Duplicate events are ignored. |
| Token | Stored encrypted (AES-256-GCM) with a key made from `IG_APP_SECRET`. |
| Connect flow | A random `state` value protects the login redirect. |
| Access | Admin only. |

## Known limits

- **No second factor (2FA).** Not added yet. Instead there are strong passwords, lockout and forced first-login change. It can be added later.
- The lockout counter lives in server memory. On Vercel each warm instance counts separately, so the limit is a strong slowdown rather than an exact wall.
- Anyone with your Vercel, Upstash or GitHub account has full access. Protect those accounts with 2FA.
- Passwords once shared in chat should be considered used. They are one-time anyway.

## If something goes wrong

| Problem | What to do |
|---|---|
| A password was leaked | Settings → Reset password for that person. All their sessions end. |
| A phone with the CRM was lost | Change your password. All other devices are signed out. |
| Repo was public by mistake | Make it private. Reset all passwords. Create a new `SESSION_SECRET` and a new Instagram app secret. |
