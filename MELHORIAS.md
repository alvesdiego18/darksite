# Melhorias propostas — Smart Dark Mode & Reader

Análise feita sobre a versão do manifesto `1.2.1` (branch `main`, commit `aeb5dcc`).
Os itens estão agrupados por prioridade. Cada um traz o problema, onde ele está e a correção sugerida.

Legenda: 🔴 bug que o usuário sente · 🟠 bug de borda ou risco · 🟡 melhoria de qualidade · 🟢 funcionalidade nova

---

## Status da implementação (versão 1.3.0)

Implementado: todos os itens das seções 1 a 6, a seção 7.3 e a maior parte de 7.1 e 7.2. Decisões tomadas:

- **1.5:** em vez de remover o ramo morto, o popup e as opções ganharam "Aplicar em: todos os sites / só nos sites que eu ativar".
- **1.9:** os frames começam com o tema desligado até receber as configurações.
- **5 (modo leitura):** implementado (`reader.js`), então o nome "& Reader" foi mantido.
- **3.3:** os scripts deixaram o manifesto e são registrados pelo service worker. Domínios excluídos recebem uma injeção só para frames, então um iframe de domínio ignorado dentro de um site ativo continua seguindo o site principal.

Ficou parcial ou de fora:

- **2.7:** as correções por site foram para `lib/site-fixes.js`, mas nenhum site novo foi adicionado. Cada correção precisa ser validada no site real.
- **7.1:** em vez de Playwright, o motor tem uma página de fixtures (`tests/engine/index.html`) que roda em qualquer navegador sem dependências; popup e service worker são testados com `node --test` e APIs simuladas. Ainda não há teste automatizado da extensão carregada no Chrome.
- **7.2:** o CI roda checagens, testes e build; o lint usa `node --check` + `scripts/check.js` (sem ESLint/`web-ext`). Publicação automática na Chrome Web Store não foi configurada.

---

## 1. Bugs (corrigir primeiro)

### 1.1 🔴 Não é possível reativar um site `www.*` depois de ignorá-lo
- **Onde:** `popup.js` — `addSiteToBlacklist()` e `removeSiteFromBlacklist()`.
- **Problema:** ao ignorar o site atual, o domínio é limpo (`www.` é removido), então `www.exemplo.com` entra na lista como `exemplo.com`. Ao clicar em "Reativar", `removeSiteFromBlacklist(currentHostname)` tenta remover `www.exemplo.com`, que não está na lista. Nada muda e o site fica ignorado para sempre (só sai pela lista manual). O mesmo acontece em `handleInputChange()` quando o usuário mexe no switch de um site ignorado.
- **Correção:** criar uma função única `normalizeDomain()` usada na entrada e na saída, e, ao reativar, remover **a entrada da lista que de fato casa** com o host (`host === item || host.endsWith('.' + item)`), não o hostname bruto.

### 1.2 🔴 Ajuste feito logo antes de fechar o popup pode se perder
- **Onde:** `popup.js` — `saveAndBroadcast()` (debounce de 300 ms).
- **Problema:** o ajuste é aplicado na hora na aba, mas o `chrome.storage.local.set` só roda 300 ms depois. Se o popup fecha nesse intervalo (clique fora, Esc), o timer morre junto e a mudança some no próximo recarregamento.
- **Correção:** salvar imediatamente nos eventos `change` (switches e soltura do slider) e manter o debounce só para `input`; como reforço, gravar o estado pendente em `pagehide`/`visibilitychange`.

### 1.3 🔴 Popup em páginas internas cria entradas inválidas
- **Onde:** `popup.js` — leitura do hostname da aba.
- **Problema:** em `chrome://extensions` o hostname é `extensions`; em `file://` e na Chrome Web Store ele é vazio ou a extensão não pode rodar. Os controles continuam ativos, então "Não aplicar neste site" grava `extensions` na lista de ignorados e os sliders criam overrides que nunca terão efeito.
- **Correção:** aceitar apenas `http:`/`https:` (e `file:` se houver permissão), e nos demais casos desabilitar os controles com a mensagem "O modo escuro não pode ser aplicado nesta página".

