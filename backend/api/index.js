// Vercel entry point: every /api/v1/* request is routed here (see vercel.json) and handled by the Express app.
require('dotenv').config();
const { validateSecrets } = require('../src/config/env');

validateSecrets();
module.exports = require('../src/app');
