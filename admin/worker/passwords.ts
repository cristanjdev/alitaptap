import { passwordProblem as problemWith, type PasswordProblem } from '../../shared/passwords.ts';
import { isTestMode } from '../../worker/env.ts';
import { checkPassword as check, hasMockPassword, setPassword, type PasswordCheck } from '../../worker/passwords.ts';
import type { AdminEnv } from './env.ts';
import { DEV_MODERATOR, DEV_SUPERADMIN } from './staff.ts';

/**
 * Staff passwords: the shared ones (worker/passwords.ts) with a longer minimum. Staff set or
 * reset their own from the sign-in page with an email code plus their authenticator code;
 * nobody, superadmins included, can see or set someone else's.
 */

export { setPassword };

export const PASSWORD_MIN = 12;
/** Test mode only: the password the test staff share. */
export const DEV_PASSWORD = 'sample-password';

export const passwordProblem = (password: string, email: string): PasswordProblem | null => problemWith(password, email, PASSWORD_MIN);

export async function checkPassword(env: AdminEnv, email: string, password: string): Promise<PasswordCheck> {
  if (isTestMode(env) && !hasMockPassword(email) && (email === DEV_SUPERADMIN || email === DEV_MODERATOR)) {
    await setPassword(env, '', email, DEV_PASSWORD);
  }
  return check(env, email, password);
}
