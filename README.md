<div align="center">

  <img src="icons/icon128.png" alt="Smart Dark Mode Logo" width="96" height="96" style="border-radius: 20px; box-shadow: 0 8px 24px rgba(99, 102, 241, 0.35);" />

  # Smart Dark Mode & Reader

  <p align="center">
    <strong>Motor inteligente de Dark Mode e leitor noturno adaptativo para Google Chrome (Manifest V3).</strong>
  </p>

  <p align="center">
    Preserva fotos e vídeos com cores naturais, elimina flashes brancos na pintura inicial e garante conformidade de contraste WCAG.
  </p>

  <p align="center">
    <a href="https://developer.chrome.com/docs/extensions/mv3/intro/"><img src="https://img.shields.io/badge/Manifest-V3-6366f1?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Manifest V3" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-10b981?style=for-the-badge" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Versão-1.3.0-8b5cf6?style=for-the-badge" alt="Version 1.3.0" />
    <img src="https://img.shields.io/badge/Dependências-Zero-06b6d4?style=for-the-badge" alt="Zero Dependencies" />
    <img src="https://img.shields.io/badge/Tamanho-<80KB-f59e0b?style=for-the-badge" alt="Lightweight" />
  </p>

  <p align="center">
    <a href="#-instalação-no-google-chrome">Instalação Rápida</a> •
    <a href="#-recursos-principais">Recursos</a> •
    <a href="#-como-usar">Como Usar</a> •
    <a href="#-build--empacotamento-automatizado">Build & Pacote</a> •
    <a href="#-contribuindo">Contribuir</a>
  </p>

  <br />

</div>

---

## 🌟 Visão Geral

A maioria das extensões de modo escuro tradicionais utiliza filtros globais agressivos (`invert(100%) hue-rotate(180deg)`), o que arruina fotografias, torna vídeos ilegíveis e quebra botões de interfaces modernas. Pior ainda: muitas delas causam um **flash of unstyled content (FOUC)** — um relance branco ofuscante antes de escurecer a tela.

O **Smart Dark Mode & Reader** resolve isso na raiz:
1. **Pintura imediata em `document_start`:** Folha de estilo base injetada antes da primeira pintura do navegador.
2. **Heurística de luminância WCAG:** Textos e fundos são calculados matematicamente para manter proporção de contraste mínima de 4.5:1.
3. **Mídias blindadas:** Fotos, vídeos, `<canvas>`, ilustrações SVG e `<iframe>` mantêm suas cores originais; só ícones escuros monocromáticos são clareados para continuarem visíveis.
4. **Isolamento e privacidade totais:** Zero dependências externas, zero telemetria e operação 100% local através da API `chrome.storage.local`.

---

## ✨ Recursos Principais

| Recurso | Descrição |
| :--- | :--- |
| ⚡ **Zero Flash de Branco** | Injeção no estágio `document_start` via Service Worker (`chrome.scripting.registerContentScripts`), eliminando o flash branco inicial. |
| 🖼️ **Preservação de Mídia** | Imagens, vídeos, gráficos canvas, SVGs e iframes são blindados contra inversão destrutiva de cores. |
| 👁️ **Contraste Dinâmico WCAG** | Algoritmo baseado na fórmula oficial da W3C de luminância relativa, garantindo alta legibilidade e descanso visual. |
| 🔮 **Shadow DOM & Web Components** | Interceptação em tempo real no protótipo nativo `Element.prototype.attachShadow` para atingir componentes modernos encapsulados. |
| 🎛️ **Controles Manuais em Tempo Real** | Ajuste fino de contraste (70%–130%), brilho (60%–110%) e filtro sépia (0%–40%) para ambientes com baixa iluminação. |
| 🚫 **Lista de Exclusão (Blacklist)** | Botão de 1 clique no popup para desativar a extensão em domínios específicos (ex: YouTube, GitHub Dark), com busca instantânea. |
| 🔄 **Suporte a SPAs e Mutações** | `MutationObserver` otimizado para acompanhar páginas que atualizam conteúdo dinamicamente sem recarregar. |
| 🖱️ **Estados interativos** | Fundos de `:hover`, `:focus` e `:active` são escurecidos antes da próxima pintura, sem lampejos brancos. |
| 🔣 **Ícones visíveis** | Ícones SVG e `<img>` pequenos pretos sobre fundo transparente são clareados; ilustrações coloridas ficam intactas. |
| 🌗 **Detecção de sites já escuros** | Sites com tema escuro próprio são deixados como estão (inclusive em SPAs), com opção de **forçar** o modo escuro. |
| 📖 **Modo leitura** | Extrai o texto principal da página e o exibe com tipografia confortável, temas claro, sépia e escuro e tamanho de fonte ajustável. |
| ⏰ **Agendamento e tema do sistema** | Aplica sempre, só quando o sistema está escuro ou num horário (ex.: 19h–7h). |
| ⌨️ **Atalho, menu de contexto e selo** | `Alt+Shift+D` liga/desliga no site atual; menu de contexto; selo `ON`/`AUTO` no ícone. |
| ☁️ **Sincronização e backup** | Preferências e sites ignorados sincronizam entre dispositivos; exportação/importação em JSON na página de opções. |
| 🖨️ **Impressão limpa** | Ao imprimir ou salvar em PDF a página volta às cores originais. |
| ♿ **Acessível** | Respeita `prefers-reduced-motion` e o modo de alto contraste do Windows; popup com rótulos para leitores de tela; interface em português e inglês. |
| 🪶 **Leve e econômico** | Sem frameworks externos; os scripts só rodam nos sites onde o tema se aplica. |

