import { hashString, seededRandom } from '../../shared/random.ts';
import type { Species } from '../../shared/types.ts';

/**
 * Soft paper-cut storybook pet portraits drawn when a pet has no photo yet, when its photo
 * is sensitive (never shown in the 3D world), and for the sample pets. Deterministic: the
 * same pet always keeps the same coat and silhouette on every device. Each SVG is 100 x 100
 * and fully self-contained (no external references or duplicate gradient IDs).
 */

const INK = '#2F231D';
const BLUSH = '#E89B90';
const EAR_PINK = '#EABAB2';
const NOSE_ROSE = '#D68682';
const SHADOW = 'rgba(47, 35, 29, 0.09)';

const BACKGROUNDS: readonly [string, string][] = [
  ['#F5E7CC', '#FBF3E4'], // warm capiz sunlit sand
  ['#E6ECEB', '#F2F6F5'], // misty sea glass
  ['#F3E2D4', '#FAF0E8'], // soft pandesal peach
  ['#E4EEE6', '#F1F7F2'], // tender dahon sage
  ['#F4E4E6', '#FBF1F2'], // gumamela blush
  ['#EFE9DA', '#F8F4EA'], // warm abaca linen
  ['#E6E9F0', '#F3F5F9'], // soft dusk periwinkle
];

const ACCENTS = ['#C4622D', '#4F7A5A', '#1E5263', '#D98A32', '#B55D5B', '#6A7B53'];

interface DogCoat {
  fur: string;
  ear: string;
  innerEar: string;
  light: string;
  muzzle: string;
  chest: string;
  nose: string;
}

const DOG_COATS: readonly DogCoat[] = [
  { fur: '#CE965F', ear: '#A97340', innerEar: '#E2B686', light: '#E3B47E', muzzle: '#F5E2C6', chest: '#F7E9D3', nose: '#35261F' }, // honey aspin
  { fur: '#9A6947', ear: '#764E33', innerEar: '#BC8C69', light: '#B98762', muzzle: '#EED9BE', chest: '#F3E3CD', nose: '#2F231D' }, // caramel tsokolate
  { fur: '#E3C292', ear: '#C39B68', innerEar: '#EED5AF', light: '#F1D9B4', muzzle: '#FAF0DE', chest: '#FCF5E8', nose: '#433026' }, // biscuit latte
  { fur: '#EDE6DA', ear: '#D2C6B4', innerEar: '#EAC2BA', light: '#F8F4EC', muzzle: '#FAF7F1', chest: '#FFFFFF', nose: '#3E2F29' }, // cream sampaguita
  { fur: '#4D4039', ear: '#382E29', innerEar: '#736056', light: '#6B5A50', muzzle: '#DFCCB3', chest: '#EAE0D2', nose: '#241B17' }, // warm espresso
  { fur: '#B97D52', ear: '#8E5A38', innerEar: '#D4A17A', light: '#D29B70', muzzle: '#F3DFC5', chest: '#F6E7D3', nose: '#33241D' }, // toasted pandesal
  { fur: '#856552', ear: '#634A3B', innerEar: '#AD8C77', light: '#A5836E', muzzle: '#EBD9C8', chest: '#F2E5D8', nose: '#2F231D' }, // cocoa mocha
];

interface CatCoat {
  fur: string;
  ear: string;
  mark: string;
  muzzle: string;
  chest: string;
  whisker: string;
  nose: string;
  calico?: string;
}

