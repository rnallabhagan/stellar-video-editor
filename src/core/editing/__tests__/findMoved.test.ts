import { makeSignals } from '../../engine/__fixtures__/signals';
import type { ProbeResult } from '../../types/media';
import { createEditStore } from '../../state/editStore';
import { createHistoryStore } from '../../state/historyStore';
import { relinkByName } from '../findMoved';

const footage = [0, 1].map(i =>
  makeSignals({
    uri: `old://${i}`,
    durationSec: 40,
    createdAtMs: i,
    motion: t => 0.05 + 0.3 * Math.max(0, Math.sin(t + i)),
  }),
);
const names: Record<string, string> = {
  'old://0': 'Beach.mp4',
  'old://1': 'party.mov',
};

it('puts picked files back in the place of missing videos with the same name', async () => {
  const edit = createEditStore();
  const history = createHistoryStore(edit);
  edit.getState().startNew(footage.map(f => f.uri));
  edit.getState().setSignals(footage);
  const timeline = edit.getState().timeline;
  if (!timeline) throw new Error('no edit');
  edit.getState().openProject(
    {
      id: 'p',
      title: 'x',
      createdAt: 1,
      updatedAt: 1,
      sourceUris: footage.map(f => f.uri),
      preset: 'action',
      timeline,
    },
    footage,
    ['old://0', 'old://1'],
  );
  history.getState().change(() => edit.getState().setTarget(15));
  const found = await relinkByName({
    edit,
    history,
    analysis: {
      analyzeWithCache: async uri => ({
        signals: { ...footage[0], uri },
        fromCache: false,
      }),
    },
    media: {
      probe: async () => ({ durationSec: 40 } as ProbeResult),
    },
    picked: [
      { uri: 'new://a', name: 'beach.MP4' },
      { uri: 'new://b', name: 'other.mp4' },
    ],
    nameOf: async uri => names[uri] ?? null,
  });
  expect(found).toBe(1);
  expect(edit.getState().missing).toEqual(['old://1']);
  expect(edit.getState().sourceUris).toContain('new://a');
  expect(edit.getState().timeline?.clips.some(c => c.uri === 'old://0')).toBe(
    false,
  );
  expect(history.getState().past).toHaveLength(0);
});
