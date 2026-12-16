/**
 * STARTER LIST: a native Filipino speaker should curate it before launch.
 * A match never rejects a message; it only holds it for a moderator, because the same
 * words can be affectionate in grief ("tangina, miss na kita"). Phrases are matched on
 * whole words after normalising case and spacing.
 */

export const HOLD_WORDS: readonly string[] = [
  // English
  'fuck', 'fucking', 'shit', 'bitch', 'asshole', 'bastard', 'kill yourself', 'kys',
  // Filipino
  'putang ina', 'putangina', 'tangina', 'tang ina', 'gago', 'gaga', 'ulol', 'ulul',
  'tarantado', 'punyeta', 'pakyu', 'bobo', 'hayop ka',
];

/** Words that often come with scams on memorial pages. Also held, never rejected. */
export const SCAM_WORDS: readonly string[] = [
  'gcash', 'send money', 'padala', 'pautang', 'loan', 'investment', 'invest now', 'crypto',
  'bitcoin', 'giveaway', 'promo code', 'dm me', 'message me', 'whatsapp', 'telegram', 'viber',
];