### 1.4 🟠 Qualquer ajuste congela as configurações globais daquele site
- **Onde:** `popup.js` — `saveAndBroadcast()` grava `siteOverrides[host] = { ...settings }` com **todos** os campos.
- **Problema:** mexer em um slider salva também `enabled`, `blurEnabled` e os outros valores. Depois disso, mudanças globais deixam de valer para aquele site, sem nenhuma indicação na interface.
- **Correção:** salvar só os campos que diferem do global (diff) e mostrar no popup quando o site tem ajustes próprios (por exemplo, um selo "Personalizado neste site" ao lado de "Restaurar padrão").

### 1.5 🟠 O ramo "desligado globalmente" do service worker é código morto
- **Onde:** `background.js` (`globallyEnabled === false`) e `content.js`.
- **Problema:** o popup nunca altera `settings.enabled` global; o switch principal grava só o override do site. Não existe forma de desligar tudo de uma vez, e o caminho "ligado só em sites escolhidos" nunca é testado.
- **Correção:** adicionar um modo global no popup (Ligado em todos / Só nos sites escolhidos / Desligado) ou remover o ramo morto.

### 1.6 🟠 Versão do manifesto diferente da tag publicada
- **Onde:** `manifest.json` (`1.2.1`) e a tag git mais recente `v1.2.2`.
- **Problema:** o release `v1.2.2` gera um zip cujo manifesto diz `1.2.1`. A Chrome Web Store rejeita o upload ou o usuário recebe a versão errada.
- **Correção:** no workflow, falhar o build se `v$(jq -r .version manifest.json)` ≠ `${GITHUB_REF_NAME}`. Melhor ainda, ter um script `release.sh` que atualiza o manifesto, faz o commit e cria a tag.

### 1.7 🟠 O tema escuro também é aplicado na impressão
- **Onde:** `dark-theme.css` e as regras geradas.
- **Problema:** ao imprimir ou salvar em PDF, a página sai com fundo `#121316` e texto claro.
- **Correção:** colocar as regras sob `@media screen` (ou anular com `@media print { :root { … } }`) e, no `content.js`, aplicar `data-sdm-off` durante `beforeprint`/`afterprint`.

### 1.8 🟠 A detecção de "site já escuro" é definitiva e invisível
- **Onde:** `content.js` — `detectNativeDark()` e `nativeDark`.
- **Problemas:**
  - Uma vez `nativeDark = true`, a página nunca mais é avaliada. Em SPAs (navegação sem recarregar), uma rota escura seguida de uma rota clara deixa a rota clara sem tema.
  - O popup não consulta `SDM_GET_STATUS` (a mensagem existe e não é usada), então mostra "Ligado" enquanto nada está sendo aplicado.
  - O usuário não tem como forçar o tema num falso positivo.
  - O atributo `data-sdm-native` é gravado e não é usado em lugar nenhum.
- **Correção:** reavaliar em navegação de SPA (`popstate` e patch de `history.pushState` no `main-world.js`); no popup, chamar `SDM_GET_STATUS` e exibir "Este site já tem tema escuro — [Forçar modo escuro]"; criar o override `force: true`.

### 1.9 🟠 Frames de outra origem piscam escuro em sites desativados
- **Onde:** `background.js` registra o CSS pela URL **do frame**; `content.js` decide pelo host **do topo**.
- **Problema:** num site ignorado, um iframe de outro domínio recebe `dark-theme.css` no primeiro paint e só é desligado quando `chrome.storage.local.get` responde, o que causa um flash escuro dentro do iframe.
- **Correção:** aceitar a limitação e documentá-la, ou fazer o content script de frames começar com `data-sdm-off` até receber as configurações (o topo continua pintando escuro já no primeiro frame).

