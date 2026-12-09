import {
  MediaError,
  isRemote,
  type MediaBlob,
  type RemoteMedia,
} from 'stellar-media-web';

/** Prefix of the uris of videos the host passed in: `host:<id>`. */
export const HOST_URI_PREFIX = 'host:';

/**
 * A video handed to the editor: the file, its display name for a bare
 * Blob, and a stable id (the same video next time gets the same uri, so
 * its cached analysis is found again).
 */
export type PickedFile = { file: MediaBlob; name?: string; id?: string };

/**
 * The videos the host passed in, by uri. Kept in memory for this editor
 * only: nothing is copied, uploaded or stored.
 */
export interface MediaLibrary {
  /** Remembers a video; returns its `host:` uri. The same file again keeps its uri. */
  add(picked: PickedFile): Promise<string>;
  /** The file behind a uri (for the media engine). Rejects with E_URI_ACCESS. */
  resolve(uri: string): Promise<File | RemoteMedia>;
  /** The video's name, or null for an unknown uri. */
  nameOf(uri: string): Promise<string | null>;
  /** The uris that can be read now (all known ones: the host's files stay in memory). */
  requestAccess(uris: readonly string[]): Promise<string[]>;
  /**
   * The finished download of a video that was read while it came in: the
   * same uri now reads [file] (readers already open keep working).
   */
  replace(uri: string, file: Blob): void;
  /** Forgets one video (it can't be used, e.g. it's too long). */
  remove(uri: string): void;
  /** Forgets every video (the editor is closing). */
  clear(): void;
}

export function createHostMediaLibrary(
  options: { newId?: () => string } = {},
): MediaLibrary {
  const newId = options.newId ?? (() => crypto.randomUUID());
  const files = new Map<string, File | RemoteMedia>();
  const idOf = new Map<MediaBlob, string>();

  const asFile = (
    picked: PickedFile,
    fallbackName: string,
  ): File | RemoteMedia => {
    const given = picked.file;
    // A remote video is read where it is; it already has its name.
    if (isRemote(given)) return given;
    if (given instanceof File && picked.name === undefined) return given;
    const name =
      picked.name ?? (given instanceof File ? given.name : fallbackName);
    // A bare Blob has no date. A fixed 0, not the time now: the analysis
    // cache key holds the date, so "now" made every open analyse again.
    const lastModified = given instanceof File ? given.lastModified : 0;
    // Wrapping a Blob in a File references its bytes; nothing is copied.
    return new File([given], name, { type: given.type, lastModified });
  };

  const fileOf = (uri: string): File | RemoteMedia | undefined =>
    uri.startsWith(HOST_URI_PREFIX)
      ? files.get(uri.slice(HOST_URI_PREFIX.length))
      : undefined;

  return {
    async add(picked) {
      const known = idOf.get(picked.file);
      if (known) return HOST_URI_PREFIX + known;
      const id =
        picked.id !== undefined ? encodeURIComponent(picked.id) : newId();
      if (files.has(id)) return HOST_URI_PREFIX + id;
      files.set(id, asFile(picked, `Video ${files.size + 1}`));
      idOf.set(picked.file, id);
      return HOST_URI_PREFIX + id;
    },

    async resolve(uri) {
      const file = fileOf(uri);
      if (!file) throw new MediaError('E_URI_ACCESS', 'Unknown video.');
      return file;
    },

    async nameOf(uri) {
      return fileOf(uri)?.name ?? null;
    },

    async requestAccess(uris) {
      return uris.filter(uri => fileOf(uri) !== undefined);
    },

    replace(uri, file) {
      const id = uri.slice(HOST_URI_PREFIX.length);
      const now = fileOf(uri);
      if (!now) return;
      // The name and date stay: the analysis cache key holds them.
      files.set(
        id,
        new File([file], now.name, {
          type: file.type,
          lastModified: now.lastModified,
        }),
      );
    },

    remove(uri) {
      const file = fileOf(uri);
      if (!file) return;
      files.delete(uri.slice(HOST_URI_PREFIX.length));
      for (const [blob, id] of idOf) {
        if (HOST_URI_PREFIX + id === uri) idOf.delete(blob);
      }
      if (isRemote(file)) file.reader.close?.();
    },

    clear() {
      for (const file of files.values()) {
        if (isRemote(file)) file.reader.close?.();
      }
      files.clear();
      idOf.clear();
    },
  };
}
