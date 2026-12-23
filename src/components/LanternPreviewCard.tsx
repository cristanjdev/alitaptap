import type { ReactNode } from 'react';
import { placeName } from '../../shared/places.ts';
import { useT } from '../i18n.ts';
import { goneNarrative, longDate } from '../lib/format.ts';
import { draftOf, useParkFor, type Fields } from './MemorialFields.tsx';

/**
 * Live memorial preview card: dusk Dagat sky with a delicate botanical bough,
 * gently drifting fireflies, an heirloom hanging Capiz lantern (brass bail,
 * beveled walnut caps, subtle tassel) framing the pet, the serif name, and
 * the date narrative underneath.
 */
export function LanternPreviewCard({
  fields,
  media,
  className = 'make-preview',
  showDetails = false,
}: {
  fields: Fields;
  media: ReactNode;
  className?: string;
  /** Optional extra detail rows underneath (kept for compatibility). */
  showDetails?: boolean;
}) {
  const { t, lang } = useT();
  const park = useParkFor(fields.place);
  const draft = draftOf(fields);
  const narrative = goneNarrative(t, fields.deathWording, draft.passed, lang, draft.passedYear);
  const placeText = placeName(fields.place) || '';
  const bornText = draft.born ? longDate(draft.born, lang) : draft.bornYear ? String(draft.bornYear) : '';
  const adoptedText = draft.adopted ? longDate(draft.adopted, lang) : '';

  const detailRows: Array<{ label: string; value: string; placeholder: boolean }> = [
    { label: t('make.save.place'), value: placeText || '—', placeholder: !placeText },
    { label: t('make.save.park'), value: park?.name || '—', placeholder: !park?.name },
    { label: t('make.about.born'), value: bornText || '—', placeholder: !bornText },
    { label: t('make.about.adopted'), value: adoptedText || '—', placeholder: !adoptedText },
  ];

  const hasName = Boolean(fields.name.trim());

  return (
    <aside className={showDetails ? `${className} has-details` : className} aria-label={t('made.cardEyebrow')}>
      <div className="lantern-preview-stardust" aria-hidden="true" />
      <svg className="lantern-preview-bough" viewBox="0 0 320 124" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
        <path d="M 326 16 Q 230 38 158 34 Q 84 30 -6 46" stroke="#041016" strokeWidth="6.5" strokeLinecap="round" fill="none" />
        <path d="M 228 31 Q 252 14 282 8" stroke="#041016" strokeWidth="3.5" strokeLinecap="round" fill="none" />
        <path d="M 92 34 Q 72 19 48 16" stroke="#041016" strokeWidth="3" strokeLinecap="round" fill="none" />
        <path d="M 254 16 C 248 4 268 1 278 12 C 266 15 258 18 254 16 Z" fill="rgba(79, 122, 90, 0.48)" />
        <path d="M 218 28 C 204 20 198 32 212 38 C 216 34 218 30 218 28 Z" fill="rgba(79, 122, 90, 0.42)" />
        <path d="M 68 25 C 62 12 46 14 48 26 C 56 26 64 26 68 25 Z" fill="rgba(79, 122, 90, 0.42)" />
        <circle className="lantern-firefly" cx="56" cy="86" r="2.4" fill="#ffe79c" />
        <circle className="lantern-firefly" cx="56" cy="86" r="7" fill="rgba(244, 201, 93, 0.22)" />
        <circle className="lantern-firefly is-d2" cx="268" cy="92" r="2" fill="#ffe79c" />
        <circle className="lantern-firefly is-d2" cx="268" cy="92" r="6" fill="rgba(244, 201, 93, 0.2)" />
        <circle className="lantern-firefly is-d3" cx="238" cy="54" r="1.7" fill="#ffe79c" />
        <circle className="lantern-firefly is-d4" cx="104" cy="64" r="1.5" fill="#ffe79c" />
      </svg>

      <div className="lantern-preview-main">
        <div className="lantern-preview-sway">
          <div className="lantern-preview-string" aria-hidden="true" />
          <div className="lantern-preview-bail" aria-hidden="true" />
          <div className="lantern-preview-unit">
            <div className="lantern-preview-glow" aria-hidden="true" />
            <div className="lantern-preview-cap is-top" aria-hidden="true" />
            <div className="lantern-preview-body">
              <div className="lantern-preview-media">{media}</div>
            </div>
            <div className="lantern-preview-cap" aria-hidden="true" />
          </div>
          <div className="lantern-preview-tassel" aria-hidden="true" />
        </div>

        <div className={hasName ? 'lantern-preview-name' : 'lantern-preview-name placeholder'}>
          {fields.name.trim() || t('make.yourPet')}
        </div>

        <p className={narrative.isPlaceholder ? 'lantern-preview-date placeholder' : 'lantern-preview-date'}>
          {narrative.text}
        </p>
      </div>

      {showDetails && (
        <div className="lantern-preview-footer">
          <div className="lantern-preview-details-collapse open">
            <div className="lantern-preview-details-inner">
              <dl className="lantern-preview-details">
                {detailRows.map((row) => (
                  <div key={row.label} className="lantern-preview-detail-row">
                    <dt>{row.label}</dt>
                    <dd className={row.placeholder ? 'placeholder' : undefined}>{row.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
