/* Small shared helpers for API handlers (works on Express and Vercel). */
const crypto = require('crypto');

function num(n) { const x = Number(n); return Number.isFinite(x) ? x : 0; }

function inr(n, cur) { return (cur || '₹') + Math.round(num(n)).toLocaleString('en-IN'); }

function sha256(s) { return crypto.createHash('sha256').update(String(s)).digest('hex'); }

function readBody(req) {
  if (!req || req.body === undefined || req.body === null) return {};
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch (e) { return {}; }
  }
  if (Buffer.isBuffer(req.body)) {
    try { return JSON.parse(req.body.toString('utf8')); } catch (e) { return {}; }
  }
  return req.body;
}

function sendJson(res, status, obj, headers) {
  if (headers) {
    for (const [k, v] of Object.entries(headers)) {
      if (Array.isArray(v)) v.forEach(x => res.setHeader(k, x));
      else res.setHeader(k, v);
    }
  }
  if (typeof res.status === 'function') {
    return res.status(status).json(obj);
  }
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(obj));
}

function clientIp(req) {
  const h = (req && req.headers) || {};
  const fwd = h['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  if (h['x-real-ip']) return String(h['x-real-ip']);
  const sock = req && (req.socket || req.connection);
  return (sock && sock.remoteAddress) || 'unknown';
}

function userAgent(req) {
  const h = (req && req.headers) || {};
  return String(h['user-agent'] || '').slice(0, 300);
}

function parseCookies(req) {
  const h = (req && req.headers) || {};
  const raw = h.cookie || '';
  const out = {};
  raw.split(';').forEach(part => {
    const i = part.indexOf('=');
    if (i < 0) return;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (!k) return;
    try { out[k] = decodeURIComponent(v); } catch (e) { out[k] = v; }
  });
  return out;
}

/* Basic in-memory rate limiter (per warm serverless instance / local server).
   Good enough as a first line of defence against abuse. */
const buckets = new Map();
function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now > b.reset) { b = { count: 0, reset: now + windowMs }; buckets.set(key, b); }
  b.count += 1;
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (now > v.reset) buckets.delete(k);
  }
  return b.count <= limit;
}

function isEmail(s) {
  return typeof s === 'string' && s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

function trimStr(v, max) {
  return String(v === undefined || v === null ? '' : v).trim().slice(0, max || 200);
}

module.exports = { num, inr, sha256, readBody, sendJson, clientIp, userAgent, parseCookies, rateLimit, isEmail, trimStr };
