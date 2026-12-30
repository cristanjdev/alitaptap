import type { SentencePart } from '../lib/pet-sentence.ts';

/** An answer this short stays on one line. */
const WHOLE_LETTERS = 26;

/** A sentence with the family's answers in gold; a short answer stays on one line. */
export function GoldWords({ parts }: { parts: SentencePart[] }) {
  return parts.map((part, i) =>
    part.gold ? (
      <strong key={i} className={part.text.length <= WHOLE_LETTERS ? 'is-whole' : undefined}>{part.text}</strong>
    ) : (
      part.text
    ),
  );
}
