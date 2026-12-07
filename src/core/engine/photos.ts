/**
 * Photos in edits (Phase 13). A picked photo is turned into a still video
 * once (native `photoToVideo`), stored as `…/photos/photo-<hash>.mp4`
 * (Android) or `…/Picked/photo-<hash>/photo.mp4` (iOS). The file name is
 * how the engine knows a source is a photo, so saved edits need no extra
 * field.
 */
const PHOTO_FILE = /\/photo-[0-9a-f]+(\.mp4|\/photo\.mp4)$/;

export function isPhotoUri(uri: string): boolean {
  return PHOTO_FILE.test(uri);
}

/** A photo's score in the auto edit: the user picked it, so it always goes in. */
export const PHOTO_SCORE = 0.5;
