import { cookies } from 'next/headers';
import { currentMember } from './auth';
import { COMMISSIONER_COOKIE, TOKEN_HOURS, commissionerConfig, issueToken, pinMatches, verifyToken } from './commissionerToken.mjs';

// Who is acting on /commissioner: a signed-in member, a valid PIN token, or nobody.
// Every read and write on that page calls this itself; the proxy only lets the request through.
export async function commissionerAccess() {
  const member = await currentMember();
  if (member) return { kind: 'member', name: member };
  const config = commissionerConfig();
  if (!config) return null;
  const store = await cookies();
  return verifyToken(store.get(COMMISSIONER_COOKIE)?.value, config) ? { kind: 'commissioner' } : null;
}

export async function startCommissionerSession(pin) {
  const config = commissionerConfig();
  if (!config || !pinMatches(pin, config.pin)) return false;
  const store = await cookies();
  store.set(COMMISSIONER_COOKIE, issueToken(config), {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production',
    path: '/commissioner', maxAge: TOKEN_HOURS * 3600
  });
  return true;
}

export async function endCommissionerSession() {
  (await cookies()).delete({ name: COMMISSIONER_COOKIE, path: '/commissioner' });
}

export const pinConfigured = () => Boolean(commissionerConfig());
