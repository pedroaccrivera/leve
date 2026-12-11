# `chore/release-1.8.1` — Release 1.8.1 (poster frame sempre JPEG)

## Goal and scope

Cut the `1.8.1` patch release from `main` @ `7b7d753` with a single change:

- **Poster frame sempre JPEG** (`feat/poster-jpeg-only`, merged in `9b65782`): the video poster
  is always written as `{name}-thumb.jpg`, instead of the smallest of WebP/AVIF/JPEG. CMS uploads
  routinely reject WebP/AVIF, so the smallest-file choice could produce an unusable asset. Legacy
  `-thumb.{webp,avif,jpeg,png}` files are still removed on the next run.

GitHub Releases only — no cask bump (the Homebrew tap is archived).

## Files created / modified

| File | Change |
| :-- | :-- |
| `package.json` / `package-lock.json` | Version bump `1.8.0 → 1.8.1` |
| `docs/branches/chore-release-1.8.1.md` | This file |
| `PROJECT_STATUS.md` | Branch table row |

## Tests performed

On `main` @ `7b7d753` before the bump:

- `npx tsc --noEmit` — clean.
- `ELECTRON_RUN_AS_NODE= npx vite build` — green (`dist/assets/index-D5l-pSr7.js` 248.24 kB).
- `node test/testVideoProcessor.js` — 11/11 (JPEG-only poster, SOI marker, stale WebP removal,
  vertical, 4K).
- `node test/testProcessor.js` — 13/13; `node test/testIcoProcessor.js` — pass.
- DOM harness (`LEVE_TAB=videos`, `LEVE_MEASURE=1`, 1280×860): `videos-poster` and
  `videos-poster-report` report zero overflow in both columns; the report shows
  `Poster: video-01-thumb.jpg · 86 KB`.

## Decisions

- **Patch bump (1.8.1)**: it corrects the output format of an existing feature; no new UI or
  capability, so patch semver.
- **No cask bump**: tap archived after `1.6.7`; GitHub Releases is the only distribution channel.

## Commit history

| Commit | Message |
| :-- | :-- |
| `7b7d753` | `docs: mark feat/poster-jpeg-only as merged` (`main`) |
| _(bump commit)_ | `chore(release): bump version to 1.8.1` |
| _(docs commit)_ | `docs: record the release-1.8.1 branch` |
| _(merge commit)_ | `chore: merge chore/release-1.8.1 into main` |

## Release record

- **Tag:** `v1.8.1`
- **Release:** pending
- **CI run:** pending
- **Assets (expected):** `leve-1.8.1-mac-arm64.dmg`, `leve-1.8.1-mac-arm64.zip`,
  `leve-1.8.1-win-x64.exe`, `leve-1.8.1-win-x64-portable.exe`.
