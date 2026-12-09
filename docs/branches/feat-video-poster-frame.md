# `feat/video-poster-frame` — Primeiro frame do vídeo como thumbnail (opt-in)

- **Type:** Feature — conversor de vídeos
- **Status:** In Progress — implementado e verificado, aguardando merge
- **Base:** `main` @ `8e9a723` (o commit do plano)
- **Plano:** [docs/plans/video-poster-frame.md](../plans/video-poster-frame.md)

## 1. Pedido

> "extração do primeiro frame dos vídeos como opt-in. marcando esta opção, cada arquivo de vídeo
> terá uma imagem já otimizada através dos próprios processos do app criada com nome
> `{filename}-thumb.{format}` (não optativo) como irmã do arquivo de vídeo. ou seja, quando o
> arquivo `hero-video-final_1080p.mp4` for gerado, a imagem
> `hero-video-final_1080p-thumb.webp` vai ser gerada (caso webp seja a melhor opção — o app deve
> medir isso)."

Ajuste pedido na revisão do plano: **sem teto fixo de tamanho**. O poster acompanha a largura final
do vídeo gerado, sem resize adicional no Sharp.

## 2. Escopo

- Opt-in único na receita de vídeo: `savePosterFrame` (default `false`). Marcado, **todo** vídeo
  salvo ganha o poster (não existe uma segunda opção para "só alguns arquivos").
- Poster irmão do vídeo gerado, com o nome derivado do output:
  `hero-video-final_1080p.mp4` → `hero-video-final_1080p-thumb.webp`.
- Formato **medido**: WebP (`q82`, effort 4), AVIF (`q50`, effort 4) e JPEG (`q82`, mozjpeg,
  progressive) são codificados do mesmo frame; vence o menor byte count. Empate → WebP > AVIF > JPEG.
- Frame extraído do **vídeo gerado** (não do source), garantindo que o poster corresponde ao arquivo
  publicado.
- Sem poster quando o vídeo é descartado (`skipped`) ou falha; falha do poster não derruba o vídeo.
- Poster fora da conta de "space saved".
- Fora do escopo: escolher o instante do frame, múltiplos posters, controle de tamanho/qualidade do
  poster na UI, mudanças em imagens/favicon.

## 3. Implementação

| # | Onde | O que |
| :-- | :-- | :-- |
| M1 | `src/types/index.ts` | `VideoConfig.savePosterFrame?`; `VideoProcessResult`/`VideoItem` ganham `thumbnailPath`, `thumbnailFormat`, `thumbnailBytes`, `thumbnailError` |
| M2 | `electron/services/videoProcessor.ts` | `extractFirstFramePng()` — ffmpeg `-frames:v 1 -f image2pipe -c:v png -`, frame literal (sem `-ss`), autorotate do ffmpeg |
| M3 | `electron/services/videoProcessor.ts` | `writePosterFrame()` — três encodes em paralelo com `sharp(...).clone()`, menor vence, limpeza de `{base}-thumb.{webp,avif,jpg,jpeg,png}` antigos, escrita do vencedor |
| M4 | `electron/services/videoProcessor.ts` | `processSingleVideo` chama o poster **depois** do guarda de tamanho; erro vai para `thumbnailError` e o vídeo continua `success` |
| M5 | `src/components/VideoInspector.tsx` | Seção **04 · Poster frame** com checkbox + nota do padrão de nome; destino passa a **05** |
| M6 | `src/components/VideoInspector.tsx` | Receita travada mostra `Poster frame: Off` ou `First frame · smallest of WebP / AVIF / JPEG` |
| M7 | `src/App.tsx` | Default `false`; loop propaga os campos do poster; relatório ganha a linha `Poster: …-thumb.webp · 84 KB` (ou `Poster frame failed · video saved.`); nota "Poster frames are not counted in the compression savings."; recipe used e OutputBlock refletem o opt-in |
| M8 | `src/utils/devFixtures.ts` | Fixtures `videos-poster` (receita pronta) e `videos-poster-report` (sucesso + falha isolada) para o harness de screenshot |
| M9 | `test/testVideoProcessor.js` | Espelho do extrator/medidor + 7 casos novos (Test 5–11) |

### Fluxo

