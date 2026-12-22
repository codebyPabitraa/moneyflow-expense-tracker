/* /api/admin — usage analytics for the app owner (admin only).
 * Access: signed-in user with role "admin", OR header `x-admin-key: <ADMIN_KEY>`.
 * GET -> totals, last-14-days series, user list, recent activity, recent chats.
 */
const db = require('../lib/db');
const auth = require('../lib/auth');
const { sendJson } = require('../lib/util');

function n(v) { return Number(v || 0) || 0; }

module.exports = async function handler(req, res) {
  if ((req.method || 'GET').toUpperCase() !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' });

  let user = null;
  try {
    user = await auth.getSessionUser(req);
  } catch (e) {
    console.error('admin session failed', e);
  }
  const adminKey = process.env.ADMIN_KEY;
  const headerKey = (req.headers && (req.headers['x-admin-key'] || '')) || '';
  const keyOk = !!adminKey && headerKey === adminKey;
  const isAdmin = (user && user.role === 'admin') || keyOk;
  if (!isAdmin) {
    return sendJson(res, 403, { error: 'Admin access required. Sign in with the admin account.' });
  }
  if (!user && !keyOk) return sendJson(res, 403, { error: 'Admin access required.' });

  try {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const todayStart = new Date(new Date(nowIso).setUTCHours(0, 0, 0, 0)).toISOString();
    const activeSince = new Date(now - 15 * 60 * 1000).toISOString();
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      days.push(d);
    }
    const from14 = new Date(new Date(nowIso).setUTCHours(0, 0, 0, 0) - 13 * 24 * 60 * 60 * 1000).toISOString();

    const [
      totalUsersRow, activeUsersRow, activeVisitorsRow,
      pvTodayRow, visTodayRow, chatsTodayRow, loginsTodayRow, signupsTodayRow,
      totalPvRow, totalVisRow, totalChatsRow,
      pvDailyRows, chatDailyRows, userDailyRows,
      usersRows, eventRows, chatRows
    ] = await Promise.all([
      db.get('SELECT COUNT(*) AS n FROM users'),
      db.get('SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE last_seen_at >= ? AND expires_at > ?', [activeSince, nowIso]),
      db.get('SELECT COUNT(DISTINCT visitor_id) AS n FROM events WHERE created_at >= ?', [activeSince]),
      db.get("SELECT COUNT(*) AS n FROM events WHERE type = 'pageview' AND created_at >= ?", [todayStart]),
      db.get("SELECT COUNT(DISTINCT visitor_id) AS n FROM events WHERE type = 'pageview' AND created_at >= ?", [todayStart]),
      db.get('SELECT COUNT(*) AS n FROM chat_logs WHERE created_at >= ?', [todayStart]),
      db.get("SELECT COUNT(*) AS n FROM events WHERE type = 'login' AND created_at >= ?", [todayStart]),
      db.get('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', [todayStart]),
      db.get("SELECT COUNT(*) AS n FROM events WHERE type = 'pageview'"),
      db.get("SELECT COUNT(DISTINCT visitor_id) AS n FROM events WHERE type = 'pageview'"),
      db.get('SELECT COUNT(*) AS n FROM chat_logs'),
      db.query("SELECT substr(created_at,1,10) AS day, COUNT(*) AS n, COUNT(DISTINCT visitor_id) AS visitors FROM events WHERE type = 'pageview' AND created_at >= ? GROUP BY substr(created_at,1,10)", [from14]),
      db.query('SELECT substr(created_at,1,10) AS day, COUNT(*) AS n FROM chat_logs WHERE created_at >= ? GROUP BY substr(created_at,1,10)', [from14]),
      db.query('SELECT substr(created_at,1,10) AS day, COUNT(*) AS n FROM users WHERE created_at >= ? GROUP BY substr(created_at,1,10)', [from14]),
      db.query(
        `SELECT u.id, u.email, u.name, u.role, u.created_at, u.last_login_at,
                (SELECT MAX(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS last_seen,
                (SELECT COUNT(*) FROM events e WHERE e.user_id = u.id AND e.type = 'pageview') AS pageviews,
                (SELECT COUNT(*) FROM chat_logs c WHERE c.user_id = u.id) AS chats,
                (SELECT COUNT(*) FROM user_data d WHERE d.user_id = u.id) AS has_data
         FROM users u ORDER BY u.created_at DESC LIMIT 100`
      ),
      db.query(
        `SELECT e.type, e.path, e.visitor_id, e.meta, e.created_at, u.email
         FROM events e LEFT JOIN users u ON u.id = e.user_id
         ORDER BY e.created_at DESC LIMIT 60`
      ),
      db.query(
        `SELECT c.question, c.mode, c.created_at, u.email
         FROM chat_logs c LEFT JOIN users u ON u.id = c.user_id
         ORDER BY c.created_at DESC LIMIT 20`
      )
    ]);

    const pvByDay = {}, chatByDay = {}, userByDay = {};
    (pvDailyRows || []).forEach(r => { pvByDay[r.day] = r; });
    (chatDailyRows || []).forEach(r => { chatByDay[r.day] = r; });
    (userDailyRows || []).forEach(r => { userByDay[r.day] = r; });

    const daily = days.map(day => ({
      date: day,
      pageviews: n(pvByDay[day] && pvByDay[day].n),
      visitors: n(pvByDay[day] && pvByDay[day].visitors),
      chats: n(chatByDay[day] && chatByDay[day].n),
      signups: n(userByDay[day] && userByDay[day].n)
    }));

    const users = (usersRows || []).map(u => ({
      id: u.id,
      email: u.email,
      name: u.name || '',
      role: u.role || 'user',
      createdAt: u.created_at,
      lastLoginAt: u.last_login_at || null,
      lastSeen: u.last_seen || null,
      pageviews: n(u.pageviews),
      chats: n(u.chats),
      hasData: n(u.has_data) > 0
    }));

    const events = (eventRows || []).map(e => {
      let meta = null;
      try { meta = e.meta ? JSON.parse(e.meta) : null; } catch (err) { meta = null; }
      return { type: e.type, path: e.path || '', visitorId: e.visitor_id || '', meta, createdAt: e.created_at, email: e.email || null };
    });

    const chats = (chatRows || []).map(c => ({
      question: String(c.question || '').slice(0, 200),
      mode: c.mode || '',
      createdAt: c.created_at,
      email: c.email || null
    }));

    return sendJson(res, 200, {
      ok: true,
      generatedAt: nowIso,
      db: db.driver(),
      totals: {
        users: n(totalUsersRow && totalUsersRow.n),
        activeUsers15m: n(activeUsersRow && activeUsersRow.n),
        activeVisitors15m: n(activeVisitorsRow && activeVisitorsRow.n),
        pageviewsToday: n(pvTodayRow && pvTodayRow.n),
        visitorsToday: n(visTodayRow && visTodayRow.n),
        chatsToday: n(chatsTodayRow && chatsTodayRow.n),
        loginsToday: n(loginsTodayRow && loginsTodayRow.n),
        signupsToday: n(signupsTodayRow && signupsTodayRow.n),
        pageviewsTotal: n(totalPvRow && totalPvRow.n),
        visitorsTotal: n(totalVisRow && totalVisRow.n),
        chatsTotal: n(totalChatsRow && totalChatsRow.n)
      },
      daily,
      users,
      events,
      chats
    });
  } catch (e) {
    console.error('admin handler failed', e);
    return sendJson(res, 500, { error: 'Could not load usage stats', detail: e.message });
  }
};
