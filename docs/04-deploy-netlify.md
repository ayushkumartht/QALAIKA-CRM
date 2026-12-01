# 4. Run and deploy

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

## Put it online with Netlify

The app runs as **one Netlify Function** plus static files. Data and photos are kept in **Netlify Blobs**, so you do not need a separate database.

1. Push this folder to a **private** GitHub repository.
2. Netlify → **Add new site → Import from Git** → pick the repo. All settings come from `netlify.toml`:
   - publish folder `public`
   - functions folder `netlify/functions`
   - Node 20
3. **Deploy.** Open the site address and sign in.
4. Set the environment variables below, then redeploy.
5. Sign in, set your own password, then open **Settings** and create or reset the team logins.

> Do **not** drag the folder into Netlify's web upload. That does not build functions. Use Git, or the CLI: `npm i -g netlify-cli` then `netlify deploy --prod`.

### Environment variables

Netlify → Site configuration → Environment variables.

| Name | Needed | What for |
|---|---|---|
| `SESSION_SECRET` | **Recommended** | A random text of 32+ characters. Signs the login cookies. Without it, a random one is made once and kept in the live database. |
| `IG_APP_ID` | For Instagram | Instagram app ID |
| `IG_APP_SECRET` | For Instagram | Instagram app secret (also protects the saved token) |
| `IG_VERIFY_TOKEN` | For Instagram | Secret text for webhook check |
| `PUBLIC_URL` | Optional | Your site address, used for the Instagram redirect |

Make a good `SESSION_SECRET` with: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

### What Netlify runs

| Item | What it does |
|---|---|
| `netlify/functions/api.js` | The whole API and the photo server. Reached through the `/api/*` and `/uploads/*` redirects in `netlify.toml`. |
| `netlify/functions/ig-daily.js` | Scheduled once a day (`@daily`). Renews the Instagram login and saves today's follower count. |
| Netlify Blobs | Stores the database file (`qalaika-data`) and design photos (`qalaika-images`). |

### Install as an app

Once the site is online (https), phones and laptops can install it. See [User guide](02-user-guide.md#on-a-phone).

## Updating the live site

Push to the `main` branch. Netlify rebuilds by itself. Your data is **not** touched by a new deploy.

## Backup

The live data is one SQLite file in Netlify Blobs. To keep a copy:

- Use **Orders → Export CSV** regularly.
- Or ask a developer to download the `qalaika-data` blob (`db`).

## Good to know

- Saves are **last write wins**. Two people saving at the same second can overwrite each other. This is fine for a small team editing at different moments.
- Photos are limited to **6 MB** each. The browser shrinks big photos to 1600 px before uploading.
