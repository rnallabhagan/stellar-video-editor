import { MediaError } from 'stellar-media-web';

/** Prefix of the uris of videos the host passed in: `host:<id>`. */
export const HOST_URI_PREFIX = 'host:';

/** A video handed to the editor: the file, and its display name for a bare Blob. */
export type PickedFile = { file: Blob; name?: string };

/**
 * The videos the host passed in, by uri. Kept in memory for this editor
 * only: nothing is copied, uploaded or stored.
 */
export interface MediaLibrary {
  /** Remembers a video; returns its `host:` uri. The same file again keeps its uri. */
  add(picked: PickedFile): Promise<string>;
  /** The file behind a uri (for the media engine). Rejects with E_URI_ACCESS. */
  resolve(uri: string): Promise<File>;
  /** The video's name, or null for an unknown uri. */
  nameOf(uri: string): Promise<string | null>;
  /** The uris that can be read now (all known ones: the host's files stay in memory). */
  requestAccess(uris: readonly string[]): Promise<string[]>;
  /** Forgets every video (the editor is closing). */
  clear(): void;
}

export function createHostMediaLibrary(
  options: { newId?: () => string } = {},
): MediaLibrary {
  const newId = options.newId ?? (() => crypto.randomUUID());
  const files = new Map<string, File>();
  const idOf = new Map<Blob, string>();

  const asFile = (picked: PickedFile, fallbackName: string): File => {
    if (picked.file instanceof File && picked.name === undefined) {
      return picked.file;
    }
    const name =
      picked.name ??
      (picked.file instanceof File ? picked.file.name : fallbackName);
    const lastModified =
      picked.file instanceof File ? picked.file.lastModified : Date.now();
    // Wrapping a Blob in a File references its bytes; nothing is copied.
    return new File([picked.file], name, {
      type: picked.file.type,
      lastModified,
    });
  };

  const fileOf = (uri: string): File | undefined =>
    uri.startsWith(HOST_URI_PREFIX)
      ? files.get(uri.slice(HOST_URI_PREFIX.length))
      : undefined;

  return {
    async add(picked) {
      const known = idOf.get(picked.file);
      if (known) return HOST_URI_PREFIX + known;
      const id = newId();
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

    clear() {
      files.clear();
      idOf.clear();
    },
  };
}
