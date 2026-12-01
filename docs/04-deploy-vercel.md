# 4. Run and deploy (Vercel)

## Run on your computer

Needs **Node.js 20 or newer**.

```bash
npm install
npm start          # http://localhost:4310
```

- Change the port with the `PORT` environment variable.
- Data is saved in `data/qalaika.sqlite` and photos in `uploads/`. Both are git-ignored.
- The first time, the database starts from `server/starter.sqlite` (the 3 designs, 8 affiliates, 1 order and the team logins).
- To start from the beginning, stop the server and delete the `data/` and `uploads/` folders.

## Put it online with Vercel

The whole app (API + photo server) runs as **one Vercel Function** (`api/index.js`). The pages are static files from `public/`. Vercel has no built-in database for this, so two small storage services are connected:

| What | Service | Why |
|---|---|---|
| The database (one SQLite file, saved after every change) | **Upstash Redis** | Fast, always up to date |
| Design photos | **Vercel Blob** (a **Public** store) | Made for files |

### Steps

1. Push the project to a **private** GitHub repository.
2. Vercel → **Add New → Project** → import the repo. Framework preset: **Other**. Leave the build command empty. Everything else comes from `vercel.json`.
3. Before the first deploy, open the project's **Storage** tab and:
   - **Create → Upstash Redis** (from the Marketplace) and connect it to the project. This adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` (the app also accepts `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`).
   - **Create → Blob**, choose **Public**, and connect it. This adds `BLOB_READ_WRITE_TOKEN`.
4. Add the environment variables below (Settings → Environment Variables).
5. **Deploy.** Open the address, sign in, choose your own password.
6. Open **Settings** and create or reset the team logins.

### Environment variables

| Name | Needed | What for |
|---|---|---|
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | **Yes** | Database (added by Upstash) |
| `BLOB_READ_WRITE_TOKEN` | **Yes** | Photos (added by Blob) |
| `SESSION_SECRET` | **Recommended** | Random text, 32+ characters. Signs login cookies. |
| `CRON_SECRET` | **Recommended** | Random text, 16+ characters. Lets Vercel's daily job run (see below). Vercel sends it as `Authorization: Bearer …`. |
| `IG_APP_ID`, `IG_APP_SECRET`, `IG_VERIFY_TOKEN` | For Instagram | See [Instagram Studio](03-instagram-studio.md) |
| `GROQ_API_KEY` | For AI | From [console.groq.com/keys](https://console.groq.com/keys) |
| `PUBLIC_URL` | Optional | Your site address, e.g. `https://qalaika.vercel.app` |

Make a random secret with: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

After adding or changing variables, **redeploy** (Deployments → ⋯ → Redeploy).

### What Vercel runs

| Item | What it does |
|---|---|
| `api/index.js` | The whole API and the photo server. `/api/*` and `/uploads/*` are rewritten to it in `vercel.json`. |
| Vercel Cron (`/api/cron/daily`, every day 03:00 UTC) | Renews the Instagram login, saves the day's follower count, and writes the weekly AI report on Mondays. Needs `CRON_SECRET`. |
| Upstash Redis | Holds the database file. |
| Vercel Blob | Holds design photos. |

### Which plan?

- Vercel's **Hobby** plan is free, but it is meant for **personal, non-commercial** use (check Vercel's current terms). Qalaika sells products, so **Pro** is the safe choice. Hobby also only allows cron jobs **once a day**, which is what this app uses.
- Upstash Redis and Vercel Blob have their own free tiers. Check their current limits when you create them.

### Install as an app

Once the site is online (https), phones and laptops can install it. See [User guide](02-user-guide.md#on-a-phone).

## Updating the live site

Push to the `main` branch. Vercel rebuilds by itself. Your data is **not** touched by a new deploy (it lives in Redis and Blob).

## Backup

- Use **Orders → Export CSV** regularly.
- The whole database is the Redis key `qalaika:db` (a base64 SQLite file). A developer can download it from the Upstash console.
- Photos are in the Blob store under `qalaika/`.

## Good to know

- Saves are **last write wins**. Two people saving in the same second can overwrite each other. This is fine for a small team.
- Vercel Functions accept request bodies up to **4.5 MB**. The browser shrinks photos to about 1600 px before uploading, so this is not a problem in normal use.
- The database file is stored as text in Redis. It is small now (a few hundred KB). If it grows to many MB (years of Instagram messages), move to a real database.
- The Vercel setup was tested here against **simulated** Upstash and Blob services, not your real accounts. Do one full check after the first deploy: sign in, add an order, upload a photo, reload, and confirm both are still there.
