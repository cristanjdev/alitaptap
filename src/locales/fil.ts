import type { PartialStrings } from './en.ts';

/**
 * Filipino. The plan asks for copy written by a native speaker, not machine translation,
 * so this holds only the phrases the plan itself gives. Everything else falls back to
 * English until the translator fills it in: `npm run i18n:missing` lists what is left.
 */
export const fil: PartialStrings = {
  header: {
    makeMemorial: 'Gumawa ng alaala',
  },
  memorial: {
    light: 'Sindihan',
    lightFor: 'Sindihan si {{name}}',
    lit: 'Salamat sa pagmamahal.',
    leaveMessage: 'Mag-iwan ng mensahe',
    favourite: 'Paborito niya',
    deathWording: {
      passed_away: 'Pumanaw',
      rainbow_bridge: 'Tumawid na sa rainbow bridge',
      missing: 'Hindi na nakauwi',
    },
    goneLine: {
      passed_away: 'Pumanaw · {{date}}',
      rainbow_bridge: 'Tumawid na sa rainbow bridge · {{date}}',
      missing: 'Hindi na nakauwi · huling nakita {{date}}',
    },
  },
  home: {
    lightFor: 'Sindihan si {{name}}',
  },
  park: {
    lightFor: 'Sindihan si {{name}}',
  },
};