---

## 🚀 Instalação no Google Chrome

Como a extensão segue o padrão moderno **Manifest V3** e código limpo Vanilla JS, ela pode ser instalada diretamente no Chrome sem necessidade de etapas de compilação:

### Passo a Passo:

1. **Clone ou baixe o repositório:**
   ```bash
   git clone https://github.com/alvesdiego18/darksite.git
   ```

2. **Acesse as extensões do Chrome:**
   - Digite `chrome://extensions/` na barra de endereços do Google Chrome e pressione `Enter`.

3. **Ative o Modo do Desenvolvedor:**
   - No canto superior direito da página, marque a chave **Modo do desenvolvedor** (*Developer mode*).

4. **Carregue a extensão:**
   - Clique no botão **Carregar sem compactação** (*Load unpacked*) no canto superior esquerdo.
   - Selecione a pasta raiz deste repositório (`darksite`) ou a pasta gerada `dist/unpacked/`.

5. **Pronto para uso:**
   - A extensão será carregada imediatamente!
   - Clique no ícone de quebra-cabeça (Extensões) na barra de ferramentas do Chrome e fixe o **Smart Dark Mode** para acesso rápido.

---

## 💻 Como Usar

### 1. No popup (site atual)
- **Botão liga/desliga:** ativa ou desativa o modo escuro **neste site**. A linha de status mostra o que está acontecendo de fato (aplicado, site já escuro, aguardando horário…).
- **Forçar modo escuro:** aparece quando o site já tem tema escuro próprio e a extensão se retirou.
- **Não aplicar neste site:** coloca o domínio na lista de ignorados (o mesmo botão reativa).
- **Modo leitura:** abre o texto principal da página em uma visualização limpa (`Esc` fecha).
- **Ajustes manuais:** contraste, brilho, sépia, escurecer imagens e desfoque no carregamento. Valem só para o site aberto; **Restaurar padrão** volta aos valores gerais.
- **Aplicar em:** “Todos os sites” ou “Só nos sites que eu ativar”.

### 2. Na página de opções (“Mais opções”)
- **Quando aplicar:** sempre, seguindo o tema do sistema ou em um horário.
- **Padrões gerais**, sincronização entre dispositivos e o atalho de teclado configurado.
- **Sites com ajustes próprios** e **sites ignorados**, com remoção individual.
- **Backup:** exportar, importar ou restaurar todas as configurações.

### 3. Atalhos
- `Alt+Shift+D` liga/desliga no site atual (altere em `chrome://extensions/shortcuts`).
- Clique com o botão direito na página ou no ícone para “Ligar/desligar neste site” ou “Não aplicar neste site”.

---

## 📦 Build & Empacotamento Automatizado

O projeto inclui um script de automação [`build.sh`](build.sh) que valida os arquivos da extensão, cria a distribuição pronta para produção e compacta o arquivo `.zip` para envio à Chrome Web Store ou distribuição externa.

### O que o script de build faz:
1. **Validação Estrita:** Valida a sintaxe JSON do `manifest.json` e confere a integridade de todos os arquivos e ícones obrigatórios.
2. **Extração de Versão:** Detecta dinamicamente a versão atual definida no manifesto.
3. **Isolamento de Produção:** Limpa artefatos antigos e copia apenas os arquivos estritamente necessários para `dist/unpacked/`, removendo arquivos ocultos do sistema (`.DS_Store`, `Thumbs.db`).
4. **Compactação Otimizada:** Gera o pacote ZIP `dist/smart-dark-mode-v{VERSAO}.zip` (e link `dist/smart-dark-mode.zip`) sem arquivos desnecessários.
5. **Checksum de Integridade:** Gera automaticamente a soma de verificação SHA-256 (`dist/checksums.txt` e `dist/*.sha256`).