const CAT_COATS: readonly CatCoat[] = [
  { fur: '#9FA5AD', ear: '#848B94', mark: '#727982', muzzle: '#E8EAED', chest: '#F0F2F4', whisker: '#6D747D', nose: NOSE_ROSE }, // misty grey tabby
  { fur: '#E3A466', ear: '#C78649', mark: '#B87439', muzzle: '#F8E6CF', chest: '#FBF0E0', whisker: '#9C6B3F', nose: NOSE_ROSE }, // ginger kahel
  { fur: '#F2ECE2', ear: '#D8CEBF', mark: '#C8A57E', muzzle: '#FAF7F2', chest: '#FFFFFF', whisker: '#9D9385', nose: NOSE_ROSE, calico: '#4F433C' }, // calico tila
  { fur: '#483E3A', ear: '#352D2A', mark: '#5B4F4A', muzzle: '#EFE9E1', chest: '#F6F2EC', whisker: '#B9AEA2', nose: '#4E3B39' }, // tuxedo uling
  { fur: '#DFCCA9', ear: '#8F6D51', mark: '#7D5C43', muzzle: '#B59476', chest: '#F4EBD9', whisker: '#7E644E', nose: '#4D382B' }, // warm siamese
  { fur: '#C99B72', ear: '#A67A54', mark: '#8F6441', muzzle: '#F4E4D1', chest: '#F9EFE2', whisker: '#8A674B', nose: NOSE_ROSE }, // fawn puspin
];

const CAT_IRISES = ['#7DA05B', '#5E92B5', '#C99530', '#A87948'];

const pick = <T,>(list: readonly T[], next: () => number): T => list[Math.floor(next() * list.length)]!;

function backdrop([base, glow]: readonly [string, string]): string {
  return (
    `<rect width="100" height="100" fill="${base}"/>` +
    `<circle cx="50" cy="48" r="39" fill="${glow}"/>` +
    `<circle cx="21" cy="22" r="2.1" fill="#F4C95D" opacity="0.42"/>` +
    `<circle cx="81" cy="26" r="1.5" fill="#F4C95D" opacity="0.35"/>`
  );
}

function softEyes(lx: number, rx: number, y: number, r: number): string {
  return (
    `<circle cx="${lx}" cy="${y}" r="${r}" fill="${INK}"/>` +
    `<circle cx="${rx}" cy="${y}" r="${r}" fill="${INK}"/>` +
    `<circle cx="${lx + r * 0.3}" cy="${y - r * 0.34}" r="${r * 0.34}" fill="#FFFDF9"/>` +
    `<circle cx="${rx + r * 0.3}" cy="${y - r * 0.34}" r="${r * 0.34}" fill="#FFFDF9"/>` +
    `<circle cx="${lx - r * 0.28}" cy="${y + r * 0.32}" r="${r * 0.16}" fill="#FFFDF9" opacity="0.7"/>` +
    `<circle cx="${rx - r * 0.28}" cy="${y + r * 0.32}" r="${r * 0.16}" fill="#FFFDF9" opacity="0.7"/>`
  );
}

function cheeks(lx: number, rx: number, y: number, rxSize = 5.4, rySize = 3.2): string {
  return (
    `<ellipse cx="${lx}" cy="${y}" rx="${rxSize}" ry="${rySize}" fill="${BLUSH}" opacity="0.34"/>` +
    `<ellipse cx="${rx}" cy="${y}" rx="${rxSize}" ry="${rySize}" fill="${BLUSH}" opacity="0.34"/>`
  );
}

function collarOrBandana(accent: string, useBandana: boolean): string {
  if (useBandana) {
    return (
      `<path d="M31 74 Q50 82 69 74 L65 81 L50 93 L35 81 Z" fill="${accent}"/>` +
      `<path d="M33 75 Q50 82 67 75" fill="none" stroke="rgba(255,253,249,0.38)" stroke-width="1.3" stroke-linecap="round"/>`
    );
  }
  return (
    `<path d="M32 75 Q50 83 68 75" fill="none" stroke="${accent}" stroke-width="5.6" stroke-linecap="round"/>` +
    `<circle cx="50" cy="83.5" r="3.4" fill="#F4C95D"/>` +
    `<circle cx="49.1" cy="82.5" r="1.05" fill="#FFF7DC"/>`
  );
}