---

## 2. Qualidade do tema (o que mais aparece para o usuário)

### 2.1 🟡 Ícones e logos escuros somem no fundo escuro
- **Onde:** `shouldScan()` só analisa elementos HTML, então SVG inline é ignorado; `IMG` está em `SKIP_TAGS`.
- **Problema:** ícones SVG com `fill="#000"`/`#333`, logos PNG pretos com fundo transparente e fontes de ícone com cor fixa ficam invisíveis.
- **Correção:**
  - Para SVG inline: analisar `fill`/`stroke` calculados de `svg *` e clarear tons escuros (mesma lógica de `lightText`), ignorando SVGs com várias cores (ilustrações).
  - Para `<img>` pequenos (≤ 64 px) em `.svg` ou PNG com transparência: amostrar a imagem num canvas (quando for de mesma origem) e, se for monocromática escura, aplicar `filter: invert(1) hue-rotate(180deg)`.

### 2.2 🟡 Estados `:hover`, `:focus` e `:active` não são adaptados
- **Problema:** o `getComputedStyle` é lido em repouso. Botões e linhas de tabela com `:hover { background: #f5f5f5 }` acendem em branco ao passar o mouse.
- **Correção:** varrer os `CSSStyleSheet` de mesma origem procurando regras com `:hover|:focus|:active|:checked` e gerar regras equivalentes escurecidas. Alternativa mais barata: reanalisar o elemento (e o pai imediato) em `pointerover`/`focusin`, com throttle.

### 2.3 🟡 Filhos não são reavaliados quando o fundo do pai muda
- **Onde:** `MutationObserver` marca como `dirty` só o `record.target`.
- **Problema:** se a classe de um container muda (tema, aba ativa, modal), o `bgYMap` dos descendentes fica desatualizado e o contraste do texto é calculado contra o fundo antigo.
- **Correção:** quando o fundo calculado de um elemento muda entre duas análises, marcar os descendentes já vistos como `dirty` (com limite de profundidade ou quantidade).

### 2.4 🟡 CSS-in-JS e estilos injetados depois do carregamento
- **Problema:** só `<link rel=stylesheet>` dispara `requestFullRecheck()`. Bibliotecas que injetam regras via `insertRule` (styled-components, emotion) ou `<style>` adicionados depois não disparam a reavaliação.
- **Correção:** tratar a inclusão de `<style>`/`<link>` no observer como gatilho de recheck e, no `main-world.js`, interceptar `CSSStyleSheet.prototype.insertRule`/`replaceSync` para emitir um evento barato (atributo em `<html>` ou `CustomEvent`).

### 2.5 🟡 Texto sobre imagens de fundo
- **Problema:** elementos com `background-image: url(...)` não informam luminância (`y` indefinido), então o texto herda o fundo do ancestral e pode ser clareado sobre uma foto clara.
- **Correção:** quando a camada tiver `url()`, não alterar a cor do texto daquele elemento e dos descendentes até um novo fundo opaco.

### 2.6 🟡 Opção de suavizar imagens muito claras
- Fotos, prints e diagramas com fundo branco ficam ofuscantes na página escura.
- **Sugestão:** opção "Escurecer imagens" (`img, video { filter: brightness(.85) }`), desligada por padrão, ajustável por site.

### 2.7 🟡 Mais correções por site
- Hoje `SITE_FIXES` tem só o Google Docs/Sheets. Vale criar um arquivo `site-fixes.js` (ou JSON) separado, com casos frequentes: Google Docs (página), Gmail, Notion, GitHub (já escuro), Wikipedia, Stack Overflow, editores Monaco/CodeMirror, mapas (Google Maps não deve ser invertido).

---

## 3. Desempenho

