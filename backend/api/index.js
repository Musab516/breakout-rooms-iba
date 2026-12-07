// Vercel entry point. vercel.json rewrites every path to this function and passes the original path
// as ?__route=..., because the function itself receives the rewritten URL (/api). Restore it for Express.
require('dotenv').config();
const { validateSecrets } = require('../src/config/env');

validateSecrets();
const app = require('../src/app');

function restoreOriginalUrl(req) {
  const url = new URL(req.url, 'http://localhost');
  const route = url.searchParams.get('__route');
  if (route === null) return;
  url.searchParams.delete('__route');
  const query = url.searchParams.toString();
  req.url = `/${route.replace(/^\/+/, '')}${query ? `?${query}` : ''}`;
}

module.exports = (req, res) => {
  restoreOriginalUrl(req);
  return app(req, res);
};