function dogBody(c: DogCoat, accent: string, useBandana: boolean): string {
  return (
    `<path d="M18 102 C19 82 32 72 50 72 C68 72 81 82 82 102 Z" fill="${c.fur}"/>` +
    `<ellipse cx="50" cy="91" rx="14" ry="13" fill="${c.chest}"/>` +
    collarOrBandana(accent, useBandana) +
    `<ellipse cx="50" cy="73" rx="17" ry="5.5" fill="${SHADOW}"/>`
  );
}

function dogFace(c: DogCoat, opts: { blaze: boolean; patch: 'none' | 'left' | 'right'; brows: boolean }): string {
  return (
    `<path d="M23 53 C23 36 34 26 50 26 C66 26 77 36 77 53 C77 67 66 76 50 76 C34 76 23 67 23 53 Z" fill="${c.fur}"/>` +
    `<path d="M45 27 Q50 21 55 27" fill="${c.fur}"/>` +
    (opts.blaze ? `<ellipse cx="50" cy="39" rx="5.5" ry="10.5" fill="${c.light}" opacity="0.88"/>` : '') +
    (opts.patch === 'right' ? `<ellipse cx="60.5" cy="49.5" rx="9" ry="7.8" fill="${c.ear}" opacity="0.72"/>` : '') +
    (opts.patch === 'left' ? `<ellipse cx="39.5" cy="49.5" rx="9" ry="7.8" fill="${c.ear}" opacity="0.72"/>` : '') +
    `<ellipse cx="50" cy="63" rx="15.5" ry="11.2" fill="${c.muzzle}"/>` +
    cheeks(34, 66, 58) +
    (opts.brows
      ? `<ellipse cx="40" cy="42.5" rx="3.4" ry="1.6" fill="${c.muzzle}" opacity="0.78" transform="rotate(-8 40 42.5)"/>` +
        `<ellipse cx="60" cy="42.5" rx="3.4" ry="1.6" fill="${c.muzzle}" opacity="0.78" transform="rotate(8 60 42.5)"/>`
      : '') +
    softEyes(40, 60, 50, 3.1) +
    `<rect x="45.2" y="55.6" width="9.6" height="6.8" rx="3.8" fill="${c.nose}"/>` +
    `<ellipse cx="48.6" cy="57.7" rx="2.1" ry="0.95" fill="#FFFDF9" opacity="0.45"/>` +
    `<path d="M50 62.2 V64.3 M50 64.3 Q46.8 68.1 43.4 66.2 M50 64.3 Q53.2 68.1 56.6 66.2" fill="none" stroke="${INK}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`
  );
}

/** Perked, softly rounded upright ears — classic alert Filipino aspin. */
function perkedAspin(next: () => number): string {
  const c = pick(DOG_COATS, next);
  const accent = pick(ACCENTS, next);
  const useBandana = next() < 0.45;
  const blaze = next() < 0.55;
  const patchRoll = next();
  const patch = patchRoll < 0.22 ? 'right' : patchRoll < 0.42 ? 'left' : 'none';
  const brows = next() < 0.5;
  return (
    dogBody(c, accent, useBandana) +
    `<path d="M25 44 C22 30 26 15 33 14 C39 13 44 23 47 32 Z" fill="${c.ear}"/>` +
    `<path d="M75 44 C78 30 74 15 67 14 C61 13 56 23 53 32 Z" fill="${c.ear}"/>` +
    `<path d="M28.5 39 C27 29 29.8 20.5 33.8 20 C37.2 19.6 40.4 26 42.4 31.8 Z" fill="${c.innerEar}"/>` +
    `<path d="M71.5 39 C73 29 70.2 20.5 66.2 20 C62.8 19.6 59.6 26 57.6 31.8 Z" fill="${c.innerEar}"/>` +
    dogFace(c, { blaze, patch, brows })
  );
}

