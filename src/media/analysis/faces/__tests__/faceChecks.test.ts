import { lumaFrame } from '../../luma';
import { FaceChecks } from '../faceChecks';
import { sharedFaceFinder, type FaceFinder } from '../faceFinder';
import type { FoundFace } from '../faceMeasure';
import type { GreyImage } from '../uprightImage';

const FRAME = lumaFrame(4, 2, new Uint8Array(8));
const ONE_FACE: FoundFace = {
  left: 0.25,
  top: 0.25,
  width: 0.5,
  height: 0.5,
  smile: 0.6,
};

/** A finder that answers from a list (or throws) and remembers the images. */
function fakeFinder(answers: (FoundFace[] | Error)[]) {
  const seen: GreyImage[] = [];
  let call = 0;
  const finder: FaceFinder = {
    find(image) {
      seen.push(image);
      const answer = answers[Math.min(call, answers.length - 1)];
      call += 1;
      if (answer instanceof Error) throw answer;
      return answer;
    },
    close: vi.fn(),
  };
  return { finder, seen };
}

describe('FaceChecks (the face part of the phone’s frame loop)', () => {
  it('checks at most faceFps a second, 0.75 / faceFps apart', () => {
    const { finder } = fakeFinder([[ONE_FACE]]);
    const checks = new FaceChecks(finder, 1, 0);
    // Frames every 0.5 s with a little jitter, as decoders deliver them.
    for (const t of [0, 0.5, 0.76, 1.0, 1.5, 1.52, 2.0, 2.27, 2.5]) {
      checks.offer(t, FRAME);
    }
    // 0 → next ≥ 0.75: 0.76 → next ≥ 1.51: 1.52 → next ≥ 2.27: 2.27.
    expect(checks.result().times).toEqual([0, 0.76, 1.52, 2.27]);
  });

  it('two checks a second at faceFps 2', () => {
    const { finder } = fakeFinder([[]]);
    const checks = new FaceChecks(finder, 2, 0);
    for (let t = 0; t <= 2; t += 0.25) checks.offer(t, FRAME);
    expect(checks.result().times).toEqual([0, 0.5, 1, 1.5, 2]);
  });

  it('records each check’s measurement', () => {
    const { finder } = fakeFinder([[], [ONE_FACE]]);
    const checks = new FaceChecks(finder, 1, 0);
    checks.offer(0, FRAME);
    checks.offer(1, FRAME);
    const track = checks.result();
    expect(track.count).toEqual([0, 1]);
    expect(track.area).toEqual([0, 0.25]);
    expect(track.smile).toEqual([-1, 0.6]);
    expect(track.x).toEqual([-1, 0.5]);
  });

  it('hands the finder the frame turned upright', () => {
    const { finder, seen } = fakeFinder([[]]);
    new FaceChecks(finder, 1, 90).offer(0, FRAME);
    expect([seen[0].width, seen[0].height]).toEqual([2, 4]);
  });

  it('a failure part way drops every face check of the clip (as on the phone)', () => {
    const { finder, seen } = fakeFinder([
      [ONE_FACE],
      new Error('model crashed'),
      [ONE_FACE],
    ]);
    const checks = new FaceChecks(finder, 1, 0);
    for (const t of [0, 1, 2, 3]) checks.offer(t, FRAME);
    expect(seen).toHaveLength(2); // no more tries after the failure
    const track = checks.result();
    expect(track.times).toEqual([]);
    expect(track.count).toEqual([]);
    expect(track.smile).toEqual([]);
  });

  it('no finder (it couldn’t load): no face checks', () => {
    const checks = new FaceChecks(null, 1, 0);
    checks.offer(0, FRAME);
    expect(checks.result().times).toEqual([]);
  });
});

describe('sharedFaceFinder', () => {
  it('makes the finder once and reuses it', async () => {
    const { finder } = fakeFinder([[]]);
    const make = vi.fn(async () => finder);
    const shared = sharedFaceFinder(make);
    expect(await shared()).toBe(finder);
    expect(await shared()).toBe(finder);
    expect(make).toHaveBeenCalledTimes(1);
  });

  it('tries again after a failed load', async () => {
    const { finder } = fakeFinder([[]]);
    const make = vi
      .fn<() => Promise<FaceFinder>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(finder);
    const shared = sharedFaceFinder(make);
    await expect(shared()).rejects.toThrow('offline');
    expect(await shared()).toBe(finder);
    expect(make).toHaveBeenCalledTimes(2);
  });
});
