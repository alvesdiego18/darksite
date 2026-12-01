# Melhorias pendentes — Smart Dark Mode & Reader

O que ainda falta depois da versão `1.3.0` (commit `6fdbc51`). Complementa o [MELHORIAS.md](MELHORIAS.md), cujas seções 1 a 6 já foram implementadas.

Cada item traz o motivo, onde mexer, como fazer e quando considerar pronto.

Legenda: 🔴 bloqueia a publicação · 🟠 importante · 🟡 qualidade · 🟢 opcional

---

## 1. 🔴 Testar a 1.3.0 com a extensão instalada no Chrome

**Por quê:** todas as mudanças da 1.3.0 foram validadas só com testes automatizados e numa página de testes no navegador, nunca com a extensão carregada. Partes que só existem dentro da extensão não foram exercitadas: registro dinâmico dos scripts, mensagens entre popup, abas e service worker, selo do ícone, menu de contexto, atalho, sincronização e migração das configurações.

**Como fazer:** carregar a pasta em `chrome://extensions` e percorrer o roteiro abaixo.

| Cenário | Resultado esperado |
| :--- | :--- |
| Atualizar a partir da 1.2.x com sites ignorados e ajustes salvos | Configurações migradas (`schemaVersion: 2`); lista e ajustes preservados |
| Abrir um site claro (ex.: Wikipedia) | Sem flash branco; selo `ON`; status "Aplicado neste site" |
| Abrir um site já escuro (ex.: GitHub com tema escuro) | Selo `AUTO`; popup oferece "Forçar modo escuro", e o botão funciona |
| SPA que troca de rota (ex.: Gmail, YouTube Studio) | Tema reavaliado ao navegar, sem recarregar |
| Aba aberta antes de instalar a extensão | Ao abrir o popup, o tema é aplicado sem recarregar a página |
| "Só nos sites que eu ativar" + ligar um site no popup | Aplica na hora; os outros sites ficam intactos |
| Agendamento (ex.: das 2 em 2 minutos à frente) | Liga e desliga sozinho nos horários |
| "Seguir o tema do sistema" e trocar o tema do macOS | Acompanha a troca sem recarregar |
| `Alt+Shift+D` e menu de contexto | Liga/desliga e ignora o site atual |
| Imprimir (`Cmd+P`) | Prévia com as cores originais |
| Modo leitura em um artigo real | Texto principal extraído; `Esc` fecha; tema e tamanho lembrados |
| Exportar, editar e importar o JSON na página de opções | Importa; arquivo inválido mostra erro |
| Duas máquinas com a mesma conta e sync ligado | Lista de ignorados e preferências chegam na outra máquina |
| `chrome://extensions` → "Inspecionar service worker" | Console sem erros |

**Pronto quando:** todos os cenários passam, ou cada falha vira uma issue.

---

## 2. 🟠 Testes de ponta a ponta com a extensão carregada (MELHORIAS 7.1)

**Por quê:** os testes de hoje simulam as APIs do Chrome. Os problemas da integração real (ordem de injeção, `document_start`, iframes de outra origem, flash branco) só aparecem com a extensão instalada.

**Onde:** novo `tests/e2e/`, mais um job no `.github/workflows/ci.yml`.

**Como fazer:**
- Adicionar `@playwright/test` como dependência de desenvolvimento e abrir o Chromium com `--disable-extensions-except=<pasta> --load-extension=<pasta>`.
- Servir `tests/engine/` e páginas novas de fixture com um servidor HTTP local, em duas portas para simular iframes de outra origem.
- Casos mínimos:
  - fixture do motor com 17/17;
  - primeira pintura escura, verificada com captura de tela no `domcontentloaded`;
  - site ignorado sem tema;
  - site já escuro intocado;
  - iframe de outra origem dentro de site ignorado sem flash;
  - popup aberto em `chrome-extension://<id>/popup.html` alterando um ajuste.
- No CI: `npx playwright install chromium` e rodar com `xvfb-run`. Extensões não carregam no modo headless antigo; usar `headless: false` com xvfb ou o novo headless.

**Pronto quando:** `npm run test:e2e` passa localmente e no CI.

---

## 3. 🟠 Correções por site (MELHORIAS 2.7)

**Por quê:** `lib/site-fixes.js` tem só o Google Docs/Sheets. Sites com canvas, editores de código ou layouts complexos ainda podem ficar com partes claras ou ilegíveis.

**Onde:** `lib/site-fixes.js` (regras sempre sob `:root:not([data-sdm-off])`).

**Como fazer:**
1. Visitar cada site com a extensão ligada e anotar os problemas: fundo claro remanescente, texto ilegível, imagem invertida por engano.
2. Escrever a menor regra que resolve o problema e conferir de novo no site real.
3. Para cada correção, adicionar um teste em `tests/` que garanta que ela só é aplicada no host certo (via `SDMSiteFixes.cssForHost`).