/** Gently tilted half-folded ears — warm expressive aspin silhouette. */
function halfFoldAspin(next: () => number): string {
  const c = pick(DOG_COATS, next);
  const accent = pick(ACCENTS, next);
  const useBandana = next() < 0.55;
  const blaze = next() < 0.5;
  const patch = next() < 0.35 ? 'left' : 'none';
  const brows = next() < 0.6;
  return (
    dogBody(c, accent, useBandana) +
    `<path d="M26 45 C19 36 16 24 22 20 C28 16 37 22 44 30 Z" fill="${c.ear}"/>` +
    `<path d="M74 45 C81 36 84 24 78 20 C72 16 63 22 56 30 Z" fill="${c.ear}"/>` +
    `<path d="M26 40 C22.2 34.4 20.5 27.6 23.8 25.4 C27 23.2 32.8 26.8 36.8 31.4 Z" fill="${c.innerEar}"/>` +
    `<path d="M74 40 C77.8 34.4 79.5 27.6 76.2 25.4 C73 23.2 67.2 26.8 63.2 31.4 Z" fill="${c.innerEar}"/>` +
    dogFace(c, { blaze, patch, brows })
  );
}

/** Plush soft-eared dog silhouette (Shih Tzu, Beagle, Golden, Retriever mix). */
function floppyDog(next: () => number): string {
  const c = pick(DOG_COATS, next);
  const accent = pick(ACCENTS, next);
  const hasBow = next() < 0.48;
  const fluffy = next() < 0.55;
  const ears =
    `<path d="M30 34 C19 36 14 52 17 65 C19 73 28 73 32 64 C35 56 34 42 30 34 Z" fill="${c.ear}"/>` +
    `<path d="M70 34 C81 36 86 52 83 65 C81 73 72 73 68 64 C65 56 66 42 70 34 Z" fill="${c.ear}"/>`;
  const fluffCrown = fluffy
    ? `<circle cx="40" cy="31" r="10" fill="${c.fur}"/><circle cx="50" cy="28" r="11" fill="${c.fur}"/><circle cx="60" cy="31" r="10" fill="${c.fur}"/>`
    : '';
  const bow = hasBow
    ? `<circle cx="50" cy="21.5" r="5" fill="${c.light}"/>` +
      `<path d="M40.5 18 C40.5 16.5 46.5 18.8 50 21.5 C46.5 24.2 40.5 26.5 40.5 25 Z" fill="${accent}"/>` +
      `<path d="M59.5 18 C59.5 16.5 53.5 18.8 50 21.5 C53.5 24.2 59.5 26.5 59.5 25 Z" fill="${accent}"/>` +
      `<circle cx="50" cy="21.5" r="2.2" fill="#F4C95D"/>`
    : '';
  return (
    dogBody(c, accent, !hasBow && next() < 0.5) +
    ears +
    fluffCrown +
    `<ellipse cx="50" cy="53" rx="26.5" ry="23.5" fill="${c.fur}"/>` +
    (fluffy
      ? `<ellipse cx="42.5" cy="61.5" rx="12" ry="10.5" fill="${c.muzzle}"/><ellipse cx="57.5" cy="61.5" rx="12" ry="10.5" fill="${c.muzzle}"/><ellipse cx="50" cy="62" rx="14" ry="11.5" fill="${c.muzzle}"/>`
      : `<ellipse cx="50" cy="62.5" rx="16.5" ry="11.5" fill="${c.muzzle}"/>`) +
    bow +
    cheeks(33.5, 66.5, 59) +
    softEyes(40.5, 59.5, 51, 3.15) +
    `<rect x="45.8" y="56.4" width="8.4" height="6" rx="3.4" fill="${c.nose}"/>` +
    `<ellipse cx="48.8" cy="58.2" rx="1.8" ry="0.85" fill="#FFFDF9" opacity="0.45"/>` +
    `<path d="M45.5 65.8 Q50 69.2 54.5 65.8" fill="none" stroke="${INK}" stroke-width="1.5" stroke-linecap="round"/>`
  );
}

function drawAspin(next: () => number): string {
  return next() < 0.54 ? perkedAspin(next) : halfFoldAspin(next);
}

function drawDog(next: () => number): string {
  const style = next();
  if (style < 0.5) return floppyDog(next);
  if (style < 0.78) return halfFoldAspin(next);
  return perkedAspin(next);
}

