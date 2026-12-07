import type { VideoSample } from 'mediabunny';
import { frameReader } from '../clipSource';

/** Fake 10 fps samples from 0 to 10 s; counts streams started and frames made. */
function fakeSource() {
  const stats = { streams: 0, decoded: 0, open: 0 };
  const sample = (t: number): VideoSample => {
    stats.open += 1;
    let closed = false;
    const s = {
      timestamp: t,
      clone: () => sample(t),
      close: () => {
        if (!closed) stats.open -= 1;
        closed = true;
      },
    };
    return s as unknown as VideoSample;
  };
  async function* samples(from: number): AsyncGenerator<VideoSample> {
    stats.streams += 1;
    // The stream starts at the frame showing at [from].
    for (let i = Math.floor(from * 10 + 1e-9); i < 100; i++) {
      stats.decoded += 1;
      yield sample(i / 10);
    }
  }
  return { stats, samples };
}

describe('frameReader', () => {
  it('gives the frame showing at each time, from one stream going forward', async () => {
    const { stats, samples } = fakeSource();
    const reader = frameReader(samples);
    for (let k = 0; k < 90; k++) {
      const sec = 1 + k / 30; // 30 fps output from 10 fps footage
      const s = await reader.frameAt(sec);
      expect(s?.timestamp).toBeCloseTo(Math.floor(sec * 10 + 1e-9) / 10, 9);
      s?.close();
    }
    expect(stats.streams).toBe(1);
    expect(stats.decoded).toBeLessThanOrEqual(32);
    await reader.close();
    expect(stats.open).toBe(0);
  });

  it('starts again for a time behind it or far ahead, and is null past the end', async () => {
    const { stats, samples } = fakeSource();
    const reader = frameReader(samples);
    (await reader.frameAt(5))?.close();
    (await reader.frameAt(2))?.close();
    expect(stats.streams).toBe(2);
    (await reader.frameAt(8))?.close();
    expect(stats.streams).toBe(3);
    const last = await reader.frameAt(50);
    expect(last).toBeNull();
    await reader.close();
    expect(stats.open).toBe(0);
  });
});
