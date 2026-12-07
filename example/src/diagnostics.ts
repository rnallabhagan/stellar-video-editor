/** What this browser can do, for the Phase 1 findings. */
export type Check = { label: string; value: string; ok: boolean | null };

async function videoEncoderSupports(
  codec: string,
  width: number,
  height: number,
  framerate: number,
): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false;
  try {
    const result = await VideoEncoder.isConfigSupported({
      codec,
      width,
      height,
      framerate,
      bitrate: 8_000_000,
    });
    return result.supported === true;
  } catch {
    return false;
  }
}

async function videoDecoderSupports(codec: string): Promise<boolean> {
  if (typeof VideoDecoder === 'undefined') return false;
  try {
    const result = await VideoDecoder.isConfigSupported({
      codec,
      codedWidth: 1920,
      codedHeight: 1080,
    });
    return result.supported === true;
  } catch {
    return false;
  }
}

async function audioEncoderSupports(codec: string): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined') return false;
  try {
    const result = await AudioEncoder.isConfigSupported({
      codec,
      sampleRate: 48_000,
      numberOfChannels: 2,
      bitrate: 128_000,
    });
    return result.supported === true;
  } catch {
    return false;
  }
}

const yes = (ok: boolean): Check['value'] => (ok ? 'yes' : 'no');

export async function runChecks(): Promise<Check[]> {
  const [h264Enc1080, h264Enc1080p60, aacEnc, h264Dec, hevcDec, vp9Dec] =
    await Promise.all([
      videoEncoderSupports('avc1.640028', 1920, 1080, 30),
      videoEncoderSupports('avc1.64002A', 1920, 1080, 60),
      audioEncoderSupports('mp4a.40.2'),
      videoDecoderSupports('avc1.640028'),
      videoDecoderSupports('hvc1.1.6.L123.B0'),
      videoDecoderSupports('vp09.00.40.08'),
    ]);
  const isolated = globalThis.crossOriginIsolated === true;
  return [
    { label: 'Cross-origin isolated', value: yes(isolated), ok: null },
    {
      label: 'SharedArrayBuffer',
      value: yes(typeof SharedArrayBuffer !== 'undefined'),
      ok: null,
    },
    {
      label: 'WebCodecs (VideoDecoder)',
      value: yes(typeof VideoDecoder !== 'undefined'),
      ok: typeof VideoDecoder !== 'undefined',
    },
    {
      label: 'OffscreenCanvas',
      value: yes(typeof OffscreenCanvas !== 'undefined'),
      ok: typeof OffscreenCanvas !== 'undefined',
    },
    { label: 'Decode H.264 1080p', value: yes(h264Dec), ok: h264Dec },
    { label: 'Decode HEVC 1080p', value: yes(hevcDec), ok: null },
    { label: 'Decode VP9 1080p', value: yes(vp9Dec), ok: null },
    {
      label: 'Encode H.264 1080p30',
      value: yes(h264Enc1080),
      ok: h264Enc1080,
    },
    {
      label: 'Encode H.264 1080p60',
      value: yes(h264Enc1080p60),
      ok: null,
    },
    { label: 'Encode AAC', value: yes(aacEnc), ok: aacEnc },
    {
      label: 'Viewport',
      value: `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio}x`,
      ok: null,
    },
    {
      label: 'Device memory',
      value: String(
        (navigator as Navigator & { deviceMemory?: number }).deviceMemory ??
          'unknown',
      ),
      ok: null,
    },
    { label: 'User agent', value: navigator.userAgent, ok: null },
  ];
}

export function reportText(
  checks: readonly Check[],
  timings: readonly string[],
): string {
  return [
    ...checks.map(c => `${c.label}: ${c.value}`),
    ...(timings.length ? ['', ...timings] : []),
  ].join('\n');
}
