import { beforeEach, describe, expect, it } from 'vitest';
import { consumeGoogleRedirect, prepareGoogleRedirect } from '@/lib/googleOAuth';

const base = 'https://yardenrimon.github.io/community-goals/';

describe('return from Google sign-in', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('restores a QR invitation once without putting its token in the OAuth URL', () => {
    const callback = prepareGoogleRedirect(base, '#/join?token=test%2Btoken');
    expect(callback.href).toBe(base + '?google_callback=1');
    expect(consumeGoogleRedirect(new URL(callback))?.path).toBe('/join?token=test%2Btoken');
    expect(consumeGoogleRedirect(new URL(callback))?.path).toBe('/');
  });

  it.each(['/events/event-1/manage', '/events/event-1/manage?tab=stage4'])('restores %s after sign-in', (destination) => {
    const callback = prepareGoogleRedirect(base, '#' + destination);
    expect(consumeGoogleRedirect(callback)?.path).toBe(destination);
  });

  it('retains a short-code join after a canceled Google sign-in', () => {
    const callback = prepareGoogleRedirect(base, '#/join?code=TABLE-42');
    callback.hash = 'error=access_denied&error_description=cancelled';
    const result = consumeGoogleRedirect(callback);
    expect(result?.url.href).toBe(base);
    expect(result?.path).toBe('/join?code=TABLE-42');
  });

  it('leaves OTP URLs alone and rejects external destinations', () => {
    expect(consumeGoogleRedirect(new URL(base + '#access_token=example&type=magiclink'))).toBeNull();
    const callback = prepareGoogleRedirect(base, '#//example.com/join?token=example');
    expect(consumeGoogleRedirect(callback)?.path).toBe('/');
  });
});
