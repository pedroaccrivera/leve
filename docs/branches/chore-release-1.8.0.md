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

- **Tag:** `v1.8.0`
- **Release:** <https://github.com/pedroaccrivera/leve/releases/tag/v1.8.0>
- **CI run:** pending (recorded after the tag push)
- **Assets (expected):**

| Asset | Origin |
| :-- | :-- |
| `leve-1.8.0-mac-arm64.dmg` | CI |
| `leve-1.8.0-mac-arm64.zip` | CI |
| `leve-1.8.0-win-x64.exe` | CI |
| `leve-1.8.0-win-x64-portable.exe` | CI |
