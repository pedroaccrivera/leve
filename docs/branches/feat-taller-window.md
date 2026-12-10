# `feat/taller-window` — Janela de 860 px para a receita caber sem rolagem

- **Type:** Feature — geometria da janela
- **Status:** In Progress — implementado e verificado, aguardando aprovação de merge
- **Base:** `main` @ `d77af76`
- **Pedido:** "o app agora tem muito conteúdo e a sidebar tem uma barra de rolagem. aumente a altura
  do app para caber tudo."

## 1. Diagnóstico

Medição com o harness (`LEVE_MEASURE=1`, 1280 px de largura) antes da mudança:

| Altura da janela | Workspace | Sidebar (inspector) |
| :-- | :-- | :-- |
| 800 px (default anterior) | rola 58 px | rola 18 px |
| 860 px | 0 | 0 |
| 900 px | 0 (82 px de folga) | 0 |
| 1000 px | 0 | rola 86 px (tier "tall" usa o ritmo mais espaçado) |

O conteúdo da receita de imagens cresceu com o modo Convert; 860 px é a menor altura que zera a
rolagem da sidebar **e** do workspace nas abas Images e Videos.

## 2. Escopo

- A janela abre em `min(1280 × 860, work area)` em vez de `min(1280 × 800, work area)`.
- `minHeight` continua 640: quem redimensionar para menos volta a rolar (comportamento esperado).
- Telas com work area menor que 860 fazem clamp automático — a rolagem só volta quando não há
  pixels físicos.
- Harness de screenshot passa a capturar em 1280 × 860 por padrão (`LEVE_HEIGHT` continua
  sobrescrevendo), para refletir a janela de produção.
- Comentário dos density tiers corrigido (o código usa `compact` até 999 px; o comentário dizia
  879).
- Fora do escopo: redesenhar a receita, mudar tokens de densidade, fazer o editor de favicon
  (workspace, não sidebar) caber inteiro — ele continua rolando como antes, pois exige ~1030 px de
  viewport.

## 3. Implementação

| # | Onde | O que |
| :-- | :-- | :-- |
| M1 | `electron/main.ts` | `height = Math.min(860, workArea.height)` e comentário atualizado |
| M2 | `scripts/screenshot.cjs` | `LEVE_HEIGHT` default 800 → 860 e comentário do tamanho da janela |
| M3 | `src/styles/tokens.css` | Comentário dos tiers: `compact 760–999`, `tall ≥ 1000` |

## 4. Verificação

- `npx tsc --noEmit` → limpo.
- `npx tsc && npx vite build` → verde (`dist/assets/index-CY01FGkB.js` 248.33 kB,
  `dist-electron/main.js` 29.53 kB).
- `node test/testProcessor.js`, `node test/testIcoProcessor.js`, `node test/testVideoProcessor.js`
  → verdes (13/13, ICO e vídeo sem regressão).
- Harness em 860 px (default novo), `LEVE_MEASURE=1`:
  - `images-ready` → workspace 0, inspector 0.
  - `images-convert` → workspace 0, inspector 0 (a receita que motivou o pedido).
  - `videos-ready` / `videos-poster` → workspace 0, inspector 0 (a seção 04 de poster aparece
    inteira).
  - `favicon-multiple` → inspector 0; o workspace do editor de favicon continua rolando
    (pré-existente, precisa de ~1030 px).
  - Capturas: `/tmp/leve-shots/taller-images-ready.png`,
    `/tmp/leve-shots/taller-images-convert.png`, `/tmp/leve-shots/taller-videos-poster.png`,
    `/tmp/leve-shots/taller-favicon-multiple.png`.
- Traffic lights continuam centralizados: a altura 860 cai no tier `compact` (nav 68 px), igual ao
  default anterior.

## 5. Decisões e riscos

- **860 em vez de 900/960**: é o menor valor medido que zera a rolagem em todas as receitas; ocupa
  menos tela e continua cabendo em notebooks 13" cujo work area costuma ficar em ~875 px.
- **Clamp no work area**: mantém a promessa de "nunca precisa redimensionar para usar"; em telas
  menores a rolagem é inevitável.
- **Tier de densidade intocado**: a 860 px continua usando o ritmo compacto; subir para ≥1000
  ativaria os tokens "tall" e voltaria a rolar na sidebar.
- **Harness acompanha a produção**: futuras capturas refletem a altura real; `LEVE_HEIGHT` permite
  reproduzir o frame antigo de 800 px quando necessário.

## 6. Commits

1. `feat(window): open at 860 px so the recipes fit`
2. `docs: record feat/taller-window`