function cat(next: () => number): string {
  const c = pick(CAT_COATS, next);
  const iris = pick(CAT_IRISES, next);
  const accent = pick(ACCENTS, next);
  const stripes = !c.calico && next() < 0.68;
  const hasCollar = next() < 0.62;
  return (
    `<path d="M21 102 C22 83 34 73 50 73 C66 73 78 83 79 102 Z" fill="${c.fur}"/>` +
    `<ellipse cx="50" cy="91" rx="13" ry="12" fill="${c.chest}"/>` +
    (hasCollar
      ? `<path d="M34 75.5 Q50 82.5 66 75.5" fill="none" stroke="${accent}" stroke-width="4.4" stroke-linecap="round"/>` +
        `<circle cx="50" cy="82.5" r="3" fill="#F4C95D"/>`
      : '') +
    `<ellipse cx="50" cy="73.5" rx="16" ry="5" fill="${SHADOW}"/>` +
    // Softly rounded cat ears
    `<path d="M25.5 47 C23.5 33 25.5 18 31.2 16.5 C36.8 15 43.5 23 47 31.5 Z" fill="${c.ear}"/>` +
    `<path d="M74.5 47 C76.5 33 74.5 18 68.8 16.5 C63.2 15 56.5 23 53 31.5 Z" fill="${c.ear}"/>` +
    `<path d="M28.8 41.5 C27.8 32 29.4 23.2 32.8 22.3 C36 21.5 40 26.8 42.2 32 Z" fill="${EAR_PINK}" opacity="0.88"/>` +
    `<path d="M71.2 41.5 C72.2 32 70.6 23.2 67.2 22.3 C64 21.5 60 26.8 57.8 32 Z" fill="${EAR_PINK}" opacity="0.88"/>` +
    // Plush rounded face with subtle cheek fullness
    `<path d="M23 54 C23 38 34 29 50 29 C66 29 77 38 77 54 C77 67.5 66 75.5 50 75.5 C34 75.5 23 67.5 23 54 Z" fill="${c.fur}"/>` +
    (c.calico
      ? `<path d="M27 42 C30 32 40 29 48 30 C44 39 36 45 25 46 Z" fill="${c.mark}" opacity="0.88"/>` +
        `<path d="M73 43 C70 33 61 29.5 54 30 C57 38 64 44 75 46 Z" fill="${c.calico}" opacity="0.82"/>`
      : '') +
    (stripes
      ? `<path d="M43.5 32.5 Q45 36.8 45.8 40 M50 30.8 V39.5 M56.5 32.5 Q55 36.8 54.2 40" stroke="${c.mark}" stroke-width="2.1" stroke-linecap="round"/>` +
        `<path d="M24.8 50.5 H30 M25.2 54.8 H29.5 M75.2 50.5 H70 M74.8 54.8 H70.5" stroke="${c.mark}" stroke-width="1.8" stroke-linecap="round" opacity="0.65"/>`
      : '') +
    // Soft plush muzzle pillows
    `<ellipse cx="45.3" cy="63" rx="7.6" ry="5.6" fill="${c.muzzle}"/>` +
    `<ellipse cx="54.7" cy="63" rx="7.6" ry="5.6" fill="${c.muzzle}"/>` +
    cheeks(33, 67, 59, 5, 2.8) +
    // Gentle rounded soulful eyes
    `<circle cx="39.5" cy="51.5" r="4.4" fill="${iris}"/>` +
    `<circle cx="60.5" cy="51.5" r="4.4" fill="${iris}"/>` +
    `<circle cx="39.5" cy="51.5" r="2.7" fill="${INK}"/>` +
    `<circle cx="60.5" cy="51.5" r="2.7" fill="${INK}"/>` +
    `<circle cx="40.9" cy="50" r="1.25" fill="#FFFDF9"/>` +
    `<circle cx="61.9" cy="50" r="1.25" fill="#FFFDF9"/>` +
    `<circle cx="38.2" cy="53" r="0.6" fill="#FFFDF9" opacity="0.72"/>` +
    `<circle cx="59.2" cy="53" r="0.6" fill="#FFFDF9" opacity="0.72"/>` +
    // Button triangle nose with soft rounded corners
    `<path d="M47 58.6 C47 57.6 53 57.6 53 58.6 C53 60 51 61.9 50 61.9 C49 61.9 47 60 47 58.6 Z" fill="${c.nose}"/>` +
    `<path d="M50 61.8 Q47.6 64.9 45.1 63.7 M50 61.8 Q52.4 64.9 54.9 63.7" fill="none" stroke="${INK}" stroke-width="1.35" stroke-linecap="round"/>` +
    `<path d="M25 60 Q32 59.8 39 61.2 M26 64.6 Q32.5 63.5 39 63.8 M75 60 Q68 59.8 61 61.2 M74 64.6 Q67.5 63.5 61 63.8" fill="none" stroke="${c.whisker}" stroke-width="1.1" stroke-linecap="round" opacity="0.72"/>`
  );
}

