/* Auth helpers: scrypt password hashing + DB-backed session cookies. */
const crypto = require('crypto');
const db = require('./db');
const { sha256, parseCookies, clientIp, userAgent } = require('./util');

const COOKIE = 'mf_session';
const SESSION_DAYS = 30;
const LAST_SEEN_THROTTLE_MS = 30 * 1000;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  try {
    const [scheme, salt, hash] = String(stored || '').split('$');
    if (scheme !== 'scrypt' || !salt || !hash) return false;
    const candidate = crypto.scryptSync(String(password), salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
  } catch (e) {
    return false;
  }
}

function isHttps(req) {
  const h = (req && req.headers) || {};
  const proto = String(h['x-forwarded-proto'] || '').split(',')[0].trim();
  return proto === 'https' || !!(req && req.socket && req.socket.encrypted);
}

function cookieHeader(req, value, maxAgeSec) {
  const parts = [
    `${COOKIE}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`
  ];
  if (isHttps(req)) parts.push('Secure');
  return parts.join('; ');
}

function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name || '',
    role: row.role || 'user',
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at || null
  };
}

async function createSession(userId, req, res) {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256(token);
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const expiresIso = new Date(now + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  // Opportunistic cleanup of expired sessions.
  try { await db.run('DELETE FROM sessions WHERE expires_at < ?', [nowIso]); } catch (e) { /* ignore */ }
  await db.run(
    'INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [tokenHash, userId, nowIso, nowIso, expiresIso, clientIp(req), userAgent(req)]
  );
  res.setHeader('Set-Cookie', cookieHeader(req, token, SESSION_DAYS * 24 * 60 * 60));
  return token;
}

function clearSessionCookie(req, res) {
  res.setHeader('Set-Cookie', cookieHeader(req, '', 0));
}

async function getSession(req) {
  try {
    const cookies = parseCookies(req);
    const token = cookies[COOKIE];
    if (!token) return null;
    const tokenHash = sha256(token);
    const nowIso = db.nowIso();
    const row = await db.get(
      `SELECT s.token_hash, s.expires_at, s.last_seen_at,
              u.id, u.email, u.name, u.role, u.created_at, u.last_login_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
      [tokenHash, nowIso]
    );
    if (!row) return null;
    // Refresh last_seen_at at most once per 30s.
    const lastSeen = Date.parse(row.last_seen_at || 0) || 0;
    if (Date.now() - lastSeen > LAST_SEEN_THROTTLE_MS) {
      try { await db.run('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?', [nowIso, tokenHash]); } catch (e) { /* ignore */ }
    }
    return { tokenHash, user: publicUser(row) };
  } catch (e) {
    return null;
  }
}

async function getSessionUser(req) {
  const s = await getSession(req);
  return s ? s.user : null;
}

async function destroySession(req, res) {
  try {
    const token = parseCookies(req)[COOKIE];
    if (token) await db.run('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]);
  } catch (e) { /* ignore */ }
  clearSessionCookie(req, res);
}

function adminEmails() {
  return String(process.env.ADMIN_EMAIL || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
}

module.exports = {
  COOKIE,
  hashPassword,
  verifyPassword,
  createSession,
  getSession,
  getSessionUser,
  destroySession,
  clearSessionCookie,
  publicUser,
  adminEmails
};
