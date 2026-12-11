# Plano — Primeiro frame do vídeo como thumbnail (opt-in)

> **Status:** aprovado (com o ajuste de tamanho do usuário) e implementado na branch
> `feat/video-poster-frame` — ver [docs/branches/feat-video-poster-frame.md](../branches/feat-video-poster-frame.md).
>
> **Atualização (11/12/2026):** o poster passou a ser **sempre JPEG** (`-thumb.jpg`), para que
> qualquer CMS aceite o arquivo. A seleção do menor entre WebP/AVIF/JPEG descrita abaixo é
> histórica — ver [docs/branches/feat-poster-jpeg-only.md](../branches/feat-poster-jpeg-only.md).

## 1. Pedido

Um opt-in na receita de vídeos. Marcado, **cada vídeo gerado** ganha uma imagem irmã com o
**primeiro frame**, já otimizada pelos próprios processos do app (Sharp), no padrão:

```
hero-video-final_1080p.mp4  →  hero-video-final_1080p-thumb.webp
```

- O nome deriva do **arquivo gerado** (não do source), então herda sufixo/subpasta/pasta custom.
- O formato é **medido**, não fixo: o app codifica candidatos e grava o menor.
- Com o opt-in marcado a thumbnail é **sempre** produzida (não é uma segunda opção).

## 2. Como funciona hoje

