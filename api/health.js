/* /api/health — quick check that the API and database are alive. */
const db = require('../lib/db');
const { sendJson } = require('../lib/util');

module.exports = async function handler(req, res) {
  try {
    await db.get('SELECT 1 AS ok');
    return sendJson(res, 200, { ok: true, db: db.driver(), time: db.nowIso() });
  } catch (e) {
    return sendJson(res, 503, { ok: false, db: db.driver(), error: e.message });
  }
};
