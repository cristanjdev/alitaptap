/** Password rules, shared by the forms and both Workers. */

/** For people who make or join memorials. Staff passwords are longer (admin/worker/passwords.ts). */
export const PASSWORD_MIN = 8;
/** Supabase hashes with bcrypt, which reads at most 72 bytes. */
export const PASSWORD_MAX_BYTES = 72;

export type PasswordProblem = 'too_short' | 'too_long' | 'is_email';

/** Why a new password is refused, or null when it will do. */
export function passwordProblem(password: string, email: string, min: number = PASSWORD_MIN): PasswordProblem | null {
  if ([...password].length < min) return 'too_short';
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) return 'too_long';
  const lower = password.toLowerCase();
  const address = email.trim().toLowerCase();
  const name = address.split('@')[0] ?? '';
  if (lower === address || (name.length >= 4 && lower.includes(name))) return 'is_email';
  return null;
}
