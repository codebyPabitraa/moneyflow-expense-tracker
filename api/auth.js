/* /api/auth — accounts & sessions.
 * GET            -> current user (or null) + deployment info
 * POST {action}  -> register | login | logout
 */
const crypto = require('crypto');
const db = require('../lib/db');
const auth = require('../lib/auth');
const { sendOtpEmail } = require('../lib/mail');
const { logEvent } = require('../lib/events');
const { readBody, sendJson, rateLimit, clientIp, isEmail, trimStr } = require('../lib/util');

function hashOtp(code) {
  return crypto.createHash('sha256').update(String(code)).digest('hex');
}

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

    if (action === 'send_otp') {
      if (!rateLimit('otp:' + ip, 8, 10 * 60 * 1000)) return sendJson(res, 429, { error: 'Too many OTP requests. Try again in a few minutes.' });
      const email = trimStr(body.email, 254).toLowerCase();
      const purpose = body.purpose === 'verify' ? 'verify' : 'reset';
      if (!isEmail(email)) return sendJson(res, 400, { error: 'Please enter a valid email address.' });
      if (purpose === 'reset') {
        const existing = await db.get('SELECT id FROM users WHERE email = ?', [email]);
        if (!existing) return sendJson(res, 200, { ok: true, message: 'If that email exists, a 6-digit OTP has been sent.' });
      }
      const code = String(crypto.randomInt(100000, 999999));
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      await db.run(
        'INSERT INTO otps (id, email, code_hash, purpose, expires_at, used, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
        [db.uid(), email, hashOtp(code), purpose, expiresAt, db.nowIso()]
      );
      const mailRes = await sendOtpEmail({ to: email, code, purpose });
      await logEvent({ req, visitorId: body.visitorId, type: 'otp_sent', path: '/api/auth', meta: { purpose, sent: mailRes.sent } });
      if (!mailRes.configured) {
        return sendJson(res, 200, {
          ok: true,
          mailConfigured: false,
          message: 'OTP generated (email provider not configured yet — add RESEND_API_KEY in Vercel to email users directly).'
        });
      }
      return sendJson(res, 200, { ok: true, mailConfigured: true, message: 'A 6-digit OTP has been sent to your email.' });
    }

    if (action === 'reset_password') {
      if (!rateLimit('reset:' + ip, 10, 10 * 60 * 1000)) return sendJson(res, 429, { error: 'Too many attempts. Try again later.' });
      const email = trimStr(body.email, 254).toLowerCase();
      const code = trimStr(body.code, 10);
      const newPassword = String(body.newPassword || '');
      if (!isEmail(email) || !code) return sendJson(res, 400, { error: 'Email and OTP code are required.' });
      if (newPassword.length < 8) return sendJson(res, 400, { error: 'New password must be at least 8 characters.' });
      const otpRow = await db.get(
        'SELECT * FROM otps WHERE email = ? AND purpose = ? AND used = 0 ORDER BY created_at DESC LIMIT 1',
        [email, 'reset']
      );
      if (!otpRow || otpRow.code_hash !== hashOtp(code) || new Date(otpRow.expires_at).getTime() < Date.now()) {
        return sendJson(res, 400, { error: 'Invalid or expired OTP code.' });
      }
      await db.run('UPDATE otps SET used = 1 WHERE id = ?', [otpRow.id]);
      const user = await db.get('SELECT id FROM users WHERE email = ?', [email]);
      if (!user) return sendJson(res, 404, { error: 'Account not found.' });
      await db.run('UPDATE users SET password_hash = ? WHERE id = ?', [auth.hashPassword(newPassword), user.id]);
      await db.run('DELETE FROM sessions WHERE user_id = ?', [user.id]);
      await logEvent({ req, userId: user.id, visitorId: body.visitorId, type: 'password_reset', path: '/api/auth' });
      return sendJson(res, 200, { ok: true, message: 'Password updated. Please sign in with your new password.' });
    }

    if (action === 'delete_account') {
      const user = await auth.getSessionUser(req);
      if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });
      await db.run('DELETE FROM user_data WHERE user_id = ?', [user.id]);
      await db.run('DELETE FROM sessions WHERE user_id = ?', [user.id]);
      await db.run('DELETE FROM users WHERE id = ?', [user.id]);
      await auth.destroySession(req, res);
      return sendJson(res, 200, { ok: true, message: 'Your account and saved data have been deleted.' });
    }

    return sendJson(res, 400, { error: 'Unknown action' });
  } catch (e) {
    console.error('auth POST failed', e);
    return sendJson(res, 503, { error: 'Accounts are temporarily unavailable (database not reachable). Please try again later.' });
  }
};