### 3.1 🟡 Atributo `style` observado na árvore inteira
- **Problema:** carrosséis, animações JS e sliders mudam `style` a cada frame; cada mudança coloca o elemento em `dirty` e dispara `getComputedStyle` + escrita de atributos, de forma contínua.
- **Correção:** limitar a reanálise por elemento (por exemplo, no máximo uma a cada 500 ms) e ignorar mudanças de `style` que só tocam `transform`/`opacity`/`top`/`left` (comparar o `style.cssText` anterior por cores).

### 3.2 🟡 Crescimento sem limite das regras geradas
- **Onde:** `ruleIds`, `rulesText`, `colorStyle`, `shadowSheet`.
- **Problema:** páginas com cores animadas ou gradientes dinâmicos criam regras novas indefinidamente; `rulesText` cresce para sempre e é recolocado inteiro sempre que o `<style>` é removido.
- **Correção:** quantizar as cores geradas (por exemplo, arredondar o L do HSL a passos de 1–2%) para reaproveitar regras, e definir um teto com aviso no console.

### 3.3 🟡 Scripts carregados em todos os sites, mesmo desativados
- **Problema:** `content.js` (27 KB) e `main-world.js` rodam em todo frame de todo site, inclusive os ignorados e com o tema desligado. O `main-world.js` altera `Element.prototype.attachShadow` em todas as páginas.
- **Correção:** registrar `content.js` e `main-world.js` dinamicamente com as mesmas `matches`/`excludeMatches` do CSS em `background.js`, em vez de declará-los no manifesto.

### 3.4 🟡 `enqueueTree` com `querySelectorAll('*')` em cada nó adicionado
- Em feeds infinitos, cada inserção grande gera um array enorme. Usar um `TreeWalker` consumido aos poucos pelo scheduler evita o pico de memória.

---

## 4. Popup, usabilidade e acessibilidade

- 🟡 **Rótulos acessíveis:** os sliders e os switches não têm `<label for>` nem `aria-label`; os botões "✖" dependem só de `title`. Adicionar `aria-label` e associar os rótulos aos inputs.
- 🟡 **Estilos inline e cores fixas em JS:** `updateUI()` define `backgroundColor`/`borderColor` diretamente; trocar por classes (`.is-blocked`) no CSS do popup.
- 🟡 **Ícones emoji** (🌙, 🚫, ✅) variam conforme o sistema operacional; usar SVG como os chevrons.
- 🟡 **Typo:** "Tom Séphia" → "Tom sépia".
- 🟡 **Validação do campo "Adicionar site":** aceitar só domínios válidos (mesma regex de `background.js`), mostrar erro inline e avisar quando o domínio já existe.
- 🟡 **`prefers-reduced-motion`:** desativar o desfoque de carregamento quando o usuário pede menos movimento; o desfoque também aplica `pointer-events: none` por até 1,5 s, o que bloqueia cliques.
- 🟡 **`forced-colors: active`** (alto contraste do Windows): não aplicar o tema.
- 🟢 **Status real do site** no popup: "Aplicado", "Site já escuro", "Ignorado", "Página não suportada" (depende do item 1.8).
- 🟢 **Atalho de teclado** (`commands` no manifesto, por exemplo `Alt+Shift+D`) para ligar e desligar no site atual.
- 🟢 **Ícone da extensão por estado:** `chrome.action.setBadgeText`/`setIcon` mostrando se o site está ativo.

---

## 5. Funcionalidades que fazem sentido

- 🟢 **Seguir o sistema:** aplicar só quando `prefers-color-scheme: dark` estiver ativo no SO.
- 🟢 **Agendamento:** ligar automaticamente em um horário (por exemplo, 19h–7h) usando `chrome.alarms`.
- 🟢 **Sincronização entre dispositivos:** migrar a lista de ignorados e as preferências para `chrome.storage.sync` (respeitando o limite de 8 KB por item; os overrides por site podem continuar em `local`).
- 🟢 **Exportar e importar configurações** (JSON) e **página de opções** (`options_page`) para gerenciar overrides por site, que hoje não podem ser vistos nem apagados em lote.
- 🟢 **Menu de contexto** "Não aplicar neste site" (`chrome.contextMenus`).
- 🟢 **Modo leitura:** o nome da extensão promete "Reader", mas não existe modo leitura. Implementar (extrair o conteúdo principal e exibir com tipografia própria) ou retirar "Reader" do nome e da descrição da loja.

