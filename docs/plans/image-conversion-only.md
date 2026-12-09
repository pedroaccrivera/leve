# Plano — Conversão pura de imagens (modo Convert na aba Images)

> **Status:** aprovado ("como está") e implementado na branch
> `feat/image-conversion-only` — ver
> [docs/branches/feat-image-conversion-only.md](../branches/feat-image-conversion-only.md).

## 1. Pedido

> "conversão pura de arquivos de imagens. por exemplo, converter de webp para jpg ou png mesmo que
> aumente de tamanho. proponha uma solução dentro da aba de imagens."

Traduzindo para regras:

- O usuário escolhe **só o formato de destino**; dimensões e detalhe são preservados.
- O resultado **é gravado mesmo que fique maior** que o original (hoje o app descarta e marca
  `skipped`).
- Nada de resize, nada de "escolher compressão": é troca de container.
- Tudo dentro da aba **Images**, sem quarta aba.

## 2. Como funciona hoje

- `ResizeConfig` tem `targetWidth`, `compressionLevel` e `outputFormat`, sem noção de "modo".
  ([types/index.ts:39](../../src/types/index.ts#L39))
- `processSingleImage` sempre: aplica `resize()` quando `targetWidth > 0`
  ([imageProcessor.ts:82](../../electron/services/imageProcessor.ts#L82)), escolhe a qualidade pelo
  preset de compressão ([imageProcessor.ts:101](../../electron/services/imageProcessor.ts#L101)) e
  **descarta o output se ele for ≥ o original**
  ([imageProcessor.ts:154](../../electron/services/imageProcessor.ts#L154)).
- `OutputFormat = 'original' | 'jpeg' | 'png' | 'webp'`. **AVIF é aceito como entrada, mas não existe
  como saída** — o `PROJECT_STATUS.md` menciona conversão para AVIF, mas o encoder não tem branch
  `avif`.
- A receita ([ImageInspector.tsx](../../src/components/ImageInspector.tsx)) tem 4 seções + 2
  checkboxes: largura, compressão, formato, metadata, destino.
- O relatório calcula `totalSaved = Math.max(0, original - novo)`
  ([App.tsx:313](../../src/App.tsx#L313)), então **crescimento é invisível** hoje.
- O resumo promete "Space saved" e "Nothing overwritten"; a conversão precisa de rótulos próprios.

## 3. Proposta de UX (dentro da aba Images)

Um seletor de **modo** no topo da receita, acima da seção 01:

```
Image recipe
Shared settings · applies to every image

┌──────────────────┬──────────────────┐
│ Optimize         │ Convert          │   ← segmented choice
└──────────────────┴──────────────────┘
Compress and resize   Change the format only
```

**Modo Optimize** — exatamente o comportamento de hoje (nada muda):

`01 Output width` · `Never enlarge` · `02 Compression` · `03 Output format` · `Remove metadata` ·
`04 Save new files to`

**Modo Convert** — receita enxuta, só o que importa:

`01 Convert to` (JPG · PNG · WebP · AVIF) · `Remove metadata` · `02 Save new files to`

- Some largura, compressão e "Never enlarge" (não se aplicam).
- Nota fixa: "Keeps the original dimensions and detail. Files can get larger."
- Intro da área de trabalho muda para `IMAGES / CONVERT`, título "Same pixels.\nNew container." e
  subtítulo "Convert formats in batches. Originals stay in place."
- `ProcessingCard` usa o estágio "Converting…" em vez de "Resizing & compressing…".
- Relatório: "Files converted", "Size change" (com sinal, pode ser `+1.2 MB`) e "Elapsed time";
  título "Finished.\nFormats converted."; nota "Conversion keeps dimensions and detail. Sizes can
  grow."
- Cada linha do relatório ganha `1.2 MB → 1.4 MB · +18%` além do caminho salvo.

## 4. Decisões de design

| # | Decisão | Escolha proposta |
| :-- | :-- | :-- |
| D1 | Modelo | `ResizeConfig.mode?: 'optimize' \| 'convert'` (default `optimize`). Um objeto de config, dois fluxos no mesmo motor. Sem persistência (config de imagens já não persiste). |
| D2 | Resize | Em `convert`, o motor **ignora `targetWidth`** e não chama `resize()`; dimensões de saída = dimensões da fonte. |
| D3 | Guarda de tamanho | Em `convert`, o guarda "output ≥ original" é **ignorado**: grava mesmo maior. Em `optimize`, continua igual. |
| D4 | Fidelidade | Valores fixos de alta fidelidade: JPG `q95` + mozjpeg + `4:4:4`; PNG lossless `compressionLevel 9`; WebP `q95` effort 6 + `smartSubsample`; AVIF `q80` effort 4 + `4:4:4`. Sem seletor de qualidade na UI. |
| D5 | Transparência | Alpha é preservado em PNG/WebP/AVIF. Para **JPG**, achata sobre **branco** (explícito, nunca preto acidental do libvips) e o relatório mostra `Flattened onto white`. |
| D6 | AVIF como saída | **Adicionar** `avif` ao `OutputFormat` e ao encoder. É o único formato moderno que hoje só entra. Aparece também no modo Optimize. |
| D7 | Nome/destino | Reusa os três destinos. Ao entrar em Convert, o default vira **Suffix `-converted`** na mesma pasta (`photo-converted.jpg`), sem tocar no original. Subfolder mostra `converted/`; Custom continua livre. Evita colisão com o source e mantém "originals stay untouched". |
| D8 | Formato `original` | Não existe em Convert (não há o que converter). A UI esconde a opção; o motor devolve erro claro se receber `original` em convert. |
| D9 | Contabilidade | Em convert, o relatório mostra **"Size change" assinado** (`+1.2 MB`, `−320 KB`, `0 B`), nunca "Space saved". `BatchSummary` ganha `conversionMode?: boolean`; `totalSavedBytes` continua para o modo optimize. |
| D10 | Metadata | O checkbox existente vale nos dois modos; default continua "kept" (com EXIF/ICC via `withMetadata()`). |

## 5. Mudanças propostas

| # | Arquivo | O que |
| :-- | :-- | :-- |
| M1 | `src/types/index.ts` | `OutputFormat` ganha `'avif'`; `ResizeConfig.mode?: 'optimize' \| 'convert'`; `BatchSummary.conversionMode?: boolean` e `sizeDeltaBytes?: number`. |
| M2 | `electron/services/imageProcessor.ts` | `determineOutputPath` mapeia `avif` → `.avif`; `processSingleImage` ramifica por `mode`: sem resize, encoder de alta fidelidade, sem guarda. `flatten({ background: '#FFFFFF' })` quando o alvo é JPEG e a fonte tem alpha. |
| M3 | `electron/services/imageProcessor.ts` | Encoder AVIF (`sharp.avif({ quality: 80, effort: 4, chromaSubsampling: '4:4:4' })`) e ajustes de fidelidade JPG/PNG/WebP do D4. |
| M4 | `src/components/ImageInspector.tsx` | Seletor de modo no topo; seções condicionais (Convert: 01 formato, 02 destino); `AVIF` na lista de formatos; `Original` escondido em Convert. |
| M5 | `src/components/ImageInspector.tsx` | Em Convert, `onPatch` ao trocar de modo ajusta o destino para `suffix`/`-converted` **somente se** o destino atual ainda for o default de Optimize (`subfolder`/`resized`), para não sobrescrever uma escolha do usuário. |
| M6 | `src/App.tsx` | `DEFAULT_IMAGE_CONFIG.mode = 'optimize'`; ao alternar para Convert, semear o destino (D7); estágio do processamento e copy da intro/OutputBlock por modo. |
| M7 | `src/App.tsx` | Loop e relatório: em convert, `sizeDeltaBytes = newBytes - originalBytes` (assinado), receipt "Size change", linhas com `origem → destino · delta`, nota própria, `conversionMode: true` no summary. Optimize fica intacto. |
| M8 | `src/App.tsx` | Recipe used (locked e pós-batch) com linhas de Convert: `Mode: Convert only`, `Convert to: JPG`, `Size: Original dimensions`, `Transparency: Flattened onto white` (quando JPG), `Metadata`, `Destination`. |
| M9 | `src/utils/devFixtures.ts` | Fixtures `images-convert` (receita) e `images-convert-report` (um arquivo que cresceu, um que diminuiu, um transparente achatado). |
| M10 | `test/testProcessor.js` | Casos novos (ver §6). |

### Fluxo no motor (pseudo)

```ts
const convert = config.mode === 'convert';
const format = resolveFormat(item.path, config.outputFormat); // avif incluído

let pipeline = sharp(item.path, { failOnError: false });
if (!config.stripMetadata) pipeline = pipeline.withMetadata();

if (!convert && config.targetWidth > 0) {
  pipeline = pipeline.resize({ width: Math.round(config.targetWidth), withoutEnlargement: config.withoutEnlargement, fit: 'inside' });
}

if (convert) {
  const hasAlpha = (await sharp(item.path).metadata()).hasAlpha;
  if (format === 'jpeg' && hasAlpha) pipeline = pipeline.flatten({ background: '#FFFFFF' });
  pipeline = applyHighFidelity(pipeline, format); // D4
} else {
  pipeline = applyPreset(pipeline, format, config.compressionLevel); // hoje
}

await pipeline.toFile(outputPath);

if (!convert && item.size > 0 && newStats.size >= item.size) {
  await fs.unlink(outputPath);
  return { skipped: true }; // comportamento atual
}
```

## 6. Testes (`test/testProcessor.js`)

1. **WEBP → JPG que cresce**: fonte WebP comprimida; saída JPG maior, `success: true`, arquivo
   gravado, dimensões iguais, `skipped` ausente.
2. **PNG com alpha → JPG**: alpha achatado em branco (pixel de canto ≈ `#FFFFFF`).
3. **PNG com alpha → WebP/AVIF**: alpha preservado.
4. **JPG → PNG**: container lossless, dimensões e conteúdo preservados (sem resize mesmo com
   `targetWidth: 100` na config).
5. **AVIF como saída**: `.avif` decodificável por `sharp`, dimensões iguais.
6. **`original` em convert**: motor devolve `success: false` com mensagem acionável.
7. **Metadata**: `stripMetadata: false` mantém EXIF; `true` remove (nos dois modos).
8. **Optimize regressão**: output maior que o original continua `skipped` e o arquivo é descartado.
9. **Naming**: suffix mode grava `photo-converted.jpg` ao lado de `photo.webp`.
10. **Destino**: subfolder `converted/` e custom folder continuam funcionando.

Regressão completa: `npx tsc --noEmit`, `npx tsc && npx vite build`, `node test/testProcessor.js`,
`node test/testIcoProcessor.js`, `node test/testVideoProcessor.js`.
Harness visual com as fixtures novas (receita Convert, relatório com crescimento e achatamento).

## 7. Riscos e mitigação

| Risco | Mitigação |
| :-- | :-- |
| Usuário achar que "convert" também comprime | Nota fixa na receita e título do relatório sem qualquer menção a economia. |
| JPG com alpha virar fundo preto | `flatten` explícito em branco + linha no relatório. |
| Arquivos muito maiores (PNG→AVIF 4K, JPG→PNG) | É o comportamento pedido; o relatório mostra o delta assinado em vez de escondê-lo. |
| PNG lossless muito lento/grande | `compressionLevel 9` é o teto; sem palette (fidelidade). Teste mede o custo. |
| Conversão "para o mesmo formato" (JPG→JPG) | Permitida como re-encode de alta fidelidade; a UI não impede. Documentado. |
| Colisão de nome | Default `-converted` na mesma pasta; nunca toca no source. Colisão entre runs sobrescreve o `-converted`, igual ao comportamento atual dos outros modos. |
| AVIF lento em lote grande | Effort 4; o lote já é sequencial. Medir no teste. |

## 8. Fora do escopo

- Escolher qualidade/bitrate da conversão.
- Escolher cor de fundo para JPG (branco fixo nesta iteração).
- Animação (GIF/WebP animado → mantém só o primeiro frame, como hoje).
- Mudanças no fluxo de vídeos/favicon.
- Corrigir a colisão de nomes dos modos existentes (comportamento atual preservado).

## 9. Branch, commits e documentação

Branch `feat/image-conversion-only` a partir de `main`. Commits previstos:

1. `docs: plan the image conversion-only mode` (este arquivo)
2. `feat(images): add convert mode to the processing engine`
3. `feat(images): add AVIF output support`
4. `feat(ui): add the convert mode to the image recipe`
5. `feat(ui): report size changes for converted batches`
6. `test(images): cover pure conversion, alpha and AVIF`
7. `docs: record feat/image-conversion-only`

Depois: `docs/branches/feat/image-conversion-only.md`, tabela em `PROJECT_STATUS.md`, e pedido
explícito de merge para `main`.

## 10. Pontos para confirmação

1. **Modo** dentro da aba Images (Optimize | Convert) — vs. uma quarta aba?
2. **Formatos**: adicionar **AVIF** como saída (JPG · PNG · WebP · AVIF)?
3. **Fidelidade fixa** (D4) — vs. expor um seletor de qualidade?
4. **Alpha em JPG**: achatar em **branco** — vs. escolher cor?
5. **Nome**: sufixo **`-converted`** na mesma pasta — vs. mesmo nome do source (ex.: `photo.webp` →
   `photo.jpg`) — vs. subpasta `converted/`?
6. **Relatório**: "Size change" assinado — vs. manter "Space saved" escondendo crescimento?
