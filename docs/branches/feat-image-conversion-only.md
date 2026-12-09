# `feat/image-conversion-only` — Conversão pura de imagens (modo Convert)

- **Type:** Feature — conversor de imagens
- **Status:** In Progress — implementado e verificado, aguardando aprovação de merge
- **Base:** `main` @ `3e23668` (o commit da documentação do poster frame)
- **Plano:** [docs/plans/image-conversion-only.md](../plans/image-conversion-only.md)

## 1. Pedido

> "conversão pura de arquivos de imagens. por exemplo, converter de webp para jpg ou png mesmo que
> aumente de tamanho. proponha uma solução dentro da aba de imagens."

Regras derivadas do pedido:

- O usuário escolhe **só o formato de destino**; dimensões e detalhe são preservados.
- O arquivo convertido **é gravado mesmo que fique maior** que o original (hoje o motor descarta e
  marca `skipped`).
- Nada de resize nem de seletor de compressão: é troca de container.
- Tudo dentro da aba **Images**, sem quarta aba.

Plano aprovado "como está" (as seis decisões de UX/design).

## 2. Escopo

- Seletor de **modo** no topo da receita: `Optimize | Convert` (default `optimize`, sem
  persistência — a config de imagens já não persiste).
- **Optimize** mantém o comportamento existente: largura, compressão, formato (agora com AVIF),
  metadata e destino.
- **Convert** mostra só `01 Convert to` (JPG · PNG · WebP · AVIF), o checkbox de metadata e
  `02 Save new files to`. Largura, "Never enlarge" e compressão somem.
- Convert **não redimensiona** (`targetWidth` é ignorado) e **ignora o guarda** "output ≥ original".
- Fidelidade fixa e alta (sem seletor): JPG `q95` + mozjpeg + progressive + `4:4:4`; PNG
  `compressionLevel 9` sem palette; WebP `q95` effort 6 + `smartSubsample`; AVIF `q80` effort 4 +
  `4:4:4`.
- Alpha preservado em PNG/WebP/AVIF; em JPG é achatado sobre **branco** (nunca preto acidental).
- **AVIF passa a existir como saída** (antes só entrava como fonte); aparece também no Optimize.
- Default de destino ao entrar em Convert: **Suffix `-converted`** na mesma pasta
  (`photo-converted.jpg`), semeado só se o default de Optimize (`subfolder`/`resized`) ainda estiver
  intocado; ao voltar para Optimize, o default é restaurado.
- `outputFormat: 'original'` não existe em Convert: a UI esconde a opção e o motor devolve
  `Choose a target format to convert this image.`
- Relatório de conversão: `Files converted`, **`Size change` assinado** (`+1.2 MB`, `−320 KB`,
  `0 B`) e `Elapsed time`; cada linha mostra `origem → destino · delta (percentual)`.
- Fora do escopo: escolher qualidade/bitrate, escolher a cor de fundo do JPG, animação, fluxo de
  vídeos/favicon, corrigir a colisão de nomes dos modos existentes.

## 3. Implementação

| # | Onde | O que |
| :-- | :-- | :-- |
| M1 | `src/types/index.ts` | `OutputFormat` ganha `'avif'`; `ResizeConfig.mode?: 'optimize' \| 'convert'`; `BatchSummary.conversionMode?` e `sizeDeltaBytes?` |
| M2 | `electron/services/imageProcessor.ts` | `determineOutputPath` mapeia `avif` → `.avif`; `processSingleImage` ramifica por `mode`; sem resize e sem guarda em Convert; `flatten({ background: '#FFFFFF' })` quando o alvo é JPEG e a fonte tem alpha |
| M3 | `electron/services/imageProcessor.ts` | Encoder AVIF (`sharp.avif({ quality, lossless, effort: 4 })`) nos dois modos e valores de alta fidelidade do Convert |
| M4 | `src/components/ImageInspector.tsx` | Seletor `Optimize \| Convert`; seções condicionais (`01 Convert to`, `02 Save new files to`); `AVIF` na lista; `Original` escondido em Convert; nota "Files can get larger." |
| M5 | `src/App.tsx` | `patchConfig` semeia/restaura o destino ao trocar de modo e troca `original` por JPG; estágio "Converting…"; intro/título/subtítulo por modo; botão "Convert N images" |
| M6 | `src/App.tsx` | Relatório: `conversionMode`, `sizeDeltaBytes`, receipt "Size change", linhas com delta assinado, nota própria, `Converted` nas linhas e no preview da fila |
| M7 | `src/App.tsx` | `imageRecipeRows()` (receita travada e pós-batch) com `Mode`, `Convert to`, `Size`, `Transparency`, `Metadata`, `Destination`; `imageFormatLabel()` normaliza `jpeg` → `JPG` |
| M8 | `src/utils/formatters.ts` | `formatSignedBytes()` (`+1.2 MB`, `−320 KB`, `0 B`) |
| M9 | `src/utils/devFixtures.ts` | Fixtures `images-convert` (receita) e `images-convert-report` (cresceu, diminuiu, transparente achatado) |
| M10 | `test/testProcessor.js` | Espelho do motor atualizado + casos 5–13 (ver §4) |

