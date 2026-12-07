import { createViewStore, requestClose } from '../view';

describe('view store', () => {
  it('goes to views and back', () => {
    const store = createViewStore({ name: 'making' });
    store.getState().go({ name: 'edit', id: 'p1' }, { replace: true });
    store.getState().go({ name: 'bestParts', id: 'p1', clipId: 'c2' });
    expect(store.getState().view).toEqual({
      name: 'bestParts',
      id: 'p1',
      clipId: 'c2',
    });
    store.getState().back();
    expect(store.getState().view).toEqual({ name: 'edit', id: 'p1' });
    expect(store.getState().past).toEqual([]);
  });

  it('goes back to Edit video when there is no earlier view', () => {
    const store = createViewStore({ name: 'speed', id: 'p1' });
    store.getState().back();
    expect(store.getState().view).toEqual({ name: 'edit', id: 'p1' });
  });
});

describe('closing', () => {
  it('closes at once while making, as cancelled', async () => {
    const store = createViewStore({ name: 'making' });
    const closes: string[] = [];
    await expect(requestClose(store, e => closes.push(e.reason))).resolves.toBe(
      true,
    );
    expect(closes).toEqual(['cancelled']);
  });

  it('asks before discarding an edit', async () => {
    const store = createViewStore({ name: 'edit', id: 'p1' });
    const closes: string[] = [];
    const kept = requestClose(store, e => closes.push(e.reason));
    store.getState().discardAsk?.(false);
    await expect(kept).resolves.toBe(false);
    expect(closes).toEqual([]);

    const discarded = requestClose(store, e => closes.push(e.reason));
    store.getState().discardAsk?.(true);
    await expect(discarded).resolves.toBe(true);
    expect(closes).toEqual(['user']);
    expect(store.getState().discardAsk).toBeNull();
  });
});
