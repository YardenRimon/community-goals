const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomChars(length: number): string {
  const arr = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < length; i += 1) {
      arr[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += CODE_ALPHABET[arr[i] % CODE_ALPHABET.length];
  }
  return out;
}

export function generateEventCode(prefix: 'EV' | 'MGR'): string {
  return `${prefix}-${randomChars(4)}`;
}

export function generateTableCodes(tableNumber: number): {
  participantJoinCode: string;
  facilitatorJoinCode: string;
} {
  return {
    participantJoinCode: `T${tableNumber}-${randomChars(3)}`,
    facilitatorJoinCode: `F${tableNumber}-${randomChars(3)}`,
  };
}

export function buildJoinUrl(params: { token?: string; code?: string }): string {
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://yardenrimon.github.io';
  const baseUrl = import.meta.env.BASE_URL || '/community-goals/';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const search = new URLSearchParams();
  if (params.token) {
    search.set('token', params.token);
  } else if (params.code) {
    search.set('code', params.code);
  }
  return `${origin}${normalizedBase}#/join?${search.toString()}`;
}
