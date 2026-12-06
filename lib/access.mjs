export function memberName(user) {
  if (!user?.email_confirmed_at || !user.email) return null;
  const name = user.app_metadata?.member_name;
  return name === 'Andrew' || name === 'Sam' ? name : null;
}

export function localMemberBypass(nodeEnv, hostname, name) {
  return nodeEnv !== 'production' && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(hostname)
    && (name === 'Andrew' || name === 'Sam') ? name : null;
}

export function sessionTokens(body) {
  const access_token = body?.access_token;
  const refresh_token = body?.refresh_token;
  return typeof access_token === 'string' && access_token.length > 0 && access_token.length <= 8192
    && typeof refresh_token === 'string' && refresh_token.length > 0 && refresh_token.length <= 8192
    ? { access_token, refresh_token } : null;
}

export function requiresMember(path, method, restricted) {
  if (path === '/login' || path === '/auth/confirm' || path === '/api/auth' || path.startsWith('/api/auth/')) return false;
  // The PIN page: its own reads and Server Actions check the commissioner token or a member
  // themselves (lib/commissionerAuth.js). Exact path only; no sibling or prefix match.
  if (path === '/commissioner') return false;
  if (path === '/api/shortlists') return true;
  if (path.startsWith('/api/cron/')) return false; // Authenticated by CRON_SECRET in the route.
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') return true;
  if (['/draft/board', '/api/draft-config', '/api/draft-picks'].includes(path)) return false;
  if (!restricted && ['/', '/scoreboard', '/api/live-stats'].includes(path)) return false;
  return true;
}

export function shouldVerifyUserInProxy(path, method, memberRequired) {
  return memberRequired || !path.startsWith('/api/') || !['GET', 'HEAD', 'OPTIONS'].includes(method);
}
