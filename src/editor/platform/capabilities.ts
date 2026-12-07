/**
 * Browser features the editor will need. WebCodecs decodes and encodes
 * video; OPFS stores projects and media caches; cross-origin isolation
 * allows SharedArrayBuffer (SQLite WASM, worker frame buffers).
 */
export interface Capabilities {
  webCodecs: boolean;
  opfs: boolean;
  crossOriginIsolated: boolean;
}

/** The parts of `window` the check reads, so tests can pass a fake. */
export interface CapabilityEnv {
  VideoDecoder?: unknown;
  VideoEncoder?: unknown;
  crossOriginIsolated?: boolean;
  navigator?: { storage?: { getDirectory?: unknown } };
}

export function detectCapabilities(env: CapabilityEnv): Capabilities {
  return {
    webCodecs:
      typeof env.VideoDecoder === 'function' &&
      typeof env.VideoEncoder === 'function',
    opfs: typeof env.navigator?.storage?.getDirectory === 'function',
    crossOriginIsolated: env.crossOriginIsolated === true,
  };
}

/** True when every feature the editor needs is present. */
export function isSupported(caps: Capabilities): boolean {
  return caps.webCodecs && caps.opfs && caps.crossOriginIsolated;
}
