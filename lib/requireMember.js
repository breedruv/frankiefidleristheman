import { redirect } from 'next/navigation';
import { currentMember } from './auth';

/** Server pages call this first: the proxy is the first gate, this is the second. Returns the member name. */
export async function requireMember() {
  const member = await currentMember();
  if (!member) redirect('/login');
  return member;
}
