// Runs once a day on Netlify: refreshes the Instagram login and saves today's follower count.
const { connectLambda } = require('@netlify/blobs');
const { ensure, persist } = require('../../server/db');
const app = require('../../server/app');

exports.handler = async (event) => {
  if (event && event.blobs) connectLambda(event);
  await ensure();
  try { await app.insta.daily(); } catch (e) { console.error('instagram daily', e.message); }
  await persist();
  return { statusCode: 200, body: 'ok' };
};
