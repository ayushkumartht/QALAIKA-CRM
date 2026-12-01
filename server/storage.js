// Storage for the database snapshot and design photos.
//   Local (npm start):  files in ./data and ./uploads
//   Vercel:             database in Upstash Redis (REST), photos in Vercel Blob (public store)
// Vercel env vars (added by "Storage" > Create in the Vercel dashboard):
//   KV_REST_API_URL + KV_REST_API_TOKEN   (or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN)
//   BLOB_READ_WRITE_TOKEN
const fs = require('fs');
const path = require('path');

const ON_VERCEL = !!process.env.VERCEL;
const ROOT = path.join(__dirname, '..');

function localStore() {
  const dataDir = path.join(ROOT, 'data'), upDir = path.join(ROOT, 'uploads');
  fs.mkdirSync(dataDir, { recursive: true }); fs.mkdirSync(upDir, { recursive: true });
  const dbFile = path.join(dataDir, 'qalaika.sqlite');
  return {
    kind: 'local',
    async loadDb() { return fs.existsSync(dbFile) ? { bytes: new Uint8Array(fs.readFileSync(dbFile)), version: String(fs.statSync(dbFile).mtimeMs) } : null; },
    async version() { return fs.existsSync(dbFile) ? String(fs.statSync(dbFile).mtimeMs) : null; },
    async saveDb(bytes) { fs.writeFileSync(dbFile + '.tmp', Buffer.from(bytes)); fs.renameSync(dbFile + '.tmp', dbFile); return String(fs.statSync(dbFile).mtimeMs); },
    async putImage(name, buf) { fs.writeFileSync(path.join(upDir, name), buf); },
    async getImage(name) { const f = path.join(upDir, path.basename(name)); return fs.existsSync(f) ? fs.readFileSync(f) : null; },
    async delImage(name) { fs.rmSync(path.join(upDir, path.basename(name)), { force: true }); },
  };
}

function vercelStore() {
  const url = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/$/, '');
  const tok = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
  const DB = 'qalaika:db', VER = 'qalaika:dbv';
  const redis = async (cmds, path = '/pipeline') => {
    if (!url || !tok) throw new Error('Database storage is not connected. In Vercel: Storage > Create > Upstash Redis, then redeploy.');
    const r = await fetch(url + path, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(cmds), signal: AbortSignal.timeout(9000) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !Array.isArray(j)) throw new Error('Redis error ' + r.status + ' ' + ((j && j.error) || ''));
    for (const x of j) if (x && x.error) throw new Error('Redis: ' + x.error);
    return j.map((x) => x.result);
  };
  const blob = () => { try { return require('@vercel/blob'); } catch (e) { throw new Error('Photo storage is not available (@vercel/blob missing)'); } };
  const key = (name) => 'qalaika/' + path.basename(name);
  const TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif' };
  return {
    kind: 'vercel',
    async loadDb() {
      const [b64, v] = await redis([['GET', DB], ['GET', VER]]);
      return b64 ? { bytes: new Uint8Array(Buffer.from(b64, 'base64')), version: String(v || '0') } : null;
    },
    async version() { const [v] = await redis([['GET', VER]]); return v == null ? null : String(v); },
    async saveDb(bytes) { const r = await redis([['SET', DB, Buffer.from(bytes).toString('base64')], ['INCR', VER]], '/multi-exec'); return String(r[1]); },
    async putImage(name, buf) {
      await blob().put(key(name), buf, { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: TYPES[path.extname(name)] || 'application/octet-stream', cacheControlMaxAge: 31536000 });
    },
    async getImage(name) {
      try { const h = await blob().head(key(name)); const r = await fetch(h.url, { signal: AbortSignal.timeout(9000) }); return r.ok ? Buffer.from(await r.arrayBuffer()) : null; }
      catch (e) { if (e && /not.?found/i.test(e.name + ' ' + e.message)) return null; throw e; }
    },
    async delImage(name) { try { await blob().del(key(name)); } catch (e) { console.error('photo delete', e.message); } },
  };
}

module.exports = ON_VERCEL ? vercelStore() : localStore();
