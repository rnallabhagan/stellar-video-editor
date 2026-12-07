/**
 * Bundled fonts (android/app/src/main/assets/fonts, each with its OFL
 * text next to it), credited on the credits screen. SIL OFL 1.1 only.
 */
export type FontCredit = {
  name: string;
  authors: string;
  sourceUrl: string;
};

export const OFL_URL = 'https://openfontlicense.org';

export const FONT_CREDITS: readonly FontCredit[] = [
  {
    name: 'Archivo',
    authors: 'The Archivo Project Authors',
    sourceUrl: 'https://github.com/Omnibus-Type/Archivo',
  },
  {
    name: 'JetBrains Mono',
    authors: 'The JetBrains Mono Project Authors',
    sourceUrl: 'https://github.com/JetBrains/JetBrainsMono',
  },
  {
    name: 'Anton',
    authors: 'The Anton Project Authors',
    sourceUrl: 'https://github.com/googlefonts/AntonFont',
  },
  {
    name: 'DM Serif Display',
    authors: 'Colophon Foundry, Adobe, Google',
    sourceUrl: 'https://github.com/googlefonts/dm-fonts',
  },
  {
    name: 'Patrick Hand',
    authors: 'Patrick Wagesreiter',
    sourceUrl: 'https://fonts.google.com/specimen/Patrick+Hand',
  },
];
