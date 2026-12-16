import { HOLD_WORDS, SCAM_WORDS } from './wordlist.ts';

/**
 * Rules every message and visitor name passes before anything else (plan: "Messages cannot
 * contain links or phone numbers"). Runs in the browser for instant feedback and again in
 * the Worker, which is the one that counts. OpenAI moderation runs after this, in the Worker.
 */

export const MESSAGE_MAX = 500;
export const NAME_MAX = 40;

export type RejectReason = 'empty' | 'too_long' | 'name_too_long' | 'link' | 'phone';
export type HoldReason = 'word_list' | 'scam_words';

export type ScreenResult =
  | { ok: true; text: string; name: string | null; hold: HoldReason | null }
  | { ok: false; reason: RejectReason };

/** Unicode-normalise, drop control and zero-width characters, tidy spacing. */
export function normalizeText(input: string): string {
  return input
    .normalize('NFKC')
    .replace(/[​-‍⁠﻿]/g, '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** TLDs that almost never appear as ordinary words after a missing space. */
const PLAIN_TLDS =
  'com|net|org|ph|io|info|biz|xyz|site|online|shop|store|vip|cc|tk|ly|gl|gg|uk|asia|ws|click|icu|website';
/** Short or common-word TLDs: only treated as links with a path, subdomain, or known shortener. */
const WORD_TLDS = 'co|me|to|us|tv|live|app|dev|top|club|page|link|lol|fun|space';

const LINK_PATTERNS: RegExp[] = [
  /\b(?:https?|ftp):\/\//i,
  /\bwww\.[a-z0-9-]/i,
  new RegExp(`\\b[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.(?:${PLAIN_TLDS})(?![a-z0-9])`, 'i'),
  new RegExp(`\\b[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.(?:${WORD_TLDS})(?=[/?#])`, 'i'),
  new RegExp(`\\b[a-z0-9-]+(?:\\.[a-z0-9-]+)+\\.(?:${WORD_TLDS})(?![a-z0-9])`, 'i'),
  /\b(?:(?:t|fb|wa|m)\.me|(?:g|t)\.co|youtu\.be|linktr\.ee)(?![a-z0-9])/i,
  /\bdot\s*(?:com|ph|net|org)\b/i,
];

const PHONE_PATTERNS: RegExp[] = [
  // Philippine mobiles: 0917 123 4567, +63 917-123-4567, 639171234567
  /(?:\+?63|\b0)[\s.-]?9\d{2}[\s.-]?\d{3}[\s.-]?\d{4}\b/,
  // Any run of 10 or more digits, allowing single separators between them
  /\d(?:[\s.-]?\d){9,}/,
  // Seven or more digits in a row (landlines). Years like "2011 – 2026" stay allowed.
  /\d{7,}/,
];

export const hasLink = (text: string): boolean => LINK_PATTERNS.some((re) => re.test(text));
export const hasPhone = (text: string): boolean => PHONE_PATTERNS.some((re) => re.test(text));

function matchesAny(text: string, words: readonly string[]): boolean {
  const haystack = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  return words.some((word) => haystack.includes(` ${word} `));
}

export function holdReason(text: string): HoldReason | null {
  if (matchesAny(text, SCAM_WORDS)) return 'scam_words';
  if (matchesAny(text, HOLD_WORDS)) return 'word_list';
  return null;
}

export function screenMessage(rawText: unknown, rawName?: unknown): ScreenResult {
  const text = normalizeText(typeof rawText === 'string' ? rawText : '');
  const nameText = normalizeText(typeof rawName === 'string' ? rawName : '').replace(/\n/g, ' ');
  const name = nameText === '' ? null : nameText;

  if (text === '') return { ok: false, reason: 'empty' };
  if ([...text].length > MESSAGE_MAX) return { ok: false, reason: 'too_long' };
  if (name && [...name].length > NAME_MAX) return { ok: false, reason: 'name_too_long' };

  const combined = name ? `${name}\n${text}` : text;
  if (hasLink(combined)) return { ok: false, reason: 'link' };
  if (hasPhone(combined)) return { ok: false, reason: 'phone' };

  return { ok: true, text, name, hold: holdReason(combined) };
}
