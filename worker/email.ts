import { isTestMode } from './env.ts';

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers: Record<string, string>;
}

/** What sending needs: a Resend key and a sender on a domain verified with Resend. */
export interface EmailEnv {
  TEST_MODE?: boolean;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
}

/** Test mode keeps the emails it would have sent here, newest last. */
export const outbox: Email[] = [];

export const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Sends through Resend's batch API. Test mode keeps them in the outbox instead. */
export async function sendBatch(env: EmailEnv, emails: Email[], key: string): Promise<boolean> {
  if (isTestMode(env)) {
    outbox.push(...emails);
    outbox.splice(0, Math.max(0, outbox.length - 200));
    return true;
  }
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    console.warn('Emails are due but RESEND_API_KEY or EMAIL_FROM is not set; nothing sent.');
    return false;
  }
  let response: Response;
  try {
    response = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        // A retry of the same batch within 24 hours is not sent twice.
        'Idempotency-Key': key,
      },
      body: JSON.stringify(emails.map((email) => ({ from: env.EMAIL_FROM, ...email }))),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.error('Resend batch request failed', error);
    return false;
  }
  if (!response.ok) {
    console.error('Resend batch failed', response.status, (await response.text()).slice(0, 300));
    return false;
  }
  return true;
}
