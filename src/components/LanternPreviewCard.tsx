import type { ReactNode } from 'react';
import { useT } from '../i18n.ts';
import { goneNarrative, lifeYears } from '../lib/format.ts';
import { draftOf, type Fields } from './MemorialFields.tsx';

/**
 * Live memorial preview card: dusk Dagat sky with an overhead tree bough,
 * quiet fireflies, a hanging wooden-capped Capiz lantern framing the pet,
 * and a frosted 3-column metadata strip along the bottom.
 */
export function LanternPreviewCard({
  fields,
  media,
  className = 'make-preview',
}: {
  fields: Fields;
  media: ReactNode;
  className?: string;
}) {
  const { t, lang } = useT();
  const draft = draftOf(fields);
  const narrative = goneNarrative(t, fields.deathWording, draft.passed, lang, draft.passedYear);
  const yearsText = lifeYears(draft);
  const hasBorn = Boolean(draft.born || draft.bornYear);
  const hasPassed = Boolean(draft.passed || draft.passedYear);
  const yearsLabel =
    hasBorn && !hasPassed
      ? t('make.about.born')
      : !hasBorn && hasPassed
        ? t(`make.about.goneShort.${fields.deathWording === 'missing' ? 'missing' : 'passed'}`)
        : t('make.save.years');
  const kindValue = fields.breed.trim() || (fields.species ? t(`species.${fields.species}`) : '');
  const sexValue = fields.sex ? t(`sex.${fields.sex}`) : '';

  const facts: Array<{ label: string; value: string; placeholder: boolean }> = [
    {
      label: fields.breed.trim() ? t('make.about.breed') : t('make.save.kind'),
      value: kindValue || '—',
      placeholder: !kindValue,
    },
    {
      label: t('make.save.sex'),
      value: sexValue || '—',
      placeholder: !sexValue,
    },
    {
      label: yearsLabel,
      value: yearsText || '—',
      placeholder: !yearsText,
    },
  ];

  const hasName = Boolean(fields.name.trim());

  return (
    <aside className={className} aria-label={t('made.cardEyebrow')}>
      <svg className="lantern-preview-bough" viewBox="0 0 340 130" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
        <path d="M 346 20 Q 245 48 165 44 Q 95 40 28 60" stroke="#061822" strokeWidth="8.5" strokeLinecap="round" fill="none" />
        <path d="M 244 37 Q 272 19 302 12" stroke="#061822" strokeWidth="5" strokeLinecap="round" fill="none" />
        <ellipse cx="268" cy="24" rx="22" ry="8" transform="rotate(-16 268 24)" fill="rgba(42, 92, 68, 0.65)" />
        <ellipse cx="95" cy="44" rx="18" ry="7" transform="rotate(12 95 44)" fill="rgba(42, 92, 68, 0.55)" />
        <circle cx="58" cy="96" r="2.6" fill="#f4c95d" opacity="0.72" />
        <circle cx="284" cy="108" r="2.2" fill="#f4c95d" opacity="0.58" />
        <circle cx="266" cy="54" r="1.8" fill="#f4c95d" opacity="0.48" />
      </svg>

      <div className="lantern-preview-main">
        <div className="lantern-preview-string" aria-hidden="true" />
        <div className="lantern-preview-unit">
          <div className="lantern-preview-glow" aria-hidden="true" />
          <div className="lantern-preview-cap" aria-hidden="true" />
          <div className="lantern-preview-body">
            <div className="lantern-preview-media">{media}</div>
          </div>
          <div className="lantern-preview-cap" aria-hidden="true" />
        </div>

        <div className={hasName ? 'lantern-preview-name' : 'lantern-preview-name placeholder'}>
          {fields.name.trim() || t('make.yourPet')}
        </div>

        <p className={narrative.isPlaceholder ? 'lantern-preview-date placeholder' : 'lantern-preview-date'}>
          {narrative.text}
        </p>
      </div>

      <dl className="lantern-preview-strip">
        {facts.map((fact) => (
          <div key={fact.label} className="lantern-preview-cell">
            <dt>{fact.label}</dt>
            <dd className={fact.placeholder ? 'placeholder' : undefined}>{fact.value}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}
