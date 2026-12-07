import { SegmentFeeder, type TimedFrame } from '../segmentFeeder';

/** Frames every 1/30 s from [from], each remembering whether it was closed. */
function frames(from: number, count: number) {
  const made: (TimedFrame & { closed: boolean })[] = [];
  async function* gen(): AsyncGenerator<TimedFrame & { closed: boolean }> {
    for (let i = 0; i < count; i += 1) {
      const frame = {
        timestamp: from + i / 30,
        closed: false,
        close() {
          this.closed = true;
        },
      };
      made.push(frame);
      yield frame;
    }
  }
  return { gen: gen(), made };
}

const settle = (): Promise<void> => new Promise(r => setTimeout(r, 0));

describe('SegmentFeeder', () => {
  it('decodes a few frames ahead, not the whole segment', async () => {
    const { gen, made } = frames(1, 100);
    const feeder = new SegmentFeeder(gen, 6);
    await settle();
    expect(made).toHaveLength(6);
    expect(feeder.buffered).toBe(6);
  });

  it('hands out the frame showing at a time and lets the older ones go', async () => {
    const { gen, made } = frames(1, 100);
    const feeder = new SegmentFeeder(gen, 6);
    await settle();
    expect(feeder.frameAt(1)?.timestamp).toBe(1);
    const f = feeder.frameAt(1 + 2.5 / 30); // between frames 2 and 3
    expect(f?.timestamp).toBeCloseTo(1 + 2 / 30, 9);
    expect(made.slice(0, 2).every(x => x.closed)).toBe(true);
    expect(made[2].closed).toBe(false);
    await settle();
    expect(made.length).toBeGreaterThan(6); // refilled behind the playhead
  });

  it('nothing before the first frame: the picture holds', async () => {
    const { gen } = frames(2, 10);
    const feeder = new SegmentFeeder(gen);
    await settle();
    expect(feeder.frameAt(1.9)).toBeNull();
  });

  it('keeps the last frame at the end of the segment', async () => {
    const { gen } = frames(0, 3);
    const feeder = new SegmentFeeder(gen);
    await settle();
    expect(feeder.frameAt(5)?.timestamp).toBeCloseTo(2 / 30, 9);
  });

  it('close lets every frame go and stops decoding', async () => {
    const { gen, made } = frames(0, 100);
    const feeder = new SegmentFeeder(gen, 4);
    await settle();
    feeder.close();
    expect(made.every(x => x.closed)).toBe(true);
    await settle();
    expect(made).toHaveLength(4);
  });
});
