import { createHmac, timingSafeEqual } from 'node:crypto';

// Commissioner access token: a signed, expiring cookie value. The key mixes the
// signing secret with the PIN, so rotating either one invalidates every token.
export const COMMISSIONER_COOKIE = 'commissioner_session';
export const TOKEN_HOURS = 12;
const PURPOSE = 'commissioner-lineups';
const VERSION = 1;

const encode = (value) => Buffer.from(value).toString('base64url');
const sign = (payload, secret, pin) => createHmac('sha256', `${secret}\n${pin}`).update(payload).digest('base64url');

export function commissionerConfig(env = process.env) {
  const pin = String(env.COMMISSIONER_PIN || '');
  const secret = String(env.COMMISSIONER_SECRET || '');
  return /^\d{4}$/.test(pin) && secret.length >= 16 ? { pin, secret } : null;
}

export function pinMatches(entered, pin) {
  const a = Buffer.from(String(entered ?? '').trim());
  const b = Buffer.from(String(pin));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function issueToken({ pin, secret }, now = Date.now()) {
  const payload = encode(JSON.stringify({ p: PURPOSE, v: VERSION, exp: now + TOKEN_HOURS * 3600 * 1000 }));
  return `${payload}.${sign(payload, secret, pin)}`;
}

export function verifyToken(token, config, now = Date.now()) {
  if (!config || typeof token !== 'string' || token.length > 512) return false;
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra !== undefined) return false;
  const expected = Buffer.from(sign(payload, config.secret, config.pin));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false;
  try {
    const body = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return body.p === PURPOSE && body.v === VERSION && Number.isFinite(body.exp) && body.exp > now;
  } catch {
    return false;
  }
}
