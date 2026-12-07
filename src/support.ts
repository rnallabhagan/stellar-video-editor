/**
 * Whether this browser can run the editor: WebCodecs to decode and encode
 * on the device, plus workers and OffscreenCanvas for the preview. A quick
 * check with no side effects; codec support itself is checked on export.
 */
export function isEditorSupported(): boolean {
  const scope = globalThis as Record<string, unknown>;
  return [
    'VideoDecoder',
    'VideoEncoder',
    'AudioDecoder',
    'AudioEncoder',
    'OffscreenCanvas',
    'Worker',
  ].every(name => typeof scope[name] === 'function');
}