function bird(next: () => number): string {
  const [body, wing, head, belly] = pick(
    [
      ['#63A864', '#468449', '#E58546', '#95C98E'],
      ['#6CA3C9', '#4D82A8', '#F6F1E7', '#B6D5E8'],
      ['#F1C457', '#D69E2D', '#E88B44', '#FAE19C'],
      ['#F2ECE0', '#CFC4B2', '#F2C65A', '#FCF9F2'],
    ] as const,
    next,
  );
  return (
    `<path d="M12 85 Q52 80 90 83" fill="none" stroke="#856042" stroke-width="4.5" stroke-linecap="round"/>` +
    `<path d="M59 77 L74 96 Q65 98 58 92 Z" fill="${wing}"/>` +
    `<ellipse cx="52" cy="59" rx="22" ry="25" fill="${body}"/>` +
    `<ellipse cx="44" cy="63" rx="13" ry="17" fill="${belly}" opacity="0.55"/>` +
    `<path d="M55 46 C73 53 74 71 65 79 C57 73 54 59 55 46 Z" fill="${wing}"/>` +
    `<circle cx="47" cy="36.5" r="15.5" fill="${head}"/>` +
    `<path d="M34 36 C28.5 37.5 26 40.5 27.5 42.2 C29.5 44 33.5 44 35.5 42.5 Z" fill="#F4D78B"/>` +
    `<ellipse cx="48" cy="41.5" rx="4.2" ry="2.6" fill="${BLUSH}" opacity="0.42"/>` +
    `<circle cx="43.5" cy="34" r="3" fill="${INK}"/><circle cx="44.5" cy="32.9" r="1.1" fill="#FFFDF9"/>`
  );
}

function fish(next: () => number): string {
  const [body, fin, shine] = pick(
    [
      ['#E68643', '#F4C95D', '#F3AF78'],
      ['#F0BE4F', '#E27E3B', '#F8DB8F'],
      ['#689EC4', '#4B7FA6', '#A7CBE3'],
      ['#F3ECE1', '#E68440', '#FFFDF9'],
    ] as const,
    next,
  );
  return (
    `<path d="M62 50 C73 37 83 31 87 35 C83 45 83 55 87 65 C83 69 73 63 62 50 Z" fill="${fin}"/>` +
    `<path d="M33 36 C42 22 55 23 61 36 Z" fill="${fin}"/>` +
    `<path d="M40 64 C44 76 52 76 56 64 Z" fill="${fin}"/>` +
    `<ellipse cx="44" cy="51" rx="25.5" ry="17.5" fill="${body}"/>` +
    `<ellipse cx="41" cy="43.5" rx="15" ry="6.5" fill="${shine}" opacity="0.42"/>` +
    `<path d="M47 41 C54 47 54 55 47 61" fill="none" stroke="${fin}" stroke-width="2.6" stroke-linecap="round"/>` +
    `<circle cx="30" cy="48" r="4.1" fill="#FFFDF9"/><circle cx="29.4" cy="48" r="2.5" fill="${INK}"/><circle cx="30.4" cy="46.9" r="0.9" fill="#FFFDF9"/>` +
    `<ellipse cx="33.5" cy="54.5" rx="3.5" ry="2" fill="${BLUSH}" opacity="0.4"/>` +
    `<circle cx="17.5" cy="30" r="3.1" fill="#FFFDF9" opacity="0.58"/>` +
    `<circle cx="12.5" cy="20" r="1.9" fill="#FFFDF9" opacity="0.52"/>`
  );
}

