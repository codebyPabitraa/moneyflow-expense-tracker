/* /api/data — per-user financial state (stored as JSON in Postgres).
 * GET  -> { state, updatedAt } for the signed-in user
 * POST { state } -> upsert the signed-in user's state
 */
const db = require('../lib/db');
const auth = require('../lib/auth');
const { readBody, sendJson } = require('../lib/util');

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB (bill attachments are base64 in state)

module.exports = async function handler(req, res) {
  const method = (req.method || 'GET').toUpperCase();

  let session;
  try {
    session = await auth.getSession(req);
  } catch (e) {
    console.error('data session failed', e);
    return sendJson(res, 503, { error: 'Database unavailable', detail: e.message });
  }
  if (!session) return sendJson(res, 401, { error: 'Please sign in to use cloud sync.' });
  const user = session.user;

  try {
    if (method === 'GET') {
      const row = await db.get('SELECT state, updated_at FROM user_data WHERE user_id = ?', [user.id]);
      if (!row) return sendJson(res, 200, { ok: true, state: null, updatedAt: null });
      let state = null;
      try { state = JSON.parse(row.state); } catch (e) { state = null; }
      return sendJson(res, 200, { ok: true, state, updatedAt: row.updated_at });
    }

    if (method === 'POST' || method === 'PUT') {
      const body = readBody(req);
      const state = body.state;
      if (!state || typeof state !== 'object' || Array.isArray(state)) {
        return sendJson(res, 400, { error: 'state must be an object' });
      }
      const serialized = JSON.stringify(state);
      if (Buffer.byteLength(serialized, 'utf8') > MAX_BYTES) {
        return sendJson(res, 413, { error: 'Your data is too large to sync (limit 5 MB). Try removing large bill attachments.' });
      }
      const now = db.nowIso();
      await db.run(
        `INSERT INTO user_data (user_id, state, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET state = EXCLUDED.state, updated_at = EXCLUDED.updated_at`,
        [user.id, serialized, now]
      );
      return sendJson(res, 200, { ok: true, updatedAt: now });
    }

    return sendJson(res, 405, { error: 'Method not allowed' });
  } catch (e) {
    console.error('data handler failed', e);
    return sendJson(res, 500, { error: 'Could not access saved data', detail: e.message });
  }
};
