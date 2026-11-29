import { normalizeAuthDestination } from './authDestination';

const CALLBACK_PARAM = 'google_callback';
const JOIN_KEY = 'community-goals:google-join';

export function prepareGoogleRedirect(baseUrl: string, joinHash?: string): URL {
  const callback = new URL(baseUrl);
  const join = joinHash && normalizeAuthDestination(joinHash.slice(1));
  if (join) {
    window.sessionStorage.setItem(JOIN_KEY, join);
  } else {
    try {
      window.sessionStorage.removeItem(JOIN_KEY);
    } catch {
      // Google sign-in from the home page has no join target to restore.
    }
  }
  callback.searchParams.set(CALLBACK_PARAM, '1');
  return callback;
}

export function consumeGoogleRedirect(url: URL) {
  if (url.searchParams.get(CALLBACK_PARAM) !== '1') return null;
  url.searchParams.delete(CALLBACK_PARAM);
  for (const param of ['error', 'error_code', 'error_description']) {
    url.searchParams.delete(param);
  }
  url.hash = '';
  let path: string | null = null;
  try {
    const savedPath = window.sessionStorage.getItem(JOIN_KEY);
    window.sessionStorage.removeItem(JOIN_KEY);
    if (savedPath) path = normalizeAuthDestination(savedPath);
  } catch {
    // A standalone sign-in still returns to the home page.
  }
  return { url, path: path ?? '/' };
}