function rabbit(next: () => number): string {
  const [fur, shade, muzzle] = pick(
    [
      ['#F3EDE3', '#DDD3C3', '#FFFDF9'],
      ['#BD9670', '#9E7855', '#F1DEC6'],
      ['#A4AAB2', '#899099', '#ECEFF2'],
      ['#4B3F39', '#382F2A', '#E2D2C0'],
    ] as const,
    next,
  );
  return (
    `<path d="M21 102 C22 83 34 74 50 74 C66 74 78 83 79 102 Z" fill="${fur}"/>` +
    `<ellipse cx="50" cy="74.5" rx="15" ry="4.5" fill="${SHADOW}"/>` +
    `<ellipse cx="37.5" cy="25.5" rx="8.4" ry="20.5" fill="${shade}" transform="rotate(-10 37.5 25.5)"/>` +
    `<ellipse cx="62.5" cy="25.5" rx="8.4" ry="20.5" fill="${shade}" transform="rotate(10 62.5 25.5)"/>` +
    `<ellipse cx="38" cy="26.5" rx="4.2" ry="14.5" fill="${EAR_PINK}" transform="rotate(-10 38 26.5)"/>` +
    `<ellipse cx="62" cy="26.5" rx="4.2" ry="14.5" fill="${EAR_PINK}" transform="rotate(10 62 26.5)"/>` +
    `<ellipse cx="50" cy="57.5" rx="25" ry="21.5" fill="${fur}"/>` +
    `<ellipse cx="50" cy="65.5" rx="13" ry="8.5" fill="${muzzle}"/>` +
    cheeks(33.5, 66.5, 61) +
    softEyes(40.5, 59.5, 53.5, 3.1) +
    `<path d="M47 61.5 C47 60.5 53 60.5 53 61.5 C53 63 51 64.5 50 64.5 C49 64.5 47 63 47 61.5 Z" fill="${NOSE_ROSE}"/>` +
    `<path d="M50 64.4 Q47.8 67.2 45.6 66.2 M50 64.4 Q52.2 67.2 54.4 66.2" fill="none" stroke="${INK}" stroke-width="1.35" stroke-linecap="round"/>`
  );
}

function hamster(next: () => number): string {
  const [fur, shade, belly] = pick(
    [
      ['#E1A464', '#C58648', '#F9E8D0'],
      ['#F3EDE2', '#DDD4C5', '#FFFDF9'],
      ['#A6ACB3', '#8B929A', '#F2F0EC'],
      ['#CA9560', '#AA7746', '#F5E0C3'],
    ] as const,
    next,
  );
  return (
    `<circle cx="29" cy="36.5" r="8.8" fill="${shade}"/><circle cx="71" cy="36.5" r="8.8" fill="${shade}"/>` +
    `<circle cx="29.5" cy="37" r="4.6" fill="${EAR_PINK}"/><circle cx="70.5" cy="37" r="4.6" fill="${EAR_PINK}"/>` +
    `<path d="M18 65 C18 45 31 33 50 33 C69 33 82 45 82 65 C82 82 69 93 50 93 C31 93 18 82 18 65 Z" fill="${fur}"/>` +
    `<ellipse cx="50" cy="74" rx="22" ry="17" fill="${belly}"/>` +
    cheeks(30, 70, 63, 6.2, 4) +
    softEyes(39.5, 60.5, 53.5, 3.15) +
    `<ellipse cx="50" cy="60.5" rx="3.2" ry="2.2" fill="${NOSE_ROSE}"/>` +
    `<path d="M46.5 64.8 Q50 67.8 53.5 64.8" fill="none" stroke="${INK}" stroke-width="1.35" stroke-linecap="round"/>`
  );
}

