import { detectCapabilities, isSupported } from '../capabilities';

const fn = (): void => undefined;

describe('detectCapabilities', () => {
  it('finds every feature in a full browser', () => {
    const caps = detectCapabilities({
      VideoDecoder: fn,
      VideoEncoder: fn,
      crossOriginIsolated: true,
      navigator: { storage: { getDirectory: fn } },
    });
    expect(caps).toEqual({
      webCodecs: true,
      opfs: true,
      crossOriginIsolated: true,
    });
    expect(isSupported(caps)).toBe(true);
  });

  it('needs both decoder and encoder for WebCodecs', () => {
    const caps = detectCapabilities({ VideoDecoder: fn });
    expect(caps.webCodecs).toBe(false);
  });

  it('is unsupported when anything is missing', () => {
    const caps = detectCapabilities({});
    expect(caps).toEqual({
      webCodecs: false,
      opfs: false,
      crossOriginIsolated: false,
    });
    expect(isSupported(caps)).toBe(false);
  });
});
