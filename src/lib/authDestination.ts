/** Only known in-app destinations may survive authentication callbacks. */
export function normalizeAuthDestination(path: string): string | null {
  if (/^\/events\/[a-zA-Z0-9-]+\/manage(?:\?tab=stage4)?$/.test(path)) return path;
  const [pathname, search] = path.split('?');
  if (pathname !== '/join') return null;
  const params = new URLSearchParams(search);
  const token = params.get('token');
  const code = params.get('code');
  if (token) return '/join?' + new URLSearchParams({ token });
  return code ? '/join?' + new URLSearchParams({ code }) : null;
}
