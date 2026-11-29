import { normalizeAuthDestination } from './authDestination';

const EMAIL_CALLBACK_PATH = '/email-sign-in';

export function prepareEmailRedirect(base: string, joinHash?: string): string {
  const callback = new URL(base);
  const params = new URLSearchParams({ from: 'otp' });
  if (joinHash?.startsWith('#/join?')) {
    const access = new URLSearchParams(joinHash.slice('#/join?'.length));
    const token = access.get('token');
    const code = access.get('code');
    if (token) params.set('join_token', token);
    else if (code) params.set('join_code', code);
  }

  const destination = joinHash?.startsWith('#') ? normalizeAuthDestination(joinHash.slice(1)) : null;
  if (destination?.startsWith('/events/')) params.set('next', destination);

  callback.hash = EMAIL_CALLBACK_PATH + '?' + params.toString();
  return callback.href;
}

export function readEmailLink(search: string) {
  const params = new URLSearchParams(search);
  const candidate = params.get('email_token');
  const tokenHash = candidate && /^[A-Za-z0-9_-]{32,128}$/.test(candidate) ? candidate : null;
  const token = params.get('join_token');
  const code = params.get('join_code');
  const join = token ? new URLSearchParams({ token }) : code ? new URLSearchParams({ code }) : null;
  return {
    tokenHash,
    nextPath: join ? '/join?' + join.toString() : normalizeAuthDestination(params.get('next') ?? '') ?? '/',
  };
}
