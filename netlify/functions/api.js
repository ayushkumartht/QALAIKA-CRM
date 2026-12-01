// Netlify Function: the whole API (and image serving) runs through this one function.
const serverless = require('serverless-http');
const { connectLambda } = require('@netlify/blobs');
const app = require('../../server/app');

const handler = serverless(app, { binary: ['image/*'] });
exports.handler = async (event, context) => {
  if (event.blobs) connectLambda(event); // lets Netlify Blobs work inside this function (Netlify adds event.blobs)
  return handler(event, context);
};
