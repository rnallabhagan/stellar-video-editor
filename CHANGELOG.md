# Changelog

All notable changes to this package are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Public input contract types: `VideoInput` (`File`, `Blob`, `FileInput`, `UrlInput`, `LoaderInput`), `InputLimits`, `EditorErrorCode`.
- `EditorError` and `isEditorError`.
- `createStellarEditor(element, { files, assetsUrl, onClose })`: mounts the editor and starts making a video from `File` / `Blob` / `FileInput` inputs. Returns `{ destroy() }`. `url` and `loader` inputs are rejected with `E_INVALID_INPUT` for now.
- `@codestellar/stellar-video-editor/style.css`: the editor's styles.
