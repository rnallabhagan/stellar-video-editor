import {
  act,
  createEvent,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import type { RampPoint } from 'stellar-core/types/timeline';
import type { Services } from '../../../app/services';
import { pickNext, servicesOn } from '../../../test/fakeMedia';
import { fakePlayerFactory } from '../../../test/fakePlayer';
import { renderApp } from '../../../test/fixtures';

/** The first open decodes pictures; a busy machine (tests in parallel) is slower. */
const SLOW = { timeout: 5000 };

const video = (name: string): File =>
  new File(['…'], name, { type: 'video/mp4', lastModified: 1 });

/** A real edit from two picked files, made and saved like Making video does. */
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

describe('Edit video', () => {
  beforeEach(() => localStorage.clear());

  it('a new edit opens here at once: clips load on the timeline, Play waits until it is made', async () => {
    const player = fakePlayerFactory();
    const services = servicesOn(new IDBFactory(), player.make);
    const uris = await Promise.all(
      [video('beach.mp4'), video('party.mov')].map(file =>
        services.mediaLibrary.add({ file }),
      ),
    );
    const making = services.maker.getState().start(uris);
    const { views } = renderApp({ name: 'making' }, services);

    // The timeline shows a loading block per picked clip with its analysis
    // ("45% Analysing"); the viewer a spinner; Play is off.
    expect(
      await screen.findAllByRole('group', { name: /^Adding / }),
    ).toHaveLength(2);
    expect(
      screen.getByRole('status', { name: 'Loading your edit' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Analysing|^Ready$/)).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled();

    // Made: the same screen shows the edit, paused, and Play turns on.
    await making;
    await waitFor(() => expect(views.getState().view.name).toBe('edit'), SLOW);
    expect(screen.queryByRole('group', { name: /^Adding / })).toBeNull();
    const play = await screen.findByRole('button', { name: 'Play' });
    await waitFor(() => expect(play).toBeEnabled(), SLOW);
    expect(player.calls).not.toContain('play');
  });

  it('opens the edit just made: plays it, changes it, Undo puts it back', async () => {
    const player = fakePlayerFactory();
    const services = servicesOn(new IDBFactory(), player.make);
    const id = await madeEdit(services);
    renderApp({ name: 'edit', id }, services);

    // The edit is in the store: the player gets it at once (as native
    // plays it) but never starts by itself; Play turns on once it's loaded.
    const play = await screen.findByRole('button', { name: 'Play' }, SLOW);
    await waitFor(() => expect(play).toBeEnabled(), SLOW);
    expect(player.calls[0]).toBe('load');
    expect(player.calls).not.toContain('play');
    const timeline = services.edit.getState().timeline;
    expect(player.loaded[0].clips.map(c => c.uri)).toEqual(
      timeline?.clips.map(c => c.uri),
    );

    // The bin lists both picked videos by name.
    const bin = screen.getByRole('region', { name: 'Clips' });
    expect(within(bin).getByText('beach')).toBeInTheDocument();
    expect(within(bin).getByText('party')).toBeInTheDocument();

    // Space plays and pauses (anywhere but in a control that uses it).
    fireEvent.keyDown(window, { key: ' ' });
    expect(
      await screen.findByRole('button', { name: 'Pause' }),
    ).toBeInTheDocument();
    fireEvent.keyDown(window, { key: ' ' });
    await act(() => new Promise(r => setTimeout(r, 50)));
    expect(
      await screen.findByRole('button', { name: 'Play' }),
    ).toBeInTheDocument();

    // Size: one click, one Undo step; the chip follows. Wide clips start wide.
    const sizes = screen.getByRole('radiogroup', { name: 'Aspect ratio' });
    expect(
      within(sizes).getByRole('radio', { name: /16:9 Wide/ }),
    ).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(sizes).getByRole('radio', { name: /1:1 Square/ }));
    expect(services.edit.getState().timeline?.aspect).toBe('1:1');
    expect(
      screen.getByRole('button', { name: /^Video settings: 1:1 Square/ }),
    ).toBeInTheDocument();
    const undo = screen.getByRole('button', { name: /^Undo/ });
    expect(undo).toBeEnabled();
    fireEvent.keyDown(window, { key: 'z', metaKey: true, ctrlKey: true });
    fireEvent.click(undo);
    expect(services.edit.getState().timeline?.aspect).toBe('16:9');
    expect(screen.getByRole('button', { name: /^Redo/ })).toBeEnabled();

    // Standard mode cuts the first edit freely; Cut on the beat moves the
    // clips onto the beats, one Undo step.
    expect(services.edit.getState().timeline?.snapToBeat).toBe(false);
    const beat = screen.getAllByRole('switch', { name: 'Cut on the beat' });
    fireEvent.click(beat[0]);
    expect(services.edit.getState().timeline?.snapToBeat).toBeUndefined();
    for (const s of screen.getAllByRole('switch', { name: 'Cut on the beat' }))
      expect(s).toHaveAttribute('aria-checked', 'true');

    // The player follows the changed edit (a moment later).
    await act(() => new Promise(r => setTimeout(r, 300)));
    expect(player.calls.filter(c => c === 'load').length).toBeGreaterThan(1);
  });

  it('opens straight onto its timeline: clips first, their pictures as they come', async () => {
    const base = servicesOn(new IDBFactory(), fakePlayerFactory().make);
    const id = await madeEdit(base);
    // Pictures wait until let go, as a slow phone's do.
    let letGo = false;
    const held: (() => void)[] = [];
    const getThumbnail = vi.fn(
      (uri: string, sec: number) =>
        new Promise<string>(resolve => {
          const answer = () =>
            resolve(`data:image/jpeg;base64,${btoa(`${uri}@${sec}`)}`);
          if (letGo) answer();
          else held.push(answer);
        }),
    );
    renderApp(
      { name: 'edit', id },
      { ...base, media: { ...base.media, getThumbnail } },
    );

    // The clips are on the timeline before any picture: each one waits.
    const list = await screen.findByRole(
      'listbox',
      { name: /clips in the edit/i },
      SLOW,
    );
    const clips = within(list).getAllByRole('option');
    expect(clips.length).toBeGreaterThan(0);
    for (const clip of clips)
      expect(clip).toHaveAttribute('data-still', 'loading');
    expect(screen.queryByText(/^Opening /)).not.toBeInTheDocument();
    expect(getThumbnail).toHaveBeenCalled();

    // The pictures fill in where the clips already are.
    await act(async () => {
      letGo = true;
      held.splice(0).forEach(answer => answer());
      await new Promise(r => setTimeout(r, 50));
    });
    await waitFor(() => {
      for (const clip of within(list).getAllByRole('option'))
        expect(clip).not.toHaveAttribute('data-still');
    });
  });

  it('on a phone the edit opens paused on its first frame', async () => {
    const player = fakePlayerFactory();
    const services = servicesOn(new IDBFactory(), player.make);
    const id = await madeEdit(services);
    renderApp({ name: 'edit', id }, services, { phone: true });

    expect(
      await screen.findByRole('button', { name: 'Play' }, SLOW),
    ).toBeInTheDocument();
    await act(() => new Promise(r => setTimeout(r, 100)));
    expect(player.calls).toContain('load');
    expect(player.calls).not.toContain('play');
  });

  it('Filters: swatches from one frame, each made once, kept when it reopens', async () => {
    const base = servicesOn(new IDBFactory(), fakePlayerFactory().make);
    const id = await madeEdit(base);
    const getThumbnail = vi.fn(base.media.getThumbnail);
    const getFilterThumbnail = vi.fn(
      async (uri: string, sec: number, filterId: string) =>
        `data:image/jpeg;base64,${btoa(`${uri}@${sec}:${filterId}`)}`,
    );
    renderApp(
      { name: 'edit', id },
      { ...base, media: { ...base.media, getThumbnail, getFilterThumbnail } },
    );
    const list = await screen.findByRole(
      'listbox',
      { name: /clips in the edit/i },
      SLOW,
    );
    const first = within(list).getAllByRole('option')[0];
    fireEvent.pointerDown(first, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(first, { button: 0, pointerId: 1 });
    const tabs = screen.getByRole('tablist', { name: 'Clip tools' });
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Filters' }));

    const row = await screen.findByRole('radiogroup', { name: 'Filters' });
    await waitFor(() => {
      for (const swatch of within(row).getAllByRole('radio'))
        expect(swatch.querySelector('img')).not.toBeNull();
    });
    const made = getFilterThumbnail.mock.calls.map(c => c[2]);
    expect(new Set(made).size).toBe(made.length); // each filter once
    const plain = () =>
      getThumbnail.mock.calls.filter(([, , width]) => width === 200).length;
    expect(plain()).toBe(1);

    // Back to Clip and to Filters again: the swatches are kept.
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Clip' }));
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Filters' }));
    const again = await screen.findByRole('radiogroup', { name: 'Filters' });
    for (const swatch of within(again).getAllByRole('radio'))
      expect(swatch.querySelector('img')).not.toBeNull();
    await act(() => new Promise(r => setTimeout(r, 50)));
    expect(getFilterThumbnail.mock.calls.length).toBe(made.length);
    expect(plain()).toBe(1);
  });

  it('a picked clip: its tools, split, move, duplicate, delete, Undo', async () => {
    const services = servicesOn(new IDBFactory(), fakePlayerFactory().make);
    const id = await madeEdit(services);
    renderApp({ name: 'edit', id }, services);
    const ids = () =>
      services.edit.getState().timeline?.clips.map(c => c.id) ?? [];
    const list = await screen.findByRole(
      'listbox',
      {
        name: /clips in the edit/i,
      },
      SLOW,
    );
    const before = ids();

    // Pick the first clip: the inspector swaps to it.
    fireEvent.pointerDown(within(list).getAllByRole('option')[0], {
      button: 0,
      pointerId: 1,
    });
    fireEvent.pointerUp(within(list).getAllByRole('option')[0], {
      button: 0,
      pointerId: 1,
    });
    expect(within(list).getAllByRole('option')[0]).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(
      screen.getByRole('heading', { name: /^Clip 1 · / }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
    // Its tabs: Clip, Effects, Filters, Adjust; ← → move between them.
    const tabs = screen.getByRole('tablist', { name: 'Clip tools' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map(x => x.textContent),
    ).toEqual(['Clip', 'Effects', 'Filters', 'Adjust', 'Transition']);
    fireEvent.keyDown(within(tabs).getByRole('tab', { name: 'Clip' }), {
      key: 'ArrowRight',
    });
    expect(
      screen.getByRole('button', { name: 'Add Zoom punch at the playhead' }),
    ).toBeInTheDocument();
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Adjust' }));
    expect(
      screen.getByRole('slider', { name: 'Exposure' }),
    ).toBeInTheDocument();
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Clip' }));
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();

    // ⌥ → moves it one place; it stays picked.
    fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true });
    expect(ids()[1]).toBe(before[0]);
    expect(
      screen.getByRole('heading', { name: /^Clip 2 · / }),
    ).toBeInTheDocument();

    // Right-click → Duplicate: the copy is picked.
    fireEvent.contextMenu(within(list).getAllByRole('option')[1], {
      clientX: 300,
      clientY: 700,
    });
    const menu = screen.getByRole('menu');
    expect(
      within(menu).getByRole('menuitem', { name: /Duplicate/ }),
    ).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Duplicate/ }));
    expect(ids()).toHaveLength(before.length + 1);
    expect(
      screen.getByRole('heading', { name: /^Clip 3 · / }),
    ).toBeInTheDocument();

    // ⌫ deletes the picked clip; the video's settings come back.
    fireEvent.keyDown(window, { key: 'Backspace' });
    expect(ids()).toHaveLength(before.length);
    expect(
      screen.getByRole('heading', { name: 'Video settings' }),
    ).toBeInTheDocument();

    // S splits the clip under the playhead (at 0 s: on a cut, so it says why).
    fireEvent.keyDown(window, { key: 's' });
    expect(await screen.findByText(/Can’t split here/)).toBeInTheDocument();

    // Esc lets go of a picked clip.
    fireEvent.keyDown(within(list).getAllByRole('option')[0], { key: 'Enter' });
    expect(
      screen.getByRole('heading', { name: /^Clip 1 · / }),
    ).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(
      screen.getByRole('heading', { name: 'Video settings' }),
    ).toBeInTheDocument();

    // Undo steps back through delete, duplicate and move.
    for (let i = 0; i < 3; i++)
      fireEvent.click(screen.getByRole('button', { name: /^Undo/ }));
    expect(ids()).toEqual(before);
  });

  it('Undo / Redo say what they reverse; ? lists every key', async () => {
    const services = servicesOn(new IDBFactory(), fakePlayerFactory().make);
    const id = await madeEdit(services);
    renderApp({ name: 'edit', id }, services);
    const sizes = await screen.findByRole(
      'radiogroup',
      { name: 'Aspect ratio' },
      SLOW,
    );
    fireEvent.click(within(sizes).getByRole('radio', { name: /9:16 Tall/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo size' }));
    expect(services.edit.getState().timeline?.aspect).toBe('16:9');
    expect(screen.getByRole('button', { name: 'Redo size' })).toBeEnabled();

    fireEvent.keyDown(window, { key: '?', shiftKey: true });
    const sheet = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(sheet).getByText('Split at playhead')).toBeInTheDocument();
    expect(
      within(sheet).getByText('Move clip left / right'),
    ).toBeInTheDocument();
  });

  it('Trim: T opens the whole video, edges move in beats, Done is one step', async () => {
    const services = servicesOn(new IDBFactory(), fakePlayerFactory().make);
    const id = await madeEdit(services);
    renderApp({ name: 'edit', id }, services);
    const list = await screen.findByRole(
      'listbox',
      { name: /clips in the edit/i },
      SLOW,
    );
    const first = within(list).getAllByRole('option')[0];
    fireEvent.keyDown(first, { key: 'Enter' });
    const before = services.edit.getState().timeline?.clips[0];

    fireEvent.keyDown(window, { key: 't' });
    expect(
      screen.getByText('Trim · choose the part to keep'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Export/ })).toBeNull();
    const end = screen.getByRole('slider', { name: 'End of the part' });
    fireEvent.keyDown(end, { key: 'ArrowLeft' });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    const after = services.edit.getState().timeline?.clips[0];
    expect(after?.outSec).toBeLessThan(before?.outSec ?? 0);
    expect(after?.inSec).toBeCloseTo(before?.inSec ?? -1, 3);
    expect(
      screen.getByRole('button', { name: 'Undo trim clip 1' }),
    ).toBeEnabled();
    expect(screen.getByRole('button', { name: /^Export/ })).toBeInTheDocument();

    // Delete makes the part a dashed spare; Add to edit brings it back.
    const count = services.edit.getState().timeline?.clips.length ?? 0;
    fireEvent.keyDown(window, { key: 't' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete part 1' }));
    expect(
      screen.getByRole('button', { name: /^Left out, /, pressed: true }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add to edit' }));
    expect(
      screen.getByRole('button', { name: 'Delete part 1' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(services.edit.getState().timeline?.clips).toHaveLength(count);

    // B: Find best part, from the cached scores.
    fireEvent.keyDown(window, { key: 'b' });
    expect(
      await screen.findByText(/^Best part: |No clearly better part/),
    ).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText('Trim · choose the part to keep')).toBeNull();
  });

  it('Speed: the curve below, Apply is one step; Esc leaves it', async () => {
    const player = fakePlayerFactory();
    const services = servicesOn(new IDBFactory(), player.make);
    const id = await madeEdit(services);
    const { views } = renderApp({ name: 'edit', id }, services);
    const list = await screen.findByRole(
      'listbox',
      { name: /clips in the edit/i },
      SLOW,
    );
    fireEvent.keyDown(within(list).getAllByRole('option')[0], { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: /^Speed, now/ }));

    // Its own address; the inspector and the timeline panel change.
    expect(views.getState().view).toEqual({ name: 'speed', id });
    expect(screen.getByText('Speed · Clip 1')).toBeInTheDocument();
    expect(screen.getByText('Speed curve')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Export/ })).toBeNull();
    // Store edition: no ramp shapes, no snap switch.
    expect(
      screen.queryByRole('radiogroup', { name: 'Ramp shapes' }),
    ).toBeNull();
    expect(
      screen.queryByRole('switch', { name: 'Snap ramps to beats' }),
    ).toBeNull();

    // Ramp: point 2 selected; ↓ makes it slower (×1.1 a press).
    fireEvent.click(screen.getByRole('radio', { name: 'Ramp' }));
    expect(screen.getByText('Point 2')).toBeInTheDocument();
    for (let i = 0; i < 3; i++) fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(screen.getByText(/^0\.8× at /)).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Point 2' })).toHaveAttribute(
      'aria-valuenow',
      '0.75',
    );
    // ⌫ never deletes the clip here; on an end point it does nothing.
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    fireEvent.keyDown(window, { key: 'Backspace' });
    expect(screen.getAllByRole('slider', { name: /^Point / })).toHaveLength(3);
    expect(
      services.edit.getState().timeline?.clips[0].speedRamp,
    ).toBeUndefined();

    // The player plays the edit as Apply would leave it.
    await act(() => new Promise(r => setTimeout(r, 300)));
    expect(
      player.loaded[player.loaded.length - 1].clips[0].speedSteps,
    ).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Apply speed' }));
    expect(services.edit.getState().timeline?.clips[0].speedRamp).toHaveLength(
      3,
    );
    expect(
      screen.getByRole('button', { name: 'Undo speed clip 1' }),
    ).toBeEnabled();
    await act(() => new Promise(r => setTimeout(r, 0)));
    expect(views.getState().view).toEqual({ name: 'edit', id });
    expect(screen.getByRole('button', { name: /^Export/ })).toBeInTheDocument();

    // Again from the right-click menu, then Esc: nothing changes.
    // (The clip lanes came back: the curve had taken their place.)
    const lanes = screen.getByRole('listbox', { name: /clips in the edit/i });
    const option = within(lanes).getAllByRole('option')[0];
    fireEvent.contextMenu(option, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: /^Speed/ }));
    expect(screen.getByText('Speed · Clip 1')).toBeInTheDocument();
    const before = services.edit.getState().timeline;
    fireEvent.keyDown(window, { key: 'Escape' });
    await act(() => new Promise(r => setTimeout(r, 0)));
    expect(screen.queryByText('Speed · Clip 1')).toBeNull();
    expect(services.edit.getState().timeline).toBe(before);
  });

  it('Speed with the add-on: ramp shapes and Snap ramps to beats', async () => {
    const dip = [
      { t: 0, speed: 1 },
      { t: 0.5, speed: 0.3 },
      { t: 1, speed: 1 },
    ];
    const snapToBeats = vi.fn((points: readonly RampPoint[]) => [...points]);
    const services = servicesOn(new IDBFactory(), fakePlayerFactory().make, {
      featureIds: ['test-addon'],
      speed: {
        presets: [{ id: 'test-dip', label: 'Dip', points: dip }],
        snapToBeats,
      },
    });
    const id = await madeEdit(services);
    renderApp({ name: 'edit', id }, services);
    const list = await screen.findByRole(
      'listbox',
      { name: /clips in the edit/i },
      SLOW,
    );
    fireEvent.keyDown(within(list).getAllByRole('option')[0], { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: /^Speed, now/ }));
    fireEvent.click(screen.getByRole('radio', { name: 'Ramp' }));

    const shapes = screen.getByRole('radiogroup', { name: 'Ramp shapes' });
    expect(
      within(shapes).getByRole('radio', { name: 'Custom' }),
    ).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(shapes).getByRole('radio', { name: 'Dip' }));
    expect(snapToBeats).toHaveBeenCalled();
    expect(screen.getByText(/^0\.3× at /)).toBeInTheDocument();
    expect(
      screen.getByRole('switch', { name: 'Snap ramps to beats' }),
    ).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Apply speed' }));
    expect(
      services.edit.getState().timeline?.clips[0].speedRamp?.[1].speed,
    ).toBeCloseTo(0.3);
  });

  it('Transition: a cut dot opens the clip’s Transition tab; Done keeps it as one step', async () => {
    const services = servicesOn(new IDBFactory(), fakePlayerFactory().make);
    const id = await madeEdit(services);
    renderApp({ name: 'edit', id }, services);
    await screen.findByRole('listbox', { name: /clips in the edit/i }, SLOW);
    const first = () => services.edit.getState().timeline?.clips[0];
    const dot = (): HTMLElement =>
      screen.getByRole('button', { name: /^Cut after clip 1 \(into clip 2\)/ });

    fireEvent.click(dot());
    expect(
      screen.getByRole('tab', { name: 'Transition', selected: true }),
    ).toBeInTheDocument();
    expect(screen.getByText('Clip 1 → Clip 2')).toBeInTheDocument();
    expect(screen.getByText('Clip 1 ends')).toBeInTheDocument();
    expect(screen.getByText('Clip 2 starts')).toBeInTheDocument();
    // (Looked up each time: the panel is made afresh for each cut.)
    const tiles = (): HTMLElement =>
      screen.getByRole('radiogroup', { name: 'Transitions' });
    expect(within(tiles()).getAllByRole('radio')).toHaveLength(9);
    expect(within(tiles()).getByRole('radio', { name: 'Cut' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    // Cut: no length.
    expect(screen.getByText('Instant')).toBeInTheDocument();
    // Store edition: no Centre on the beat.
    expect(
      screen.queryByRole('switch', { name: 'Centre on the beat' }),
    ).toBeNull();

    // A draft: the lane shows it, the edit waits for Done.
    fireEvent.click(within(tiles()).getByRole('radio', { name: 'Dissolve' }));
    expect(first()?.transitionOut).toBeUndefined();
    expect(dot()).toHaveAccessibleName(/: Dissolve$/);
    expect(screen.getByText(/^1 beat · \d\.\d\d s$/)).toBeInTheDocument();

    // Length: → is the next stop (2 beats).
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Length' }), {
      key: 'ArrowRight',
    });
    expect(screen.getByText(/^2 beats · \d\.\d\d s$/)).toBeInTheDocument();

    // ↓ the next cut; ↑ back (the draft goes along).
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(screen.getByText('Clip 2 → Clip 3')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(screen.getByText('Clip 1 → Clip 2')).toBeInTheDocument();

    // Space plays the preview, not the edit.
    fireEvent.keyDown(window, { key: ' ' });
    expect(
      within(screen.getByRole('region', { name: 'Preview' })).getByRole(
        'button',
        { name: 'Pause' },
      ),
    ).toBeInTheDocument();

    // Match cut: this test media can't compare frames, so a plain match cut.
    fireEvent.click(within(tiles()).getByRole('radio', { name: 'Match cut' }));
    expect(
      await screen.findByText(/Couldn’t compare the frames/),
    ).toBeInTheDocument();
    expect(dot()).toHaveAccessibleName(/: Match cut$/);

    // Back to Dissolve; Done keeps the draft as one Undo step.
    fireEvent.click(within(tiles()).getByRole('radio', { name: 'Dissolve' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(first()?.transitionOut).toMatchObject({ type: 'crossfade' });
    expect(
      screen.getByRole('button', { name: 'Undo transition after clip 1' }),
    ).toBeEnabled();

    // Esc leaves another visit without changes.
    fireEvent.click(dot());
    fireEvent.click(within(tiles()).getByRole('radio', { name: 'Cut' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText('Clip 1 → Clip 2')).toBeNull();
    expect(first()?.transitionOut).toMatchObject({ type: 'crossfade' });
  });

  it('Transition with the add-on: Centre on the beat', async () => {
    const services = servicesOn(new IDBFactory(), fakePlayerFactory().make, {
      featureIds: ['test-addon'],
      transitions: { alignFor: centred => (centred ? undefined : 'end') },
    });
    const id = await madeEdit(services);
    renderApp({ name: 'edit', id }, services);
    await screen.findByRole('listbox', { name: /clips in the edit/i }, SLOW);
    fireEvent.click(
      screen.getByRole('button', { name: /^Cut after clip 1 \(into clip 2\)/ }),
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Fade' }));
    const centre = screen.getByRole('switch', { name: 'Centre on the beat' });
    expect(centre).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(centre);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(
      services.edit.getState().timeline?.clips[0].transitionOut,
    ).toMatchObject({ type: 'dip', align: 'end' });
  });

  it('Add clips: a new video joins the edit; a bin video dropped on the track adds a part', async () => {
    const services = servicesOn(new IDBFactory(), fakePlayerFactory().make);
    const id = await madeEdit(services);
    renderApp({ name: 'edit', id }, services);
    const list = await screen.findByRole(
      'listbox',
      { name: /clips in the edit/i },
      SLOW,
    );
    const count = () => services.edit.getState().timeline?.clips.length ?? 0;
    const before = count();

    pickNext(services, [video('hike.mp4')]);
    fireEvent.click(screen.getByRole('button', { name: /^Add clips \(/ }));
    expect(
      await screen.findByText(/^\d+ clips? added\.$/, {}, SLOW),
    ).toBeInTheDocument();
    // hike is analysed: its highlights join, not one part of it.
    const added = count() - before;
    expect(added).toBeGreaterThan(1);
    expect(screen.getByText(`${added} clips added.`)).toBeInTheDocument();
    const bin = screen.getByRole('region', { name: 'Clips' });
    expect(await within(bin).findByText('hike')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Undo add clips' }),
    ).toBeEnabled();

    // Drag "beach" from the bin to the start of the track.
    const beach = services.edit.getState().sourceUris[0];
    const data = {
      types: ['application/x-stellar-video'],
      getData: () => beach,
      dropEffect: 'none',
    };
    // jsdom's drag events carry no pointer position: give them one.
    const at = (event: Event): Event =>
      Object.defineProperty(event, 'clientX', { value: 0 });
    fireEvent(list, at(createEvent.dragOver(list, { dataTransfer: data })));
    fireEvent(list, at(createEvent.drop(list, { dataTransfer: data })));
    expect(count()).toBe(before + added + 1);
    expect(services.edit.getState().timeline?.clips[0].uri).toBe(beach);
    expect(screen.getByText('Added as clip 1.')).toBeInTheDocument();
  });

  it('Music lane: click picks music; its menu mutes and removes, one step each', async () => {
    const services = servicesOn(new IDBFactory(), fakePlayerFactory().make);
    const id = await madeEdit(services);
    renderApp({ name: 'edit', id }, services);
    await screen.findByRole('listbox', { name: /clips in the edit/i }, SLOW);
    const music = () =>
      services.edit.getState().timeline?.music ?? {
        muted: undefined,
        off: undefined,
      };
    const lane = () =>
      screen.getByRole('button', { name: /^Music: |^No music/ });
    const menuItem = (name: string): HTMLElement => {
      fireEvent.contextMenu(lane(), { clientX: 40, clientY: 600 });
      return screen.getByRole('menuitem', { name });
    };

    fireEvent.click(menuItem('Mute music'));
    expect(music().muted).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Undo mute music' }),
    ).toBeEnabled();
    fireEvent.click(menuItem('Unmute music'));
    expect(music().muted).toBeUndefined();

    fireEvent.click(menuItem('Remove music'));
    expect(music().off).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Undo remove music' }),
    ).toBeEnabled();
    // The empty lane opens the picker; a track brings the music back.
    fireEvent.click(
      screen.getByRole('button', { name: 'No music. Add music' }),
    );
    const picker = screen.getByRole('dialog', { name: 'Music' });
    const tracks = within(picker).getAllByRole('radio');
    expect(tracks.some(r => r.getAttribute('aria-checked') === 'true')).toBe(
      false,
    );
    fireEvent.click(tracks[1]);
    expect(music().off).toBeUndefined();
    expect(within(picker).getAllByRole('radio')[1]).toHaveAttribute(
      'aria-checked',
      'true',
    );
    fireEvent.click(within(picker).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog', { name: 'Music' })).toBeNull();
  });

  it('timeline "+": Add clips after the last clip, + Text adds a text at the playhead', async () => {
    const services = servicesOn(new IDBFactory(), fakePlayerFactory().make);
    const id = await madeEdit(services);
    renderApp({ name: 'edit', id }, services);
    await screen.findByRole('listbox', { name: /clips in the edit/i }, SLOW);
    pickNext(services, [video('hike.mp4')]);
    fireEvent.click(screen.getByRole('button', { name: /^Add clips \(/ }));
    expect(
      await screen.findByText(/^\d+ clips? added\.$/, {}, SLOW),
    ).toBeInTheDocument();

    const [addText] = screen.getAllByRole('button', {
      name: 'Add text at the playhead',
    });
    fireEvent.click(addText);
    // The words field opens empty and focused, ready to type.
    const words = screen.getByRole('textbox', { name: 'Text' });
    expect(words).toHaveFocus();
    expect(words).toHaveAttribute('placeholder', 'Add text');

    // Two more, at the same playhead: one after another, never over each other.
    // A text is selected: New text shows the Add styles again.
    fireEvent.click(screen.getByRole('button', { name: 'New text' }));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Add Marquee text. Tall capitals, rises in',
      }),
    );
    // A text is selected: New text shows the Add styles again.
    fireEvent.click(screen.getByRole('button', { name: 'New text' }));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Add Caption text. Words on a dark box',
      }),
    );
    const blocks = screen.getAllByRole('button', {
      name: /^Text “Add text” at /,
    });
    expect(blocks).toHaveLength(3);

    // An animation preset, one click.
    const presets = screen.getByRole('radiogroup', { name: 'Animation' });
    fireEvent.click(within(presets).getByRole('radio', { name: 'Bounce' }));
    expect(
      within(presets).getByRole('radio', { name: 'Bounce' }),
    ).toHaveAttribute('aria-checked', 'true');
    fireEvent.change(screen.getByRole('textbox', { name: 'Text' }), {
      target: { value: 'Hello' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    const kept = services.edit.getState().timeline?.overlays ?? [];
    // Blank texts aren't kept; the typed one is, with its animation.
    expect(kept.map(o => [o.text, o.animation])).toEqual([['Hello', 'bounce']]);
  });

  it('Add clips: placeholders at once, replaced in place; a failed one offers Retry and Remove', async () => {
    const services = servicesOn(new IDBFactory(), fakePlayerFactory().make);
    const id = await madeEdit(services);
    renderApp({ name: 'edit', id }, services);
    await screen.findByRole('listbox', { name: /clips in the edit/i }, SLOW);
    const count = () => services.edit.getState().timeline?.clips.length ?? 0;
    const before = count();
    const shown: number[] = [];
    const stop = services.pending.subscribe(s => shown.push(s.pending.length));

    pickNext(services, [video('hike.mp4'), video('broken.mp4')]);
    fireEvent.click(screen.getByRole('button', { name: /^Add clips \(/ }));
    expect(
      await screen.findByRole(
        'group',
        { name: 'Couldn’t read broken.mp4' },
        SLOW,
      ),
    ).toBeInTheDocument();
    // Both showed together; hike's part replaced its placeholder (the two
    // are analysed at once, so broken may fail first).
    await waitFor(
      () =>
        expect(
          screen.queryByRole('group', { name: 'Adding hike.mp4' }),
        ).toBeNull(),
      SLOW,
    );
    stop();
    expect(Math.max(...shown)).toBe(2);
    // hike's highlights, not one part of it.
    expect(count()).toBeGreaterThan(before + 1);
    expect(screen.getByRole('button', { name: /^Export/ })).toBeDisabled();
    expect(
      screen.getByText('Export waits until the new clips are in.'),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Try broken.mp4 again' }),
    );
    expect(
      await screen.findByRole(
        'group',
        { name: 'Couldn’t read broken.mp4' },
        SLOW,
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove broken.mp4' }));
    expect(screen.queryByRole('group', { name: /broken/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Export/ })).toBeEnabled();
  }, 20000);
});
