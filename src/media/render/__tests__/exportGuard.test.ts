import { guarded } from '../exportEdit';

describe('guarded (export watchdog)', () => {
  it('turns a step that never answers into E_TIMEOUT, saying where', async () => {
    vi.useFakeTimers();
    const never = new Promise<number>(() => undefined);
    const p = guarded(never, 20, () => 'encoding the picture at 21.0 s');
    const caught = p.then(
      () => null,
      (e: unknown) => e as { code: string; message: string },
    );
    await vi.advanceTimersByTimeAsync(20_000);
    const e = await caught;
    if (!e) throw new Error('expected a timeout');
    expect(e.code).toBe('E_TIMEOUT');
    expect(e.message).toContain('21.0 s');
    vi.useRealTimers();
  });

  it('lets Cancel through even while a step hangs, and passes results on', async () => {
    const abort = new AbortController();
    const hung = guarded(
      new Promise(() => undefined),
      20,
      () => '',
      abort.signal,
    );
    abort.abort();
    await expect(hung).rejects.toMatchObject({ code: 'E_CANCELLED' });
    await expect(guarded(Promise.resolve(7), 20, () => '')).resolves.toBe(7);
  });
});
