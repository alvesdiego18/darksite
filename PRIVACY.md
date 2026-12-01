# Política de privacidade — Smart Dark Mode & Reader

Última atualização: 1 de dezembro de 2026.

**Resumo: a extensão não coleta, não envia e não vende nenhum dado.**

## O que a extensão acessa

- **Conteúdo das páginas que você visita**, para calcular e aplicar as cores do modo escuro e, quando você pede, montar o modo leitura. Esse processamento acontece inteiramente no seu navegador.
- **Ícones pequenos das páginas** (imagens de até 64 px): o service worker da extensão baixa a mesma imagem que a página já exibe, apenas para saber se ela é um ícone escuro que precisa ser clareado. A imagem não é guardada nem enviada a lugar nenhum.

## O que a extensão guarda

- Suas preferências (contraste, brilho, sépia, horário, etc.), a lista de sites ignorados e os ajustes por site, em `chrome.storage.local`, no seu computador.
- Se a opção **Sincronizar entre dispositivos** estiver ligada (padrão), as preferências gerais e a lista de sites ignorados também são guardadas em `chrome.storage.sync`, que o próprio navegador sincroniza com a sua conta. Os ajustes por site não são sincronizados. Desligue a opção na página de opções para manter tudo só neste dispositivo.

## O que a extensão não faz

- Não usa analytics, telemetria, cookies de rastreamento ou servidores próprios.
- Não lê formulários, senhas, histórico ou favoritos.
- Não compartilha dados com terceiros.

## Permissões

| Permissão | Uso |
| :--- | :--- |
| Acesso a todos os sites | Aplicar o tema em qualquer site e baixar ícones pequenos para a detecção acima. |
| `storage` | Guardar suas preferências. |
| `scripting` | Pintar o tema antes da página aparecer e abrir o modo leitura. |
| `alarms` | Ligar e desligar no horário programado. |
| `contextMenus` | Itens do menu de contexto. |

Dúvidas: abra uma issue em https://github.com/alvesdiego18/darksite.
