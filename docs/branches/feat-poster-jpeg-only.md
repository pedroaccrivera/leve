# `feat/poster-jpeg-only` — Poster frame sempre em JPEG

## Goal and scope

O poster (primeiro frame do vídeo) era gravado no **menor arquivo medido entre WebP, AVIF e
JPEG** (`pickSmallest` em `writePosterFrame`). Na prática quase sempre saía WebP/AVIF — e vários
CMS recusam esses formatos no upload, o que tornava o arquivo inútil para o fluxo do cliente.

Agora o poster é **sempre JPEG**, sem seletor e sem WebP/AVIF:

- `writePosterFrame` encoda um único JPEG (`quality 82`, mozjpeg, progressive) e grava
  `{generated-name}-thumb.jpg`.
- A limpeza de variantes antigas continua: `-thumb.{webp,avif,jpg,jpeg,png}` são removidas antes
  da escrita, então um re-run substitui posters legados de builds anteriores.
- Tipos ficam honestos: `PosterFormat = 'jpg'`, `thumbnailFormat?: 'jpg'` (resultado do item e
  `VideoProcessResult`).
- UI/copy atualizados (`VideoInspector`, `RecipeUsed`, `OutputBlock`, fixtures de dev) para
  "First frame · JPEG".

Fora de escopo: escolha de qualidade/offset do frame, PNG opcional, posters para imagens.

## Files created / modified

| File | Change |
| :-- | :-- |
| `electron/services/videoProcessor.ts` | `writePosterFrame` grava só JPEG; `PosterFormat` = `'jpg'`; limpeza de variantes mantida |
| `src/types/index.ts` | `thumbnailFormat` e comentários restritos a `'jpg'` |
| `src/components/VideoInspector.tsx` | Nota e linha do inspector: `name-thumb.jpg` / `First frame · JPEG` |
| `src/App.tsx` | `RecipeUsed` (2 telas) e nota do `OutputBlock` mencionam poster JPEG |
| `src/utils/devFixtures.ts` | Fixture `videos-poster-report` com `-thumb.jpg` / `thumbnailFormat: 'jpg'` |
| `test/testVideoProcessor.js` | Espelho do encoder só-JPEG; Test 5 valida extensão, SOI JPEG e remoção de WebP legado |
| `docs/plans/video-poster-frame.md` | Nota de atualização apontando para esta branch |
| `PROJECT_STATUS.md` | Linha da branch |

## Tests performed

- `npx tsc --noEmit` — clean.
- `ELECTRON_RUN_AS_NODE= npx vite build` — green (`dist/assets/index-D5l-pSr7.js` 248.24 kB).
- `node test/testVideoProcessor.js` — **11/11**. Destaques:
  - Test 5: `source_sample-poster-thumb.jpg` · **always JPEG** · 11,9 KB · 640×360; assinatura SOI
    (`FF D8 FF`) conferida; `source_sample-poster-thumb.webp` pré-existente removido.
  - Test 9: só uma `-thumb.*` permanece após re-run.
  - Test 11: 4K 3840×2160 → 86 KB em 473 ms.
- `node test/testProcessor.js` — 13/13. `node test/testIcoProcessor.js` — pass.
- Harness DOM (`LEVE_TAB=videos`, `LEVE_MEASURE=1`, 1280×860):
  - `videos-poster`: workspace overflow 0, inspector overflow 0.
  - `videos-poster-report`: workspace overflow 0, inspector overflow 0; relatório mostra
    `Poster: video-01-thumb.jpg · 86 KB` e `POSTER FRAME · First frame · JPEG`.
  - Capturas: `/tmp/shot-videos-poster.png`, `/tmp/shot-videos-poster-report.png`.

## Decisions

- **Sempre JPEG, sem seletor**: o problema é compatibilidade de CMS, não peso; oferecer WebP/AVIF
  reintroduziria o erro. Se algum dia for preciso peso mínimo, isso volta como opção explícita.
- **Qualidade fixa 82 + mozjpeg/progressive**: mesma receita já usada no candidato JPEG anterior,
  sem novo knob na UI.
- **Limpeza mantém WebP/AVIF/PNG na lista**: garante que posters gerados por versões antigas sejam
  substituídos em vez de acumular.

## Commit history

| Commit | Message |
| :-- | :-- |
| `3ee97b1` | `feat(video): always write poster frames as JPEG` |
| `7e842eb` | `docs: record the poster-jpeg-only branch` |
| `9b65782` | `feat: merge feat/poster-jpeg-only into main` |
