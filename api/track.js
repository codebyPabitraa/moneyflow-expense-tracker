/* /api/track — lightweight analytics for page views and app events.
 * POST { type, path, visitorId, meta }
 * Works for anonymous visitors too (visitorId is a random id stored in the browser).
 */
const auth = require('../lib/auth');
const { logEvent } = require('../lib/events');
const { readBody, sendJson, rateLimit, clientIp, trimStr } = require('../lib/util');

const ALLOWED = new Set(['pageview', 'view', 'event']);

module.exports = async function handler(req, res) {
  if ((req.method || 'GET').toUpperCase() !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
  const ip = clientIp(req);
  if (!rateLimit('track:' + ip, 120, 60 * 1000)) return sendJson(res, 429, { ok: false });
  try {
    const body = readBody(req);
    const type = String(body.type || 'pageview').toLowerCase();
    if (!ALLOWED.has(type)) return sendJson(res, 400, { error: 'Invalid type' });
    const user = await auth.getSessionUser(req);
    await logEvent({
      req,
      userId: user ? user.id : null,
      visitorId: trimStr(body.visitorId, 80),
      type,
      path: trimStr(body.path || '/', 200),
      meta: body.meta && typeof body.meta === 'object' ? body.meta : null
    });
    return sendJson(res, 200, { ok: true });
  } catch (e) {
    // Analytics must never break the app.
    return sendJson(res, 200, { ok: false });
  }
};
