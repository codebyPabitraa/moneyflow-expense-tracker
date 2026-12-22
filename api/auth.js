/* /api/auth — accounts & sessions.
 * GET            -> current user (or null) + deployment info
 * POST {action}  -> register | login | logout
 */
const db = require('../lib/db');
const auth = require('../lib/auth');
const { logEvent } = require('../lib/events');
const { readBody, sendJson, rateLimit, clientIp, isEmail, trimStr } = require('../lib/util');

module.exports = async function handler(req, res) {
  const method = (req.method || 'GET').toUpperCase();

  if (method === 'GET') {
    try {
      const user = await auth.getSessionUser(req);
      return sendJson(res, 200, {
        ok: true,
        user,
        db: db.driver(),
        cloud: true
      });
    } catch (e) {
      console.error('auth GET failed', e);
      return sendJson(res, 200, { ok: false, user: null, error: 'Database unavailable', detail: e.message });
    }
  }

  if (method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });

  const body = readBody(req);
  const action = String(body.action || '').toLowerCase();
  const ip = clientIp(req);

  try {
    if (action === 'register') {
      if (!rateLimit('register:' + ip, 10, 10 * 60 * 1000)) return sendJson(res, 429, { error: 'Too many attempts. Try again in a few minutes.' });
      const email = trimStr(body.email, 254).toLowerCase();
      const password = String(body.password || '');
      const name = trimStr(body.name, 80);
      if (!isEmail(email)) return sendJson(res, 400, { error: 'Please enter a valid email address.' });
      if (password.length < 8) return sendJson(res, 400, { error: 'Password must be at least 8 characters.' });

      const existing = await db.get('SELECT id FROM users WHERE email = ?', [email]);
      if (existing) return sendJson(res, 409, { error: 'An account with this email already exists. Please sign in.' });

      const countRow = await db.get('SELECT COUNT(*) AS n FROM users');
      const isFirstUser = Number(countRow && countRow.n) === 0;
      const role = (isFirstUser || auth.adminEmails().includes(email)) ? 'admin' : 'user';
      const id = db.uid();
      const now = db.nowIso();
      await db.run(
        'INSERT INTO users (id, email, name, password_hash, role, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, email, name, auth.hashPassword(password), role, now, now]
      );
      await auth.createSession(id, req, res);
      await logEvent({ req, userId: id, visitorId: body.visitorId, type: 'register', path: '/api/auth', meta: { role } });
      const user = { id, email, name, role, createdAt: now, lastLoginAt: now };
      return sendJson(res, 201, { ok: true, user });
    }

    if (action === 'login') {
      if (!rateLimit('login:' + ip, 20, 10 * 60 * 1000)) return sendJson(res, 429, { error: 'Too many attempts. Try again in a few minutes.' });
      const email = trimStr(body.email, 254).toLowerCase();
      const password = String(body.password || '');
      if (!email || !password) return sendJson(res, 400, { error: 'Email and password are required.' });
      const row = await db.get('SELECT * FROM users WHERE email = ?', [email]);
      if (!row || !auth.verifyPassword(password, row.password_hash)) {
        return sendJson(res, 401, { error: 'Invalid email or password.' });
      }
      const now = db.nowIso();
      await db.run('UPDATE users SET last_login_at = ? WHERE id = ?', [now, row.id]);
      await auth.createSession(row.id, req, res);
      await logEvent({ req, userId: row.id, visitorId: body.visitorId, type: 'login', path: '/api/auth' });
      return sendJson(res, 200, { ok: true, user: auth.publicUser(Object.assign({}, row, { last_login_at: now })) });
    }

    if (action === 'logout') {
      const user = await auth.getSessionUser(req);
      await auth.destroySession(req, res);
      if (user) await logEvent({ req, userId: user.id, visitorId: body.visitorId, type: 'logout', path: '/api/auth' });
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 400, { error: 'Unknown action' });
  } catch (e) {
    console.error('auth POST failed', e);
    return sendJson(res, 503, { error: 'Accounts are temporarily unavailable (database not reachable). Please try again later.' });
  }
};
