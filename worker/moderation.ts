import { isTestMode, type AppEnv } from './env.ts';

export type ModerationResult = 'ok' | 'flagged' | 'unavailable';

type ModerationInput = string | { type: 'image_url'; image_url: { url: string } }[];

/**
 * OpenAI omni-moderation (free), for text and photos. Flagged content is held for a person
 * to look at rather than rejected outright, because grief can read like self-harm to a
 * classifier ("I wish I could go with you"), and a calm photo of a pet after it died can
 * read as violence. If the service can't be reached the content is held too. In test mode
 * with no key set (local development) it is skipped; in supabase mode a missing key holds
 * content for review rather than failing open.
 */
async function moderate(env: AppEnv, input: ModerationInput): Promise<ModerationResult> {
  if (!env.OPENAI_API_KEY) {
    if (isTestMode(env)) return 'ok';
    console.error('OPENAI_API_KEY is not set in supabase mode; holding content for review.');
    return 'unavailable';
  }
  try {
    const response = await fetch('https://api.openai.com/v1/moderations', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'omni-moderation-latest', input }),
      signal: AbortSignal.timeout(typeof input === 'string' ? 4000 : 8000),
    });
    if (!response.ok) return 'unavailable';
    const data = (await response.json()) as { results?: { flagged?: boolean }[] };
    return data.results?.[0]?.flagged ? 'flagged' : 'ok';
  } catch {
    return 'unavailable';
  }
}

export const moderateText = (env: AppEnv, text: string): Promise<ModerationResult> => moderate(env, text);

/** Checks the small copy of a photo: it shows the same picture and is cheapest to send. */
export function moderateImage(env: AppEnv, jpeg: Uint8Array): Promise<ModerationResult> {
  if (!env.OPENAI_API_KEY) {
    if (isTestMode(env)) return Promise.resolve('ok');
    console.error('OPENAI_API_KEY is not set in supabase mode; holding photo for review.');
    return Promise.resolve('unavailable');
  }
  let binary = '';
  for (let i = 0; i < jpeg.length; i += 0x8000) binary += String.fromCharCode(...jpeg.subarray(i, i + 0x8000));
  return moderate(env, [{ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${btoa(binary)}` } }]);
}