```ts
// ffmpeg decodifica 1 frame → PNG buffer → Sharp mede 3 formatos → menor vence
// só depois do guarda de "output >= original" e do vídeo já validado em disco
if (config.savePosterFrame) {
  try {
    const poster = await writePosterFrame(outputPath);
    result.thumbnailPath = poster.path;
    result.thumbnailFormat = poster.format;
    result.thumbnailBytes = poster.bytes;
  } catch (err) {
    result.thumbnailError = err?.message ?? 'Poster frame failed';
  }
}
```

## 4. Verificação

- `npx tsc --noEmit` → limpo.
- `npx tsc && npx vite build` → verde (`dist/assets/index-*.js` 245.74 kB, `dist-electron/main.js`
  28.35 kB).
- `node test/testVideoProcessor.js` → 11/11:
  - Test 1–4 (regressão): MP4 1280×720→640×360 com áudio e progresso; WebM VP9 mudo 1280 px;
    thumbnail de preview 6.1 KB; guarda de output maior descarta e marca `skipped`.
  - Test 5 (opt-in): `source_sample-poster-thumb.avif` — **AVIF venceu a medição** contra
    WebP/JPEG (2.9 KB), irmão do vídeo, 640×360 idêntico ao output, bytes batem com o `stat` e a
    re-codificação no teste confirma o mesmo vencedor.
  - Test 6 (opt-out): nenhum `*-thumb.*` escrito.
  - Test 7 (skipped): vídeo descartado não deixa poster.
  - Test 8 (vertical 360×640, subpasta): poster 360×640 dentro de `posters/`, sem rotação errada.
  - Test 9 (limpeza): `.png`/`.jpeg` obsoletos removidos; sobra exatamente um `-thumb.*`.
  - Test 10 (falha isolada): helper rejeita fonte inválida (na integração vira `thumbnailError`).
  - Test 11 (4K): poster 3840×2160 em **737 ms** (limite de aceitação: 3 s; sem necessidade de
    baixar o effort do AVIF).
- `node test/testProcessor.js` e `node test/testIcoProcessor.js` → verdes (sem regressão).
- Harness visual (Vite dev + `scripts/screenshot.cjs`, `LEVE_TAB=videos`):
  - `videos-poster`: seção **04 / POSTER FRAME** com o checkbox marcado, receita com as seções
    01–05, resumo `+ poster frame` e nota do destino.
  - `videos-poster-report`: linha `Poster: video-01-thumb.webp · 86 KB`, linha de falha isolada no
    segundo vídeo e `POSTER FRAME` no "Recipe used".
  - Capturas: `/tmp/leve-shots/poster-ready.png`, `/tmp/leve-shots/poster-report-tall.png`.

## 5. Decisões e riscos

- Poster do **vídeo gerado**: o arquivo publicado e a imagem batem pixel a pixel; o guarda garante
  que o vídeo existe antes da extração.
- Sem resize: o encode já aplica `scale=min(iw,MAX):-2` (≤ `maxWidth`, dimensões pares), então o
  poster herda as dimensões finais. Em 4K isso custa ~0,7 s por vídeo (medido), aceitável no batch
  sequencial.
- AVIF venceu em conteúdo sintético do teste; em footage real o WebP pode vencer — a medição decide
  por arquivo, e a extensão acompanha o vencedor.
- **Empate:** a ordem `WebP > AVIF > JPEG` é o desempate (suporte de navegador).
- Limpeza de variantes antigas evita dois posters para o mesmo vídeo quando o vencedor muda entre
  runs; só arquivos `{base}-thumb.*` são tocados.
- Frame inicial preto/fade-in continua possível (o pedido é o primeiro frame literal). Evolução
  futura: offset configurável ou escolha manual do instante.
- `ffmpeg-static` inclui o encoder PNG; se faltar em alguma plataforma, o vídeo continua salvo e o
  relatório mostra a falha do poster.

## 6. Commits

1. `docs: plan the video poster-frame opt-in` (`8e9a723`, em `main`)
2. `feat(video): extract and measure the first-frame poster`
3. `feat(ui): add the poster-frame opt-in to the video recipe`
4. `feat(ui): surface poster frames in the report and recipe`
5. `test(video): cover poster extraction, format choice and skip`
6. `docs: record feat/video-poster-frame`
