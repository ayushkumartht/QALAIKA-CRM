// Storage for the database snapshot and design images.
// Local: files in ./data and ./uploads.  Netlify: Netlify Blobs (persistent, no setup needed).
const fs = require('fs');
const path = require('path');

const ON_NETLIFY = !!(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY_BLOBS_CONTEXT);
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

function blobStore() {
  const { getStore } = require('@netlify/blobs');
  const data = () => getStore({ name: 'qalaika-data', consistency: 'strong' });
  const imgs = () => getStore({ name: 'qalaika-images', consistency: 'strong' });
  return {
    kind: 'netlify',
    async loadDb() {
      const r = await data().getWithMetadata('db', { type: 'arrayBuffer' });
      return r ? { bytes: new Uint8Array(r.data), version: r.etag } : null;
    },
    async version() { const m = await data().getMetadata('db'); return m ? m.etag : null; },
    async saveDb(bytes) { const r = await data().set('db', Buffer.from(bytes)); return r && r.etag; },
    async putImage(name, buf) { await imgs().set(name, buf); },
    async getImage(name) { const r = await imgs().get(path.basename(name), { type: 'arrayBuffer' }); return r ? Buffer.from(r) : null; },
    async delImage(name) { await imgs().delete(path.basename(name)); },
  };
}

module.exports = ON_NETLIFY ? blobStore() : localStore();
