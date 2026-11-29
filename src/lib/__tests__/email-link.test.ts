import { describe, expect, it } from 'vitest';
import { prepareEmailRedirect, readEmailLink } from '@/lib/emailLink';

const base = 'https://yardenrimon.github.io/community-goals/';
const hash = 'b'.repeat(56);

describe('one-click email destination', () => {
  it.each([
    ['#/join?code=EV-7X2M', '/join?code=EV-7X2M'],
    ['#/join?token=some-table-token%2Bcode&code=ignored', '/join?token=some-table-token%2Bcode'],
    ['#/events/6a025320-bd00-44a7-bb33-8e24b28e0e78/manage', '/events/6a025320-bd00-44a7-bb33-8e24b28e0e78/manage'],
    [undefined, '/'],
  ])('restores %s in a browser without the original session', (start, expected) => {
    const sent = new URL(prepareEmailRedirect(base, start));
    expect(sent.search).toBe('');
    expect(sent.hash).toMatch(/^#\/email-sign-in\?/);

    // A newly opened tab has only the link URL and its fragment.
    const clicked = new URL(sent.href + '&email_token=' + hash);
    const result = readEmailLink(clicked.hash.split('?')[1]);
    expect(result).toEqual({ tokenHash: hash, nextPath: expected });
  });

  it('ignores redirects to arbitrary URLs and invalid sign-in tokens', () => {
    expect(prepareEmailRedirect(base, 'https://other.example/#/somewhere')).toBe(base + '#/email-sign-in?from=otp');
    expect(readEmailLink('?next=https://example.com&email_token=partial')).toEqual({ tokenHash: null, nextPath: '/' });
  });
});