---

## 6. Internacionalização e loja

- 🟡 O manifesto está em inglês e o popup em português. Usar `_locales/{en,pt_BR}/messages.json` com `__MSG_…__` no manifesto e `chrome.i18n.getMessage` no popup.
- 🟡 Remover `activeTab` das permissões: é redundante com `host_permissions: <all_urls>`, e a loja costuma questionar permissões que não são usadas.
- 🟡 Política de privacidade curta (a loja exige quando há `<all_urls>`): deixar claro que nenhum dado sai do navegador.

---

## 7. Engenharia: testes, CI e manutenção

### 7.1 🟡 Não há nenhum teste
- **Testes unitários** (Vitest ou `node --test`) para a matemática de cor: `parseColor`, `luminance`, `contrastRatio`, `darkBackground`, `lightText`, `rewriteGradient`, `rewriteShadow`, `isDomainBlacklisted` e `normalizeDomain`. Para isso, extrair essas funções do IIFE para um módulo (por exemplo, `color.js`, injetado antes de `content.js`).
- **Testes de ponta a ponta** com Playwright carregando a extensão (`--load-extension`) em páginas de fixture: página clara simples, gradiente, shadow DOM tardio, site já escuro, layout tipo Gmail (lateral escura com centro claro), iframe de outra origem, impressão. Verificar a cor calculada do texto e do fundo e a ausência de flash branco.
- **Testes do popup:** ignorar ou reativar `www.`, persistência ao fechar e página `chrome://`.

### 7.2 🟡 CI só roda em tags
- `.github/workflows/build.yml` roda apenas em `v*`. Adicionar um workflow em `pull_request`/`push` para `main` com lint (ESLint + `web-ext lint` ou `chrome-webstore` validator), testes e `./build.sh` (sem publicar).
- No workflow de release, validar a versão (item 1.6) e, opcionalmente, publicar direto na Chrome Web Store (`chrome-webstore-upload-cli`) com segredos do repositório.

### 7.3 🟡 Organização do código
- `content.js` (808 linhas) mistura matemática de cor, scheduler, shadow DOM, ciclo de vida e configurações. Separar em módulos e injetá-los em ordem (`js: ["color.js", "engine.js", "content.js"]`), sem bundler.
- A resolução de configurações está duplicada em três lugares (`popup.js`, `content.js` e `background.js`): `DEFAULT_SETTINGS`, `DEFAULT_BLACKLIST`, `isDomainBlacklisted` e a precedência override > global > padrão. Centralizar num `settings.js` compartilhado.
- Versionar o formato salvo (`sdm_settings.schemaVersion`) e escrever a migração em `onInstalled` (`reason === 'update'`).
- Remover `catch (e) {}` silenciosos em pontos críticos (`chrome.storage.local.set`, `registerContentScripts`) ou ao menos registrar o erro com `console.warn('[SDM]', …)`.

---

## Ordem sugerida de execução

1. Bugs do popup: 1.1, 1.2, 1.3 e 1.4 (pequenos e muito visíveis).
2. Versão e CI: 1.6 e 7.2.
3. Impressão e acessibilidade: 1.7, `prefers-reduced-motion` e `forced-colors`.
4. Status real e forçar tema: 1.8.
5. Extrair os módulos de cor e configurações e criar os testes unitários (7.1, 7.3); isso dá segurança para o próximo passo.
6. Qualidade do tema: 2.1 (ícones), 2.2 (hover) e 2.3 (reavaliação dos filhos), validados com os testes de ponta a ponta.
7. Desempenho: 3.1 a 3.4.
8. Funcionalidades novas e i18n (seções 5 e 6).