- O pipeline de vídeo é `processSingleVideo` em
  [videoProcessor.ts:178](../../electron/services/videoProcessor.ts#L178): ffprobe → ffmpeg →
  guarda de "output maior que o original" (linha 208, descarta o arquivo e marca `skipped`) →
  relê as estatísticas do output.
- O caminho de saída é resolvido por `determineVideoOutputPath`
  ([videoProcessor.ts:99](../../electron/services/videoProcessor.ts#L99)) e já cobre
  `subfolder`, `suffix` e `custom_folder`.
- Já existe extração de frame para **preview da fila**: `getVideoThumbnail`
  ([videoProcessor.ts:277](../../electron/services/videoProcessor.ts#L277)) — ffmpeg → JPEG 320 px →
  data URL em `os.tmpdir()`. É preview efêmero, não arquivo final; serve de referência para o spawn
  e o tratamento de erro, mas não é reaproveitável como está.
- `sharp` já é dependência de produção e é o motor de toda a otimização de imagens
  ([imageProcessor.ts](../../electron/services/imageProcessor.ts)).
- A receita de vídeo vive em [VideoInspector.tsx](../../src/components/VideoInspector.tsx)
  (seções 01 largura, 02 compressão, 03 formato, 04 destino) e **não é persistida** — só a largura
  custom de imagens usa `STORAGE_KEYS`. Logo, o campo novo não exige migração de storage.
- O loop de batch ([App.tsx:345](../../src/App.tsx#L345)) aplica `result` por item e monta o
  relatório ([App.tsx:818](../../src/App.tsx#L818)).

## 3. Decisões de design

| # | Decisão | Escolha proposta |
| :-- | :-- | :-- |
| D1 | Frame de origem | Extrair do **vídeo gerado**, não do source: a thumbnail sempre corresponde ao arquivo que o usuário publica (e já respeita a escala aplicada). |
| D2 | Momento | Depois do encode e **depois** do guarda de tamanho. Se o vídeo for `skipped` ou falhar, **não** há thumbnail (não existe arquivo irmão). |
| D3 | Formatos candidatos | WebP (`q82`, effort 4), AVIF (`q50`, effort 4) e JPEG (`q82`, mozjpeg, progressive). Vence o **menor byte count**; empate → WebP > AVIF > JPEG (suporte do navegador). PNG fica fora: frame fotográfico nunca vence e pesa muito. |
| D4 | Tamanho | **Sem cap extra:** o frame já sai na largura final do vídeo (o `scale=min(iw,MAX):-2` do encode garante ≤ `maxWidth`, sem upscale). Nenhum resize no Sharp; a thumbnail tem a mesma dimensão do vídeo gerado. Sem controle na UI. |
| D5 | Nome/extensão | `path.dirname(output)` + `path.parse(output).name` + `-thumb.` + extensão vencedora (`webp`/`avif`/`jpg`). |
| D6 | Sobrescrita | Mesma semântica do vídeo (o ffmpeg usa `-y`). Antes de gravar, remover variantes antigas `{base}-thumb.{webp,avif,jpg,jpeg,png}` para não acumular posters de runs anteriores. Só toca em arquivos `-thumb.*` daquele output. |
| D7 | Falha da thumbnail | Nunca derruba o vídeo: o job continua `success: true`, com `thumbnailError` preenchido. O relatório mostra um aviso discreto na linha. |
| D8 | Contabilidade | Bytes da thumbnail **não entram** no "space saved" (a conta é da compressão do vídeo). O relatório mostra o tamanho da thumbnail numa linha própria e um aviso curto. |
| D9 | Metadados | Sharp grava sem `withMetadata()`, então a thumbnail sai limpa de EXIF/GPS — coerente com a promessa de privacidade. |

**Ajuste do usuário (08/12/2026):** o teto fixo de 1280 px foi descartado. O poster acompanha a
largura final do vídeo gerado (D4), sem resize adicional.

## 4. Mudanças propostas

| # | Arquivo | O que |
| :-- | :-- | :-- |
| M1 | `src/types/index.ts` | `VideoConfig.savePosterFrame?: boolean` (default `false`); em `VideoProcessResult`: `thumbnailPath?`, `thumbnailFormat?` (`'webp' \| 'avif' \| 'jpg'`), `thumbnailBytes?`, `thumbnailError?`; em `VideoItem`: `thumbnailPath?`. Sem IPC novo. |
| M2 | `electron/services/videoProcessor.ts` | `extractFirstFramePng(videoPath): Promise<Buffer>` (ffmpeg `-frames:v 1 -f image2pipe -vcodec png -`, captura de stdout, limite de buffer). |
| M3 | `electron/services/videoProcessor.ts` | `writePosterFrame(videoOutputPath)` — três encodes em paralelo do frame original com `sharp(...).clone()`, escolha do menor, limpeza das variantes antigas, escrita irmã. Retorna caminho/formato/bytes. |
| M4 | `electron/services/videoProcessor.ts` | Em `processSingleVideo`, após o guarda e antes do `return success`: se `config.savePosterFrame`, chamar `writePosterFrame` em `try/catch` e anexar os campos ao resultado. Nenhuma mudança no caminho de erro/skip. |
| M5 | `src/components/VideoInspector.tsx` | Nova `FieldSection index="04" title="Poster frame"` (destino passa a 05) com `Checkbox` "Save the first frame as a thumbnail" + description. |
| M6 | `src/components/VideoInspector.tsx` | `RecipeUsed` (locked): linha "Poster frame" → `Off` ou `First frame · smallest of WebP / AVIF / JPEG`. |
| M7 | `src/App.tsx` | Loop do batch: propagar `thumbnailPath` para o item `done`. Linha do relatório: `Poster: {…}-thumb.webp · 84 KB` (ou "Poster frame failed" em tom `warning`). Recipe used do relatório ganha a mesma linha. |
| M8 | `src/App.tsx` | `DEFAULT_VIDEO_CONFIG.savePosterFrame = false`; resumo do OutputBlock menciona o poster quando ligado (`+ poster frame`). Nenhum storage novo. |
| M9 | `test/testVideoProcessor.js` | Novos casos (ver §6). |
| M10 | `docs/branches/feat-video-poster-frame.md` + `PROJECT_STATUS.md` | Registro da branch, arquivos, testes e decisões. |

### Fluxo técnico

```ts
// após o guarda de tamanho, com o vídeo já validado em disco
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

`writePosterFrame` em detalhe:

1. `ffmpeg -v error -i <output> -frames:v 1 -f image2pipe -vcodec png -` → `Buffer`.
   Sem `-ss`: o pedido é o primeiro frame literal. Autorotate do ffmpeg já corrige vídeo vertical.
2. O frame já vem na largura final do vídeo (≤ `maxWidth`, dimensões pares), então **não há resize**:
   o buffer vai direto para os encodes.
3. `Promise.all` de `clone().webp({ quality: 82, effort: 4 })`, `clone().avif({ quality: 50, effort: 4 })`,
   `clone().jpeg({ quality: 82, mozjpeg: true, progressive: true })` → buffers.
4. Vence o menor buffer (desempate WebP > AVIF > JPEG).
5. Remover `{base}-thumb.{webp,avif,jpg,jpeg,png}` existentes, gravar o vencedor, `fs.stat` para os bytes.

### Custo

Uma decodificação de 1 frame + 3 encodes de uma imagem na resolução do vídeo: ~0,3–1,0 s por vídeo
em 1080p e ~1–3 s em 4K (AVIF é o mais lento). O batch de vídeo já é sequencial; o acréscimo é
absorvido no fim de cada item, sem tocar na barra de progresso do encode.

## 5. UI (copy)

- Seção: **04 · Poster frame**
- Checkbox: `Save the first frame as a thumbnail`
- Description: `Writes name-thumb.{webp|avif|jpg} next to each video — whichever format measures smallest.`
- Locked/recipe: `Poster frame` → `First frame · smallest of WebP / AVIF / JPEG`
- Relatório (linha do arquivo): `Poster: hero-video-final_1080p-thumb.webp · 84 KB`
- Nota do resumo: `Poster frames are not counted in the compression savings.`

## 6. Testes

`test/testVideoProcessor.js` (espelha a lógica inline, como já faz hoje):

1. **Opt-out**: `savePosterFrame` ausente/false → nenhum `*-thumb.*` no diretório.
2. **Opt-in**: gera `sample-thumb.webp|avif|jpg`, irmã do vídeo, extensão dentro do conjunto,
   bytes > 0, decodificável por `sharp`, dimensões **iguais às do vídeo gerado** (≤ `maxWidth`).
3. **Formato medido**: re-encodar os três candidatos no teste e afirmar que a extensão gravada é a do
   menor (com o mesmo desempate). Isso protege a regra, não só a existência.
4. **Skipped**: fonte já menor que o output → vídeo descartado, **sem** thumbnail.
5. **Suffix/subpasta**: o nome da thumbnail acompanha o nome do vídeo gerado.
6. **Falha isolada**: simular frame inválido (arquivo truncado) → vídeo `success`, `thumbnailError`
   preenchido (via chamada direta ao helper, sem UI).
7. **Vertical**: sample 360×640 → poster 360×640 (sem rotação errada), mesma dimensão do output.
8. **Limpeza**: rodar duas vezes com formatos forçados diferentes → só uma `-thumb.*` permanece.
9. **4K**: sample 3840×2160 → poster 3840×2160, medir o tempo do AVIF (limite de aceitação ~3 s).

Regressão: `npx tsc --noEmit`, `npx tsc && npx vite build`, `node test/testProcessor.js`,
`node test/testIcoProcessor.js`, `node test/testVideoProcessor.js`.
Verificação visual no harness (receita aberta/fechada, checkbox, relatório com poster).

## 7. Riscos e mitigação

| Risco | Mitigação |
| :-- | :-- |
| Frame inicial preto/fade-in gera poster inútil | Fora do escopo v1 (pedido é "primeiro frame"). Evolução futura: offset opcional (ex.: 1 s) ou escolha manual. |
| AVIF lento em frames 4K | Effort 4, um frame por vez; o teste 9 mede o tempo real. Se passar de ~3 s, baixar para effort 2 (perda mínima). |
| Buffer PNG grande em 4K | Um frame por vez, liberado após os encodes; nenhum buffer extra de resize. |
| Build do ffmpeg sem encoder PNG | `ffmpeg-static` inclui PNG; o teste 2 falha alto se não incluir. Em runtime, falha vira `thumbnailError` sem perder o vídeo. |
| Nome colidir com um `-thumb` do usuário | Só remove `{base}-thumb.{webp,avif,jpg,jpeg,png}` do output atual; nunca o vídeo. |
| Relatório confuso (bytes a mais) | Thumbnail fora do "space saved" + nota explícita. |

## 8. Fora do escopo

- Escolher o instante do frame (timeline/seletor), múltiplos posters, sprite sheets.
- Thumbnail para vídeos `skipped`/`failed`.
- Controle de tamanho/qualidade da thumbnail na UI.
- Mudanças no fluxo de imagens/favicon.

## 9. Branch, commits e documentação

Branch `feat/video-poster-frame` a partir de `main`. Commits atômicos previstos:

1. `docs: plan the video poster-frame opt-in` (este arquivo)
2. `feat(video): add poster-frame types and config flag`
3. `feat(video): extract and measure the first-frame poster`
4. `feat(ui): add the poster-frame opt-in to the video recipe`
5. `feat(ui): surface poster frames in the queue and report`
6. `test(video): cover poster extraction, format choice and skip`
7. `docs: record feat/video-poster-frame`

Depois: `docs/branches/feat-video-poster-frame.md` + tabela em `PROJECT_STATUS.md`, e só então o
pedido explícito de merge para `main`.

## 10. Pontos para confirmação

1. Candidatos **WebP + AVIF + JPEG** com o menor vencendo (vs. só WebP/JPEG)?
2. Poster na **largura final do vídeo**, sem cap extra (vs. um teto fixo por tamanho)?
3. Poster extraído do **vídeo gerado** (vs. source)?
4. **Sem** thumbnail quando o vídeo é `skipped`?
5. Thumbnail **fora** da conta de economia?
