import type { Species } from '../../shared/types.ts';
import { portraitUrl } from '../lib/portrait.ts';

/** A pet's photo, or its illustrated portrait when there is no photo to show. */
export function PetPortrait({
  slug,
  species,
  photo,
  alt,
  size,
  className,
}: {
  slug: string;
  species: Species;
  photo?: string | null;
  alt: string;
  size: number;
  className?: string;
}) {
  return (
    <img
      className={className ? `portrait ${className}` : 'portrait'}
      src={photo ?? portraitUrl(species, slug)}
      alt={alt}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
    />
  );
}