### Como executar localmente:

```bash
# 1. Dê permissão de execução (se necessário):
chmod +x build.sh

# 2. Execute o build:
./build.sh
```

#### Opções do script:
```bash
./build.sh --help       # Exibe ajuda com todas as opções disponíveis
./build.sh --clean      # Limpa o diretório dist/
./build.sh --no-zip     # Prepara apenas a pasta dist/unpacked/ sem gerar o ZIP
```

#### Estrutura gerada na pasta `dist/`:
```
dist/
├── unpacked/                     # Extensão descompactada pronta para o Chrome
│   ├── manifest.json
│   ├── background.js, content.js, main-world.js, reader.js
│   ├── popup.html, popup.js, options.html, options.js
│   ├── dark-theme.css, ui.css
│   ├── lib/  _locales/  icons/
│   └── LICENSE
├── smart-dark-mode-v1.3.0.zip     # Pacote pronto para Chrome Web Store / Release
├── smart-dark-mode.zip            # Cópia para referências diretas
├── smart-dark-mode-v1.3.0.zip.sha256
└── checksums.txt                  # Verificação de integridade SHA-256
```

---

## 📁 Estrutura de Pastas

```
darksite/
├── .github/workflows/
│   ├── ci.yml              # Checagens, testes e build em push/PR
│   └── build.yml           # Release ao criar uma tag v* (valida a versão)
├── manifest.json           # Manifesto Manifest V3
├── background.js           # Service worker: registro dos scripts, agenda, selo, menu, atalho, sync
├── content.js              # Motor adaptativo de cores (WCAG)
├── main-world.js           # Avisos do mundo da página: Shadow DOM, CSSOM e navegação de SPA
├── reader.js               # Modo leitura (injetado sob demanda)
├── dark-theme.css          # Folha base pintada antes da página
├── popup.html / popup.js   # Painel do site atual
├── options.html / options.js # Página de opções
├── ui.css                  # Estilos do popup e das opções
├── lib/
│   ├── settings.js         # Modelo de configurações, migração, agenda, importação
│   ├── color.js            # Matemática de cor
│   ├── site-fixes.js       # Correções por site
│   └── i18n.js             # Tradução da interface
├── _locales/{en,pt_BR}/    # Textos traduzidos
├── tests/                  # Testes (node --test) e fixtures do motor no navegador
├── scripts/
│   ├── check.js            # Checagens estáticas (sintaxe, manifesto, traduções, versão)
│   └── release.sh          # Atualiza a versão, testa, faz commit e cria a tag
├── build.sh                # Validação, empacotamento e ZIP
├── PRIVACY.md              # Política de privacidade
├── icons/                  # Ícones da extensão
└── docs/                   # Landing page
```

---

## 🧪 Testes

```bash
npm test               # testes unitários e do popup/service worker (node --test, sem dependências)
npm run check          # sintaxe, manifesto, traduções e arquivos referenciados
```

O motor de cores é testado num navegador real com a página `tests/engine/index.html`: sirva a pasta do projeto (por exemplo `python3 -m http.server`) e abra `http://localhost:8000/tests/engine/index.html`. O resultado aparece no topo da página.

---

## 🛠️ Tecnologias Utilizadas

- **JavaScript (ES2022+ Vanilla):** Zero dependências externas, alto desempenho e compatibilidade nativa com o motor V8 do Google Chrome.
- **CSS3 Moderno:** Variáveis CSS (`custom properties`), transições fluidas e cálculo de cores adaptativo.
- **Chrome Extension API (Manifest V3):** `storage`, `scripting`, `alarms`, `contextMenus`, `commands`, `i18n`.
- **Privacidade:** nenhum dado sai do navegador — veja [PRIVACY.md](PRIVACY.md).

---

## 🤝 Contribuindo

Contribuições são muito bem-vindas! Se você deseja propor uma melhoria, corrigir um bug em um site específico ou otimizar regras de contraste:

1. Leia nosso guia em [CONTRIBUTING.md](CONTRIBUTING.md).
2. Faça um fork do projeto.
3. Crie sua branch (`git checkout -b feature/minha-melhoria`).
4. Envie seus commits (`git commit -m 'feat: adiciona suporte especial ao site X'`).
5. Faça o push para a branch (`git push origin feature/minha-melhoria`).
6. Abra um **Pull Request**.

---

## 📄 Licença

Este projeto está sob a licença **MIT**. Consulte o arquivo [LICENSE](LICENSE) para obter mais informações.

---

<div align="center">
  <sub>Criado com dedicação por <strong>Diego Alves</strong> • Feito para noites produtivas e olhos saudáveis. 🌙</sub>
</div>
