/* MoneyFlow local server.
 * Serves the frontend from ./public and the same API handlers that run on Vercel (./api/*).
 * Run: npm start  (reads .env automatically)
 */
require('dotenv').config();
const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const API_ROUTES = ['auth', 'data', 'track', 'admin', 'chat', 'health'];
for (const name of API_ROUTES) {
  app.all('/api/' + name, require('./api/' + name));
}

app.get('/api', (req, res) => {
  res.json({
    ok: true,
    service: 'MoneyFlow API',
    endpoints: API_ROUTES.map(r => '/api/' + r)
  });
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

if (require.main === module) {
  app.listen(PORT, () => {
    let dbDriver = 'unknown';
    try {
      dbDriver = require('./lib/db').driver();
      if (!process.env.DATABASE_URL && !process.env.POSTGRES_URL) {
        console.log('Database: SQLite (./data/moneyflow.db). Set DATABASE_URL for Postgres.');
      } else {
        console.log('Database: Postgres');
      }
    } catch (e) { /* ignore */ }
    console.log(`MoneyFlow running at http://localhost:${PORT}`);
    console.log(`AI mode: ${(process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY) ? 'LLM via ' + (process.env.LLM_MODEL || 'default model') : 'rule-based (set GROQ_API_KEY in .env for LLM)'}`);
  });
}

module.exports = app;
