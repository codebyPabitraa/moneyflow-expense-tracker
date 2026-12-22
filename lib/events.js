/* Analytics / activity logging helpers. Never throws — analytics must not break the app. */
const db = require('./db');
const { clientIp, userAgent, trimStr } = require('./util');

async function logEvent({ req, userId, visitorId, type, path, meta }) {
  try {
    await db.run(
      'INSERT INTO events (id, user_id, visitor_id, type, path, meta, ip, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        db.uid(),
        userId || null,
        trimStr(visitorId, 80) || null,
        trimStr(type, 40) || 'event',
        trimStr(path, 200) || null,
        meta ? JSON.stringify(meta).slice(0, 2000) : null,
        clientIp(req),
        userAgent(req),
        db.nowIso()
      ]
    );
  } catch (e) {
    console.error('logEvent failed:', e.message);
  }
}

async function logChat({ userId, question, answer, mode }) {
  try {
    await db.run(
      'INSERT INTO chat_logs (id, user_id, question, answer, mode, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [
        db.uid(),
        userId || null,
        trimStr(question, 2000),
        String(answer || '').slice(0, 6000),
        trimStr(mode, 40),
        db.nowIso()
      ]
    );
  } catch (e) {
    console.error('logChat failed:', e.message);
  }
}

module.exports = { logEvent, logChat };
