import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VideoEditor } from '../src/index.js';

test('uses default options', () => {
  const editor = new VideoEditor();
  assert.equal(editor.width, 1920);
  assert.equal(editor.fps, 30);
});

test('appends clips and computes duration', () => {
  const editor = new VideoEditor();
  editor.addClip({ src: 'a.mp4', duration: 5 }).addClip({ src: 'b.mp4', duration: 3 });
  assert.equal(editor.clips[1].start, 5);
  assert.equal(editor.getDuration(), 8);
});

test('rejects invalid clips', () => {
  assert.throws(() => new VideoEditor().addClip({ duration: 1 }), TypeError);
});
