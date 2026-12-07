import { createHostPick, runHostPick } from '../hostPick';

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('runHostPick', () => {
  it('shows the pick while it runs and returns its result', async () => {
    const store = createHostPick();
    const answer = deferred<string[]>();
    const run = runHostPick(
      store,
      'video',
      new AbortController().signal,
      () => answer.promise,
    );
    expect(store.getState().active).toBe('video');
    answer.resolve(['a', 'b']);
    expect(await run).toEqual(['a', 'b']);
    expect(store.getState().active).toBeNull();
  });

  it('Cancel aborts the host’s signal and drops a late answer', async () => {
    const store = createHostPick();
    const answer = deferred<string[]>();
    let seen: AbortSignal | null = null;
    const run = runHostPick(
      store,
      'audio',
      new AbortController().signal,
      signal => {
        seen = signal;
        return answer.promise;
      },
    );
    store.getState().cancel();
    expect(await run).toBeNull();
    expect(seen).not.toBeNull();
    expect((seen as AbortSignal | null)?.aborted).toBe(true);
    expect(store.getState().active).toBeNull();
    answer.resolve(['late']);
  });

  it('the editor closing aborts the pick', async () => {
    const store = createHostPick();
    const outer = new AbortController();
    const run = runHostPick(
      store,
      'video',
      outer.signal,
      () => new Promise<string[]>(() => undefined),
    );
    outer.abort();
    expect(await run).toBeNull();
    expect(store.getState().active).toBeNull();
  });

  it('does not start when the editor already closed', async () => {
    const store = createHostPick();
    const outer = new AbortController();
    outer.abort();
    const pick = vi.fn(() => Promise.resolve(['a']));
    expect(await runHostPick(store, 'video', outer.signal, pick)).toBeNull();
    expect(pick).not.toHaveBeenCalled();
  });

  it('runs one pick at a time', async () => {
    const store = createHostPick();
    const first = deferred<string[]>();
    const signal = new AbortController().signal;
    const run = runHostPick(store, 'video', signal, () => first.promise);
    const second = vi.fn(() => Promise.resolve(['b']));
    expect(await runHostPick(store, 'audio', signal, second)).toBeNull();
    expect(second).not.toHaveBeenCalled();
    expect(store.getState().active).toBe('video');
    first.resolve(['a']);
    expect(await run).toEqual(['a']);
  });

  it('passes a host failure on, and swallows one after Cancel', async () => {
    const store = createHostPick();
    const signal = new AbortController().signal;
    await expect(
      runHostPick(store, 'video', signal, () =>
        Promise.reject(new Error('boom')),
      ),
    ).rejects.toThrow('boom');
    expect(store.getState().active).toBeNull();

    const answer = deferred<string[]>();
    const run = runHostPick(store, 'video', signal, () => answer.promise);
    store.getState().cancel();
    answer.reject(new Error('aborted'));
    expect(await run).toBeNull();
  });
});