function chicken(next: () => number): string {
  const [body, dark] = pick(
    [
      ['#BC602A', '#8F471D'],
      ['#F2ECE1', '#D3C9B8'],
      ['#453A34', '#4F7A5A'],
      ['#E2A462', '#BA7A3A'],
    ] as const,
    next,
  );
  return (
    `<path d="M15 102 C18 70 30 58 50 58 C70 58 82 70 85 102 Z" fill="${body}"/>` +
    `<path d="M23 79 Q33 69 44 79" fill="none" stroke="${dark}" stroke-width="3.2" stroke-linecap="round" opacity="0.7"/>` +
    `<path d="M38 32 C37.5 21 43 18 46.8 25.5 C49.5 14 55.8 14.5 56.5 25.8 C61 19 65.5 23 63 33 Z" fill="#C94B34"/>` +
    `<circle cx="50" cy="47.5" r="20" fill="${body}"/>` +
    `<path d="M68 45 C75 46.8 80 49.2 80 51 C80 52.8 75 54.6 68 56 Z" fill="#F2C457"/>` +
    `<path d="M64 56.5 C67.5 64 63 69 59.2 64.5 C58 62.5 59.5 58 64 56.5 Z" fill="#C94B34"/>` +
    `<ellipse cx="56" cy="50" rx="4" ry="2.5" fill="${BLUSH}" opacity="0.35"/>` +
    `<circle cx="58" cy="43" r="3" fill="${INK}"/><circle cx="59" cy="42" r="1.05" fill="#FFFDF9"/>`
  );
}

function duck(next: () => number): string {
  const [body, wing] = pick(
    [
      ['#F2C861', '#DFB042'],
      ['#F4EFE5', '#DCD3C3'],
      ['#CE9B69', '#B17E4D'],
    ] as const,
    next,
  );
  return (
    `<path d="M16 102 C18 76 31 66 50 66 C69 66 82 76 84 102 Z" fill="${body}"/>` +
    `<path d="M24 85 Q36 74 49 87" fill="none" stroke="${wing}" stroke-width="3.2" stroke-linecap="round"/>` +
    `<circle cx="48" cy="49" r="22" fill="${body}"/>` +
    `<ellipse cx="67.5" cy="55.5" rx="13" ry="6.2" fill="#E6863E"/>` +
    `<ellipse cx="52.5" cy="51.5" rx="4.4" ry="2.6" fill="${BLUSH}" opacity="0.38"/>` +
    `<circle cx="54.5" cy="43.5" r="3.1" fill="${INK}"/><circle cx="55.5" cy="42.4" r="1.1" fill="#FFFDF9"/>`
  );
}

const DRAW: Record<Species, (next: () => number) => string> = {
  aspin: drawAspin,
  dog: drawDog,
  puspin: cat,
  cat,
  bird,
  fish,
  rabbit,
  hamster,
  chicken,
  duck,
  other: hamster,
};

export function portraitSvg(species: Species, seed: string): string {
  const next = seededRandom(hashString(`${species}:${seed}`));
  const bg = species === 'fish' ? (['#DFECEF', '#EEF6F8'] as const) : pick(BACKGROUNDS, next);
  const body = (DRAW[species] ?? hamster)(next);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">${backdrop(bg)}${body}</svg>`;
}

const cache = new Map<string, string>();

export function portraitUrl(species: Species, seed: string): string {
  const key = `${species}:${seed}`;
  let url = cache.get(key);
  if (!url) {
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(portraitSvg(species, seed))}`;
    cache.set(key, url);
  }
  return url;
}
