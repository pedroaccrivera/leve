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
| `62d186b` | `chore: merge chore/release-1.8.1 into main` |

## Release record

- **Tag:** `v1.8.1` @ `e38ade3` · `main` @ `e38ade3`
- **Release:** <https://github.com/pedroaccrivera/leve/releases/tag/v1.8.1> (public, 4 assets)
- **CI run** [`48804839177`](https://github.com/pedroaccrivera/leve/actions/runs/48804839177): **all green** —
  `leve-win-x64` in 1m50s, `leve-mac-arm64` in 1m55s, both uploading to the same release without the
  `HttpError` race that hit `v1.8.0`. Only annotation: the Node.js 20 deprecation warning on
  `actions/checkout@v4` / `actions/setup-node@v4` / `softprops/action-gh-release@v2`.
- **Post-release checks** on the CI artifacts: DMG `hdiutil verify` VALID; ZIP `unzip -t` clean;
  `codesign --verify --deep --strict` OK on the app extracted from the ZIP; `CFBundleShortVersionString`
  reads `1.8.1`.

| Asset | Size | sha256 (mac) |
| :-- | --: | :-- |
| `leve-1.8.1-mac-arm64.dmg` | 152,416,885 B | `d3a32e4e…31f29a2c` |
| `leve-1.8.1-mac-arm64.zip` | 147,265,241 B | `3ad238ac…80e98de` |
| `leve-1.8.1-win-x64.exe` | 127,636,305 B | — |
| `leve-1.8.1-win-x64-portable.exe` | 127,486,540 B | — |

- **No cask bump**: the Homebrew tap is archived (read-only) after `1.6.7`; GitHub Releases is the
  only distribution channel.