**Candidatos a verificar:** Gmail (corpo dos e-mails), Notion, Google Docs (área da página), Wikipedia, Stack Overflow, editores Monaco/CodeMirror (VS Code web, CodePen), Google Maps (não deve ser alterado).

**Pronto quando:** cada site da lista foi verificado e, quando necessário, corrigido. Sites sem problema também ficam registrados no comentário do arquivo.

---

## 4. 🟡 Lint de verdade no CI (MELHORIAS 7.2)

**Por quê:** `scripts/check.js` só pega erros de sintaxe. Variáveis não usadas, `await` esquecido e referências a globais inexistentes passam despercebidos.

**Onde:** `package.json`, `eslint.config.js` (novo) e `.github/workflows/ci.yml`.

**Como fazer:**
- ESLint com `@eslint/js` (recomendado) e `globals` (browser, webextensions, serviceworker; node para `tests/` e `scripts/`).
- `web-ext lint --source-dir dist/unpacked` para validar o pacote contra as regras de loja (opcional; é focado em Firefox, mas pega problemas do manifesto).
- Scripts `npm run lint` e passo correspondente no CI.

**Pronto quando:** `npm run lint` passa sem avisos no CI.

---

## 5. 🟢 Publicação automática na Chrome Web Store (MELHORIAS 7.2)

**Por quê:** hoje a tag gera o zip no GitHub Release, mas o envio para a loja é manual.

**Onde:** `.github/workflows/build.yml`.

**Como fazer:**
1. No Google Cloud, criar um cliente OAuth para a Chrome Web Store API e obter `client_id`, `client_secret` e `refresh_token`. Esta etapa é sua: as credenciais são da sua conta de desenvolvedor.
2. Guardar como segredos do repositório: `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, `CWS_REFRESH_TOKEN`, `CWS_EXTENSION_ID`.
3. Adicionar um passo com `npx chrome-webstore-upload-cli upload --source dist/smart-dark-mode-v*.zip --auto-publish` (ou sem `--auto-publish`, para revisar antes).

**Pronto quando:** criar a tag `vX.Y.Z` envia a nova versão para a loja.

---

## 6. 🟡 Limites conhecidos do motor

### 6.1 Estados `:hover` sem evento (MELHORIAS 2.2)
**Hoje:** o elemento é reanalisado quando o mouse ou o foco chega nele (`pointerover`, `focusin`, `pointerdown`).
**Escapa:** um estado que muda sem esses eventos, por exemplo uma lista que rola e coloca outro item sob o cursor parado, ou `:hover` em um elemento-irmão (`.a:hover + .b`).
**Como fazer:** varrer as folhas de estilo de mesma origem atrás de regras com `:hover`, `:focus-within` ou `:active` que definem `background`/`color`, e gerar as versões escurecidas com o mesmo seletor. Folhas de outra origem não podem ser lidas, então o caminho atual continua como reserva.
**Pronto quando:** uma fixture com `.a:hover + .b { background: #fff }` passa no item 2.

### 6.2 Ícones em `<img>` (MELHORIAS 2.1)
**Hoje:** só imagens de até 64 px são analisadas, baixadas pelo service worker.
**Escapa:** logos maiores que 64 px, endereços `blob:` (o service worker não acessa) e `<picture>` com fontes diferentes por tema.
**Como fazer:** para `blob:` e imagens de mesma origem, amostrar a imagem num canvas no próprio content script; avaliar subir o limite para logos (ex.: até 200 × 80 px) com uma checagem extra de proporção.

### 6.3 Iframe ignorado dentro de site ativo
**Hoje:** desde que os scripts passaram a ser registrados pelo service worker, um iframe cujo próprio domínio está na lista de ignorados não recebe o tema, mesmo dentro de um site ativo. Antes ele seguia a decisão do site principal.
**Decisão pendente:** manter assim ou voltar ao comportamento antigo. Voltar exige registrar o `content.js` em todos os frames e decidir pelo host do topo, o que reintroduz o custo de rodar em sites ignorados.

---

## 7. 🟡 Landing page desatualizada

**Por quê:** `docs/index.html` ainda mostra `v1.2.1` e não menciona os recursos novos.

**Onde:** `docs/index.html`, `docs/app.js`, `docs/styles.css`.

**Como fazer:** atualizar a versão (idealmente lida do `manifest.json` no build, para não esquecer de novo) e adicionar seções para modo leitura, agendamento/tema do sistema, atalho e sincronização. Linkar a [PRIVACY.md](PRIVACY.md).

**Pronto quando:** a página reflete a 1.3.0 e o `scripts/check.js` acusa quando a versão da landing page diverge da do manifesto.

---

## Ordem sugerida

1. Teste manual no Chrome (item 1): bloqueia a publicação da 1.3.0.
2. Corrigir o que o teste manual encontrar e publicar com `scripts/release.sh 1.3.0`.
3. Landing page (item 7).
4. Testes de ponta a ponta (item 2) e lint (item 4).
5. Correções por site (item 3), já cobertas pelos testes de ponta a ponta.
6. Limites do motor (item 6) e publicação automática (item 5).