### Fluxo

```ts
const convert = config.mode === 'convert';
if (!convert && config.targetWidth > 0) pipeline = pipeline.resize(...);

if (convert) {
  if (format === 'jpeg' && hasAlpha) pipeline = pipeline.flatten({ background: '#FFFFFF' });
  pipeline = highFidelityEncode(pipeline, format); // q95/4:4:4, PNG 9, WebP q95, AVIF q80
} else {
  pipeline = presetEncode(pipeline, format, config.compressionLevel); // comportamento atual
}

await pipeline.toFile(outputPath);
if (!convert && item.size > 0 && newStats.size >= item.size) {
  await fs.unlink(outputPath);
  return { skipped: true }; // Optimize preservado
}
```

## 4. Verificação

- `npx tsc --noEmit` → limpo.
- `npx tsc && npx vite build` → verde (`dist/assets/index-CY01FGkB.js` 248.33 kB, `dist-electron/main.js`
  29.53 kB).
- `node test/testProcessor.js` → 13/13:
  - Test 1–4 (regressão): 3000×2000→1200×800 WebP; 800×533 JPG; PNG já otimizado `skipped` com o
    output descartado; largura Original mantendo 3000×2000.
  - Test 5 (crescimento): WebP 800×600 `q20` (178.3 KB) → JPG **587.0 KB**, `success: true`, sem
    `skipped`, dimensões intactas apesar de `targetWidth: 640` e `compressionLevel: 'aggressive'`.
  - Test 6 (alpha → JPG): canto transparente vira `rgb(255, 255, 255)`, 3 canais.
  - Test 7 (alpha preservado): WebP e AVIF com `hasAlpha` e alpha `0` no pixel transparente.
  - Test 8 (JPG → PNG): container PNG 1200×800, sem resize mesmo com `targetWidth: 100`.
  - Test 9 (AVIF): `.avif` decodificável pelo Sharp (930.6 KB), 1200×800.
  - Test 10 (`original`): falha clara e acionável em Convert.
  - Test 11 (metadata): EXIF mantido com o checkbox desmarcado e removido quando marcado.
  - Test 12 (nome): `photo-grown.webp` → `photo-grown-converted.jpg` na mesma pasta.
  - Test 13 (destino): subpasta `converted/` e pasta custom recebem a cópia.
- `node test/testIcoProcessor.js` e `node test/testVideoProcessor.js` → verdes (sem regressão).
- Harness visual (Vite dev + `scripts/screenshot.cjs`, `LEVE_TAB=images`):
  - `images-convert`: modo Convert com `01 / CONVERT TO` (JPG selecionado, AVIF disponível),
    `02 / SAVE NEW FILES TO` em Suffix `-converted`, fila prevendo `photo-01-converted.jpg` e botão
    "Convert 3 images".
  - `images-convert-report`: `IMAGES / CONVERSION REPORT`, receipt com `Size change −3.2 MB`,
    linhas com delta assinado (`1.2 MB → 1.4 MB · +204.8 KB (+17%)`) e receita com
    `Transparency: Flattened onto white`.
  - Capturas: `/tmp/leve-shots/images-convert-final.png` e
    `/tmp/leve-shots/images-convert-report-final.png`.

## 5. Decisões e riscos

- **Um modo, dois fluxos**: mesma fila, preview, destino e relatório; só a receita muda. Evita
  duplicar a tela numa quarta aba.
- **Crescimento é o comportamento pedido**: o relatório mostra o delta assinado em vez de escondê-lo
  em "Space saved" (que continua valendo só para Optimize).
- **JPG e transparência**: `flatten` explícito em branco — o libvips cairia para preto. O relatório
  e a receita travada dizem `Flattened onto white`.
- **AVIF como saída** era uma promessa do `PROJECT_STATUS.md` sem encoder; agora existe nos dois
  modos (no Optimize com qualidade por preset, incluindo lossless).
- **Conversão para o mesmo formato** (JPG→JPG) é permitida como re-encode de alta fidelidade; a UI
  não bloqueia.
- **Colisão de nomes**: o default `-converted` escreve um arquivo novo ao lado do original, então
  nunca toca no source. Rodar duas vezes sobrescreve o `-converted`, igual ao comportamento atual
  dos outros modos (a colisão não é tratada nesta iteração, por escopo).
- **Custo**: PNG lossless e AVIF são os encodes mais caros; o lote já é sequencial e os testes
  mediram o custo (AVIF 1200×800 em ~1 s no ambiente de teste).
- Sem release nesta iteração: o workflow `.github/workflows/release.yml` só roda em push de tag.

## 6. Commits

1. `docs: plan the image conversion-only mode` (`fc489fa`, em `main`)
2. `feat(images): add convert mode to the processing engine`
3. `feat(images): add AVIF output support`
4. `feat(ui): add the convert mode to the image recipe`
5. `feat(ui): report size changes for converted batches`
6. `test(images): cover pure conversion, alpha and AVIF`
7. `docs: record feat/image-conversion-only`
