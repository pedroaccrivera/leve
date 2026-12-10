# `chore/release-1.8.0` — Release 1.8.0 (Convert mode, AVIF output, taller window)

## Goal and scope

Cut the `1.8.0` minor release from `main` @ `d2f7de9`, carrying the two features shipped after
`1.7.2`:

- **Convert-only mode** (`feat/image-conversion-only`, merged in `4ac75db`): an `Optimize | Convert`
  selector in the Images recipe. Convert changes only the container, keeps the source dimensions
  and detail, skips the oversized-output guard (files may grow) and reports a signed size change;
  JPG flattens transparency onto white.
- **AVIF output** (same branch): `avif` joined `OutputFormat` and the encoder in both modes, with
  preset-driven quality in Optimize (including lossless) and fixed high fidelity in Convert.
- **Taller window** (`feat/taller-window`, merged in `60832c2`): the app opens at
  `min(1280 × 860, work area)` instead of 800 px, so the image and video recipes fit without a
  sidebar scrollbar.

GitHub Releases only — no cask bump (the Homebrew tap is archived).

## Files created / modified

| File | Change |
| :-- | :-- |
| `package.json` / `package-lock.json` | Version bump `1.7.2 → 1.8.0` |
| `docs/branches/chore-release-1.8.0.md` | This file |
| `PROJECT_STATUS.md` | Branch table row |

## Tests performed

On `main` @ `d2f7de9` before the bump:

- `npx tsc --noEmit` — clean.
- `npx tsc && npx vite build` — green (`dist/assets/index-CY01FGkB.js` 248.33 kB,
  `dist-electron/main.js` 29.53 kB).
- `node test/testProcessor.js` — 13/13 (conversion growth 178.3 KB → 587.0 KB without skip, alpha
  flatten/preserve, AVIF output, `original` error, metadata, `-converted` naming, destinations).
- `node test/testIcoProcessor.js`, `node test/testVideoProcessor.js` — pass.
- DOM harness (`LEVE_MEASURE=1`, default height 860): `images-ready`, `images-convert`,
  `videos-ready`, `videos-poster` and the favicon inspector report zero overflow. The favicon
  editor workspace keeps its pre-existing scroll (~1030 px viewport needed).

## Decisions

- **Minor bump (1.8.0)**: the release adds user-facing capability (a new processing mode and a new
  output format), so semver minor; the taller window rides along.
- **Single release for both branches**: both were merged before the cut and are independent; one
  tag publishes everything.
- **No cask bump**: tap archived after `1.6.7`; GitHub Releases is the only distribution channel.

## Commit history

| Commit | Message |
| :-- | :-- |
| `d2f7de9` | `docs: mark feat/taller-window as merged` (`main`) |
| `6adf758` | `chore: merge chore/release-1.8.0 into main` |
| _(bump commit)_ | `chore(release): bump version to 1.8.0` |
| _(docs commit)_ | `docs: record the release-1.8.0 branch` |

## Release record

- **Tag:** `v1.8.0` @ `5f4c00f` · `main` @ `5f4c00f`
- **Release:** <https://github.com/pedroaccrivera/leve/releases/tag/v1.8.0> (public, 4 assets)
- **CI run** [`48599891364`](https://github.com/pedroaccrivera/leve/actions/runs/48599891364): **partial** —
  `leve-win-x64` succeeded in 2m5s and published the two Windows assets; `leve-mac-arm64` packaged
  the app but failed in **Upload to GitHub Release** with a transient API error
  (`⚠️ Unexpected error fetching GitHub release for tag refs/tags/v1.8.0: HttpError`), the known race
  of both matrix jobs creating/fetching the same release concurrently. The run cannot be retried
  because GitHub left the mac job stuck in `in_progress`.
- **Recovery:** the mac assets were built locally from the same tag commit (`5f4c00f`) in a clean
  APFS directory (`/tmp/leve-build`, outside the Google Drive folder — Drive xattrs make
  `codesign --verify` fail with "resource fork, Finder information, or similar detritus not
  allowed"), ad-hoc signed by the normal `afterPack` hook, verified with
  `codesign --verify --deep --strict` (OK), and uploaded to the same release with
  `gh release upload`.

| Asset | Size | Origin |
| :-- | --: | :-- |
| `leve-1.8.0-mac-arm64.dmg` | 152,325,991 B | local build of `5f4c00f` · sha256 `c74d8a27…a6b562` |
| `leve-1.8.0-mac-arm64.zip` | 147,152,742 B | local build of `5f4c00f` · sha256 `228e2f20…651d2` |
| `leve-1.8.0-win-x64.exe` | 127,636,486 B | CI |
| `leve-1.8.0-win-x64-portable.exe` | 127,486,700 B | CI |

- **Follow-up candidate:** harden the release workflow against the concurrent upload race (create the
  release in a separate job before the matrix, or retry the upload), so a transient `HttpError` never
  leaves a release with a missing platform.
- **No cask bump**: the Homebrew tap is archived (read-only) after `1.6.7`; GitHub Releases is the
  only distribution channel.
