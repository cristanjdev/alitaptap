/**
 * Time-based one-time codes (RFC 6238), the 6-digit codes authenticator apps show: the
 * second factor for admins (plan: "admin accounts require two-factor sign-in").
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;

/** Base32 as authenticator apps write secrets (spaces and padding ignored). Null if not base32. */
export function base32Decode(text: string): Uint8Array<ArrayBuffer> | null {
  const clean = text.replace(/[\s=]+/g, '').toUpperCase();
  const out: number[] = [];
  let value = 0;
  let bits = 0;
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) return null;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 0xff);
    }
  }
  return new Uint8Array(out);
}

export function base32Encode(bytes: Uint8Array): string {
  let out = '';
  let value = 0;
  let bits = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(value >>> bits) & 31];
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** The link an authenticator app reads from a QR code to add the account. */
export const totpLink = (email: string, secret: string): string =>
  `otpauth://totp/${encodeURIComponent(`Alitaptap:${email}`)}?secret=${secret}&issuer=Alitaptap&algorithm=SHA1&digits=6&period=30`;

export const totpStep = (now: number = Date.now()): number => Math.floor(now / 1000 / STEP_SECONDS);

/** The code for one 30-second step: HMAC-SHA1 of the step number, truncated (RFC 4226). */
export async function totpAt(key: Uint8Array<ArrayBuffer>, step: number, digits = 6): Promise<string> {
  const counter = new Uint8Array(8);
  let rest = step;
  for (let i = 7; i >= 0; i--) {
    counter[i] = rest & 0xff;
    rest = Math.floor(rest / 256);
  }
  const hmacKey = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, counter));
  const offset = mac[mac.length - 1]! & 0x0f;
  const binary =
    ((mac[offset]! & 0x7f) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!;
  return String(binary % 10 ** digits).padStart(digits, '0');
}

/** The current code, for the tests. */
export async function currentTotp(secret: string, now: number = Date.now()): Promise<string | null> {
  const key = base32Decode(secret);
  return key && key.length >= 10 ? totpAt(key, totpStep(now)) : null;
}

/**
 * The 30-second step the code belongs to, when it is the current one or the one either side
 * (phone clocks drift); null when it matches none. Callers refuse a step used before.
 */
export async function matchTotp(secret: string, code: string, now: number = Date.now()): Promise<number | null> {
  const key = base32Decode(secret);
  if (!key || key.length < 10 || !/^\d{6}$/.test(code)) return null;
  const step = totpStep(now);
  let match: number | null = null;
  for (const candidate of [step - 1, step, step + 1]) {
    // Every candidate is checked, so the time taken says nothing about which one matched.
    if ((await totpAt(key, candidate)) === code) match = candidate;
  }
  return match;
}

/** True when the code is the current one or the one either side. */
export async function checkTotp(secret: string, code: string, now: number = Date.now()): Promise<boolean> {
  return (await matchTotp(secret, code, now)) !== null;
}
