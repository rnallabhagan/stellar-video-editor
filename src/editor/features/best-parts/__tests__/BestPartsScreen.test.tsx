import { act, fireEvent, screen, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import type { Services } from '../../../app/services';
import { servicesOn } from '../../../test/fakeMedia';
import { fakePlayerFactory } from '../../../test/fakePlayer';
import { renderApp } from '../../../test/fixtures';

const SLOW = { timeout: 5000 };

const video = (name: string): File =>
  new File(['…'], name, { type: 'video/mp4', lastModified: 1 });

async function madeEdit(services: Services): Promise<string> {
  const uris = await Promise.all(
    [video('beach.mp4'), video('party.mov')].map(file =>
      services.mediaLibrary.add({ file }),
    ),
  );
  await services.maker.getState().start(uris);
  const id = services.maker.getState().projectId;
  if (!id) throw new Error('not saved');
  return id;
}

describe('Best parts', () => {
  beforeEach(() => localStorage.clear());

  it('every part per video; keep a left-out one, ⌘Z, then Update edit is one step', async () => {
    const services = servicesOn(new IDBFactory(), fakePlayerFactory().make);
    const id = await madeEdit(services);
    const before = services.edit.getState().timeline?.clips ?? [];
    const { views } = renderApp(
      { name: 'bestParts', id, clipId: null },
      services,
    );

    const list = await screen.findByRole(
      'main',
      { name: 'Videos and their parts' },
      SLOW,
    );
    expect(
      await within(list).findByRole('region', { name: /^beach\b/ }, SLOW),
    ).toBeInTheDocument();
    expect(
      within(list).getByRole('region', { name: /^party\b/ }),
    ).toBeInTheDocument();
    // The first part of the edit is selected.
    expect(
      screen.getByRole('heading', { name: 'In the edit' }),
    ).toBeInTheDocument();
    expect(
      within(list).getByRole('button', { name: /^Part 1, / }),
    ).toHaveAttribute('aria-pressed', 'true');

    // A dashed box: found, left out, and why.
    const spares = within(list).getAllByRole('button', {
      name: /^Found but left out/,
    });
    expect(spares.length).toBeGreaterThan(0);
    fireEvent.click(spares[0]);
    expect(
      screen.getByRole('heading', { name: 'Found, left out' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/^Left out: |^You dropped/)).toBeInTheDocument();

    // ↵ keeps it (now yours, in the edit); ⌘Z takes that back here.
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(
      screen.getByRole('heading', { name: 'In the edit, moved by you' }),
    ).toBeInTheDocument();
    // The footer counts it: "N parts · 0:30".
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === 'P' &&
          (el.textContent ?? '').startsWith(`${before.length + 1} parts`),
      ),
    ).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'z', metaKey: true });
    expect(
      screen.getByRole('heading', { name: 'Found, left out' }),
    ).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'z', metaKey: true, shiftKey: true });

    // Nothing changed in the edit until Update edit.
    expect(services.edit.getState().timeline?.clips).toBe(before);
    fireEvent.click(screen.getByRole('button', { name: 'Update edit' }));
    expect(services.edit.getState().timeline?.clips).toHaveLength(
      before.length + 1,
    );
    expect(services.history.getState().pastLabels).toEqual([
      { action: 'bestParts' },
    ]);
    await act(() => new Promise(r => setTimeout(r, 0)));
    expect(views.getState().view).toEqual({ name: 'edit', id });
  });

  it('↑ ↓ walk the parts; ⌫ drops; Esc leaves without changes', async () => {
    const services = servicesOn(new IDBFactory(), fakePlayerFactory().make);
    const id = await madeEdit(services);
    const before = services.edit.getState().timeline?.clips;
    const { views } = renderApp(
      { name: 'bestParts', id, clipId: null },
      services,
    );
    const list = await screen.findByRole(
      'main',
      { name: 'Videos and their parts' },
      SLOW,
    );
    await within(list).findByRole('region', { name: /^beach\b/ }, SLOW);
    const pressed = (): string | null =>
      within(list)
        .getAllByRole('button')
        .find(b => b.getAttribute('aria-pressed') === 'true')
        ?.getAttribute('aria-label') ?? null;
    const first = pressed();
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(pressed()).not.toBe(first);
    fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(pressed()).toBe(first);

    fireEvent.keyDown(window, { key: 'Backspace' });
    expect(
      screen.getByRole('heading', { name: 'Found, left out' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('You dropped it from the edit.'),
    ).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    await act(() => new Promise(r => setTimeout(r, 0)));
    expect(views.getState().view).toEqual({ name: 'edit', id });
    expect(services.edit.getState().timeline?.clips).toBe(before);
  });
});
