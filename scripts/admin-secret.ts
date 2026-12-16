/**
 * Makes an admin's authenticator secret: `npm run admin:secret -- you@example.com`.
 *
 * Prints the line to add to SUPERADMINS or MODERATORS (admin/.dev.vars locally, admin Worker secrets in
 * production) and the setup key to type into an authenticator app (Google Authenticator,
 * Microsoft Authenticator, 1Password, Aegis and others: "enter a setup key"). The secret
 * never leaves this machine; keep it only in those two places.
 */
import { base32Encode, currentTotp } from '../worker/totp.ts';

const email = process.argv[2]?.trim().toLowerCase();
if (!email || !/^[^\s@:,]+@[^\s@:,]+\.[a-z]{2,}$/i.test(email)) {
  console.error('Usage: npm run admin:secret -- you@example.com');
  process.exit(1);
}

const secret = base32Encode(crypto.getRandomValues(new Uint8Array(20)));
const label = encodeURIComponent(`Alitaptap:${email}`);
const link = `otpauth://totp/${label}?secret=${secret}&issuer=Alitaptap&algorithm=SHA1&digits=6&period=30`;

console.log(`
Add this to SUPERADMINS or MODERATORS, the admin app's secrets (separate several with commas):

  ${email}:${secret}

In the authenticator app, add an account with a setup key:

  Account:   Alitaptap (${email})
  Key:       ${secret.match(/.{1,4}/g)!.join(' ')}
  Type:      time-based, 6 digits

or open this link on the phone, or turn it into a QR code to scan:

  ${link}

The app should show ${await currentTotp(secret)} right now (it changes every 30 seconds).
`);
