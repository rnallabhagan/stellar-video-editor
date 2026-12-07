/** One font the editor uses: the UI's, and the title styles' (under their file names). */
type FontSpec = { family: string; file: string; weight?: string };

/**
 * Every family has a "Stellar " prefix: fonts are registered on the page
 * (shadow roots can't hold them), and a host's own "Archivo" must never be
 * replaced by ours, or ours by theirs.
 */
const FONTS: readonly FontSpec[] = [
  { family: 'Stellar Archivo', file: 'Archivo-Regular.ttf', weight: '400' },
  { family: 'Stellar Archivo', file: 'Archivo-Medium.ttf', weight: '500' },
  { family: 'Stellar Archivo', file: 'Archivo-SemiBold.ttf', weight: '600' },
  {
    family: 'Stellar JetBrains Mono',
    file: 'JetBrainsMono-Medium.ttf',
    weight: '500',
  },
  { family: 'Stellar Anton-Regular', file: 'Anton-Regular.ttf' },
  { family: 'Stellar Archivo-SemiBold', file: 'Archivo-SemiBold.ttf' },
  {
    family: 'Stellar DMSerifDisplay-Regular',
    file: 'DMSerifDisplay-Regular.ttf',
  },
  { family: 'Stellar JetBrainsMono-Medium', file: 'JetBrainsMono-Medium.ttf' },
  { family: 'Stellar PatrickHand-Regular', file: 'PatrickHand-Regular.ttf' },
];

/**
 * Registers the editor's fonts from `<assetsUrl>fonts/` with the FontFace
 * API (no stylesheet with fixed paths). Returns a function that removes
 * them again. A font that fails to load falls back to the system font.
 */
export function loadEditorFonts(
  assetsUrl: string,
  fonts: FontFaceSet = document.fonts,
): () => void {
  const base = assetsUrl.endsWith('/') ? assetsUrl : `${assetsUrl}/`;
  const faces = FONTS.map(
    spec =>
      new FontFace(spec.family, `url("${base}fonts/${spec.file}")`, {
        weight: spec.weight ?? 'normal',
        display: 'swap',
      }),
  );
  for (const face of faces) {
    fonts.add(face);
    face.load().catch(() => undefined);
  }
  return () => {
    for (const face of faces) fonts.delete(face);
  };
}
