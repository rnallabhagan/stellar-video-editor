import { createIncomingStore, waitingCount } from '../incoming';

const video = (id: string) => ({
  id,
  name: `${id}.mp4`,
  thumbnail: null,
  durationSec: null,
});

describe('createIncomingStore', () => {
  it('follows each video from loading to handed or failed', () => {
    const store = createIncomingStore();
    store.getState().start([video('a'), video('b'), video('c')]);
    expect(waitingCount(store.getState())).toBe(3);

    store.getState().setProgress('a', 0.4);
    store.getState().setProgress('a', 0.405); // under a whole percent
    store.getState().setProgress('a', 0.2); // never backwards
    expect(store.getState().videos[0].progress).toBe(0.4);

    store.getState().hand('a', 'media:a');
    store.getState().fail('b');
    expect(store.getState().videos.map(v => v.status)).toEqual([
      'handed',
      'failed',
      'loading',
    ]);
    expect(store.getState().videos[0].uri).toBe('media:a');
    // Handed over while its download goes on: still waited for.
    expect(waitingCount(store.getState())).toBe(2);
    store.getState().setProgress('a', 1);
    expect(store.getState().videos[0].progress).toBe(1);
    expect(waitingCount(store.getState())).toBe(1);

    store.getState().setProgress('b', 0.9); // failed: ignored
    expect(store.getState().videos[1].progress).toBeNull();
    store.getState().again('b');
    expect(waitingCount(store.getState())).toBe(2);
    store.getState().remove('c');
    expect(store.getState().videos.map(v => v.id)).toEqual(['a', 'b']);
  });
});
