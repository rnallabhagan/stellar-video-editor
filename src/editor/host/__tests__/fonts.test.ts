import { loadEditorFonts } from '../fonts';

class FakeFontFace {
  constructor(readonly family: string, readonly source: string) {}
  load(): Promise<this> {
    return Promise.resolve(this);
  }
}

describe('loadEditorFonts', () => {
  it('adds the fonts from the assets URL and removes them again', () => {
    vi.stubGlobal('FontFace', FakeFontFace);
    const added = new Set<FakeFontFace>();
    const fonts = {
      add: (f: FakeFontFace) => added.add(f),
      delete: (f: FakeFontFace) => added.delete(f),
    } as unknown as FontFaceSet;

    const remove = loadEditorFonts('https://cdn.test/stellar', fonts);
    const sources = [...added].map(f => f.source);
    expect(sources).toContain(
      'url("https://cdn.test/stellar/fonts/Archivo-Regular.ttf")',
    );
    expect([...added].map(f => f.family)).toContain(
      'Stellar PatrickHand-Regular',
    );

    remove();
    expect(added.size).toBe(0);
    vi.unstubAllGlobals();
  });
});
