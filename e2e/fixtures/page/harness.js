// The e2e host page: mounts the built package the way a host app does.
// Tests drive it through window.harness (page.evaluate).
import {
  createStellarEditor,
  isEditorError,
  isEditorSupported,
} from '/dist/index.js';

const CDN = 'http://localhost:4311';

/** A short-lived token from the app server, fetched again when it runs out. */
async function freshToken() {
  const response = await fetch('/token');
  const { token } = await response.json();
  harness.tokensFetched += 1;
  return token;
}

/** The optional fields a spec passes through: id, and a song's title / artist. */
const ids = spec =>
  Object.fromEntries(
    ['id', 'title', 'artist'].flatMap(key =>
      spec[key] === undefined ? [] : [[key, spec[key]]],
    ),
  );

/** Turns a test's input spec (plain JSON) into a VideoInput or AudioInput. */
async function toInput(spec) {
  const at = path => (spec.cdn ? CDN : '') + path;
  switch (spec.kind) {
    case 'file': {
      const blob = await (await fetch(spec.path)).blob();
      const file = new File([blob], spec.path.split('/').pop(), {
        type: blob.type,
      });
      return spec.id || spec.title
        ? { type: 'file', file, ...ids(spec) }
        : file;
    }
    case 'url': {
      const input = {
        type: 'url',
        url: new URL(at(spec.path), location.href).href,
      };
      Object.assign(input, ids(spec));
      if (spec.token) {
        // A new token whenever the old one is refused: the editor calls this
        // before every request.
        let token = null;
        let uses = 0;
        input.headers = async () => {
          if (!token || uses >= spec.token) {
            token = await freshToken();
            uses = 0;
          }
          uses += 1;
          return { Authorization: `Bearer ${token}` };
        };
      }
      return input;
    }
    case 'loader':
      return {
        type: 'loader',
        name: spec.path.split('/').pop(),
        ...ids(spec),
        load: async signal => {
          harness.loads += 1;
          const response = await fetch(spec.path, { signal });
          if (!spec.trickle) return response.blob();
          // A slow download handed over as a Response: about 32 KB (or
          // `trickle` KB) every 100 ms, so the editor can analyse while it
          // comes in.
          const step =
            (typeof spec.trickle === 'number' ? spec.trickle : 32) * 1024;
          const bytes = new Uint8Array(await response.arrayBuffer());
          let at = 0;
          const body = new ReadableStream({
            async pull(controller) {
              await new Promise(r => setTimeout(r, 100));
              const next = bytes.subarray(at, at + step);
              at += next.byteLength;
              controller.enqueue(next.slice());
              if (at >= bytes.length) controller.close();
            },
          });
          return new Response(body, {
            headers: {
              'Content-Length': String(bytes.length),
              'Content-Type': response.headers.get('Content-Type') ?? '',
            },
          });
        },
      };
    default:
      throw new Error(`unknown input kind ${spec.kind}`);
  }
}

const describe = error =>
  isEditorError(error)
    ? {
        code: error.code,
        message: error.message,
        inputId: error.inputId ?? null,
      }
    : { code: null, message: String(error), inputId: null };

const harness = {
  supported: isEditorSupported(),
  editor: null,
  events: [],
  exports: [],
  loads: 0,
  tokensFetched: 0,
  /** What the editor asked the host's picker for, in order. */
  picks: [],
  /** Answers the open pick (pickWith: true): resolves with these inputs. */
  answerPick: null,

  /** Mounts the editor; resolves once it is mounted (not made). */
  async mount({
    inputs,
    config = {},
    pickWith = false,
    music = [],
    musicPick = false,
  }) {
    const files = await Promise.all(inputs.map(toInput));
    const songs = await Promise.all(music.map(toInput));
    const element = document.getElementById('editor');
    // The host's picker: records what the editor asked for and waits for
    // the test to answer (answerPick) or the editor to cancel.
    const picker = request =>
      new Promise((resolve, reject) => {
        const pick = {
          kind: request.kind,
          maxCount: request.maxCount,
          selectedIds: [...request.selectedIds],
          aborted: false,
        };
        this.picks.push(pick);
        request.signal.addEventListener('abort', () => {
          pick.aborted = true;
          reject(request.signal.reason);
        });
        this.answerPick = async specs => {
          this.answerPick = null;
          resolve(await Promise.all(specs.map(toInput)));
        };
      });
    const onRequestFiles = pickWith ? picker : undefined;
    const onRequestMusic = musicPick ? picker : undefined;
    if (songs.length > 0) config = { ...config, music: songs };
    this.editor = createStellarEditor(element, {
      files,
      onRequestFiles,
      onRequestMusic,
      config: { quality: '720p', lengthSec: 15, ...config },
      onExport: async result => {
        const response = await fetch(
          `/__export?name=${encodeURIComponent(result.fileName)}`,
          { method: 'POST', body: result.blob },
        );
        if (!response.ok) throw new Error('could not save the export');
        this.exports.push({
          fileName: result.fileName,
          durationSec: result.durationSec,
          width: result.width,
          height: result.height,
          size: result.blob.size,
        });
      },
      onClose: event => {
        this.events.push({
          type: 'close',
          reason: event.reason,
          error: event.error ? describe(event.error) : null,
        });
      },
      onError: error => this.events.push({ type: 'error', ...describe(error) }),
    });
  },

  destroy() {
    this.editor?.destroy();
    this.editor = null;
  },

  closes() {
    return this.events.filter(e => e.type === 'close');
  },
  errors() {
    return this.events.filter(e => e.type === 'error');
  },
};

window.harness = harness;
