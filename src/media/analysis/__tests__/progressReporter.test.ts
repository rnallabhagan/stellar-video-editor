import type { AnalyzeProgress } from 'stellar-core/types/media';
import { ProgressReporter } from '../progressReporter';

// Ported from Android ProgressReporterTest.kt.

function setup(hasAudio = true) {
  let now = 0;
  const events: AnalyzeProgress[] = [];
  const reporter = new ProgressReporter(
    'uri',
    e => events.push(e),
    100,
    () => now,
  );
  if (!hasAudio) {
    // Without audio, the audio side reports 1.0 straight away.
    reporter.setAudio(1);
    events.length = 0;
    now += 100;
  }
  return {
    reporter,
    events,
    tick: (ms: number) => {
      now += ms;
    },
  };
}

describe('progress (Android ProgressReporterTest)', () => {
  it('is the slower of video and audio', () => {
    const { reporter, events, tick } = setup();
    reporter.setVideo(0.8);
    tick(100);
    reporter.setAudio(0.4);
    expect(events.at(-1)?.progress).toBeCloseTo(0.4 * 0.99, 9);
    expect(events.at(-1)?.stage).toBe('audio');
  });

  it('follows video only for a clip without audio', () => {
    const { reporter, events } = setup(false);
    reporter.setVideo(0.5);
    expect(events.at(-1)?.progress).toBeCloseTo(0.5 * 0.99, 9);
    expect(events.at(-1)?.stage).toBe('frames');
  });

  it('is throttled', () => {
    const { reporter, events, tick } = setup();
    reporter.setVideo(0.1);
    tick(50);
    reporter.setVideo(0.2);
    tick(60);
    reporter.setVideo(0.3);
    expect(events).toHaveLength(2);
  });

  it('never goes backwards', () => {
    const { reporter, events, tick } = setup(false);
    reporter.setVideo(0.6);
    tick(100);
    reporter.setVideo(0.3);
    expect(events.at(-1)?.progress).toBeCloseTo(0.6 * 0.99, 9);
  });

  it('always sends done, as 1', () => {
    const { reporter, events } = setup();
    reporter.setVideo(0.5);
    reporter.done(); // same instant: not throttled
    expect(events.at(-1)).toEqual({ uri: 'uri', progress: 1, stage: 'done' });
  });
});
