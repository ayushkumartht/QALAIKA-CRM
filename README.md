# Qalaika CRM

Brand-themed CRM (crimson + white, Q. logo). Plain JS frontend in `public/`, API as one Netlify Function.
Data (SQLite) and design images are stored in Netlify Blobs when deployed, and in `data/` and `uploads/` locally.

## Run locally
```
npm install
npm start        # http://localhost:4310
```
Default login: admin@qalaika.com / qalaika123. Change it in Settings after first sign in.

## Deploy to Netlify
1. Put this folder in a GitHub repo (node_modules, data and uploads are git-ignored).
2. Netlify: Add new site > Import from Git > pick the repo. Settings come from `netlify.toml`
   (publish folder `public`, function `netlify/functions/api.js`). No environment variables needed.
3. Deploy, open the site URL and sign in. The first request loads the starting data from `server/starter.sqlite`.
4. Change the admin password in Settings.

Or with the CLI: `npm i -g netlify-cli`, then `netlify deploy --prod` from this folder.
Note: dragging the folder into the Netlify web UI does NOT build functions. Use Git or the CLI.

## Team logins
Admin: admin@qalaika.com / qalaika123.
Team (see Tasks + Leaderboard only): avika@qalaika.com / avika123, anshika@qalaika.com / anshika123, bhavya@qalaika.com / bhavya123.
Change them in Settings > Team logins > Reset password.

## Tasks and points
Admin gives a task (deadline + points). Team member opens it and clicks Mark as done. Admin approves (or sends back) and points are added:
early = base + up to 50%, on time = base, late = minus 25% of base per day late (max minus base).

## Adding a dress
Designs > + Add design. Drag and drop photos on the drop zone (big phone photos are resized automatically),
fill in details and costs, save. The first image is the cover.

## Notes
- Commission is a flat Rs per piece, set on each affiliate (default 200), earned when an order is Delivered.
- Saves are last-write-wins. Fine for a small team editing at different moments.
