/** One font the editor uses: the UI's, and the title styles' (under their file names). */
type FontSpec = { family: string; file: string; weight?: string };

const FONTS: readonly FontSpec[] = [
  { family: 'Archivo', file: 'Archivo-Regular.ttf', weight: '400' },
  { family: 'Archivo', file: 'Archivo-Medium.ttf', weight: '500' },
  { family: 'Archivo', file: 'Archivo-SemiBold.ttf', weight: '600' },
  { family: 'JetBrains Mono', file: 'JetBrainsMono-Medium.ttf', weight: '500' },
  { family: 'Anton-Regular', file: 'Anton-Regular.ttf' },
  { family: 'Archivo-SemiBold', file: 'Archivo-SemiBold.ttf' },
  { family: 'DMSerifDisplay-Regular', file: 'DMSerifDisplay-Regular.ttf' },
  { family: 'JetBrainsMono-Medium', file: 'JetBrainsMono-Medium.ttf' },
  { family: 'PatrickHand-Regular', file: 'PatrickHand-Regular.ttf' },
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
