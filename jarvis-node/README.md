# JARVIS NODE — implementação experimental

Este diretório acrescenta um painel móvel leve e firmware AP+STA ao JARVIS existente. O backend desktop continua sendo o núcleo principal e permanece vinculado a `127.0.0.1`; o ESP32 mantém uma conexão WebSocket de saída autenticada para encaminhar solicitações entre o painel e o JARVIS CORE.

## Arquitetura

```mermaid
flowchart TD
  P[Celular conectado ao AP JARVIS_NODE] -->|HTTP :80 / 192.168.4.1| E[ESP32: página em LittleFS]
  P -->|WebSocket :81 / sem token no navegador| E
  E -->|WebSocket de retorno, autenticado por token| R[Roteador doméstico]
  R --> C[PC na mesma LAN: cliente Node ws]
  C -->|invoca funções internas| J[JARVIS CORE em 127.0.0.1:3000]
  J --> C --> E --> P
```

O celular e o ESP32 usam a rede `JARVIS_NODE`. O ESP32 conecta-se simultaneamente ao roteador como STA; o PC permanece conectado ao mesmo roteador. No monitor serial, o ESP32 informa `ESP32_STA_IP`. O PC conecta-se ao endereço STA do ESP32 pela rede doméstica; o painel do celular fala apenas com o ESP32 em `192.168.4.1`. A rede do roteador não deve usar a sub-rede `192.168.4.0/24`, reservada aqui para o AP. A API HTTP existente do JARVIS não é aberta à LAN nem à internet.

A segurança pressupõe uma rede doméstica confiável. O servidor WebSocket do ESP32 escuta em suas interfaces AP e STA. O CORE autentica-se com prova HMAC-SHA256 de um nonce aleatório; o token compartilhado não é enviado em claro. Clientes classificados como telefone só são aceitos na sub-rede AP. Proteja a senha do AP e o token. A ligação usa `ws://`, não TLS; HMAC autentica o CORE, mas não cifra mensagens. Não encaminhe a porta 81 no roteador e não use em uma rede doméstica não confiável. A senha WPA2 e o token são segredos distintos.

## Arquivos desta etapa

**Criados:**

- `esp32/esp32.ino`: Access Point, conexão STA, arquivos estáticos LittleFS e relay WebSocket autenticado.
- `esp32/secrets.example.h`: modelo sem credenciais reais; copie para `secrets.h` somente localmente.
- `core/approval-manager.js`: fila de consentimentos desktop e política que exige voto no telefone e no PC.
- `esp32/platformio.ini`: configuração opcional de build e upload para uma ESP32 comum.
- `esp32/data/index.html`, `styles.css`, `app.js`, `web-app-commands.js`: interface móvel, estados, envio de texto, tentativa de reconhecimento de voz do navegador, tom de inicialização, voz por `speechSynthesis` no celular e parser de comandos Claude/Manus.
- `../public/web-app-commands.js`: allowlist compartilhada e testável das URLs fixas do Claude e do Manus.
- `core/bridge-client.js`: reconexão com backoff, autenticação com token, validação de mensagens, limite de payload, timeout tratado no firmware e allowlist de ações.
- `core/bridge-client.test.js`: testes unitários de bloqueio de dados privados e validação de configuração.
- `core/ollama.test.js`: testes do endpoint local, descoberta de modelos, chat Ollama e bloqueio de fallback em consultas com dados privados.
- `core/web-app-commands.test.js`: testes dos comandos, destinos fixos Claude/Manus e rejeição de menções ambíguas.
- `core/wifi-credentials.js`: consulta local, somente Windows, de um perfil salvo com `netsh`; sem shell, sem logging do resultado e sem inclusão na bridge NODE.
- `core/wifi-credentials.test.js`: validação do nome do perfil e garantia de que o módulo não executa fora do Windows.
- `README.md`: esta arquitetura e instruções.

**Modificados:**

- `../server.js`: inicializa o cliente de bridge de forma opt-in quando `JARVIS_NODE_WS_URL` estiver configurado. O servidor continua em `127.0.0.1`. Acrescenta ações estruturadas do Chrome para busca e para os destinos fixos `https://claude.ai/new` e `https://manus.im/app/`.
- `../public/app.js`: reconhece pedido de credencial apenas na interface desktop, pede SSID e confirmação antes da consulta e mostra a senha sem falar nem persistir a resposta.
- `../server.js`: adiciona `POST /api/wifi/credential`, protegido pelo controle de localhost e que exige `confirmed: true`.
- `../.env.example`: documenta as duas variáveis de ambiente da bridge.
- `../package.json` e `../package-lock.json`: adiciona a dependência `ws` para o cliente WebSocket no PC.

O core encaminha conversa livre ao caminho seguro `mobileAssistant`, que usa somente provedores de IA sem ferramentas; não pode acionar toolsets configurados no Hermes. Se Ollama estiver selecionado, o modelo executa no PC e o texto não precisa sair para um provedor cloud; se estiver selecionado um provedor cloud, a conversa segue para esse serviço. Sem provedor de chat, o painel ainda pode usar ações locais estruturadas `open_app`, `open_folder`, `browser_search` e `open_web_app`. Esta última ação aceita somente os IDs Claude e Manus, resolve URLs fixas no backend e exige aprovação no telefone e no PC. Não há shell livre, navegação para URL arbitrária, rota de administração, alteração de configurações ou função de recuperação Wi-Fi na bridge. Consultas a Gmail e Agenda também são bloqueadas no NODE para preservar as confirmações por ação existentes no desktop.

## Configuração

1. Use uma ESP32 comum compatível com LittleFS. No Arduino IDE, instale o pacote de placas ESP32 (Espressif), a biblioteca `WebSockets` (Markus Sattler) e `ArduinoJson` 7.
2. Copie `esp32/secrets.example.h` para `esp32/secrets.h` e configure os valores somente nesse arquivo local. Defina `JARVIS_STA_SSID` e `JARVIS_STA_PASSWORD` para o roteador; escolha também uma senha WPA2 própria para `JARVIS_AP_PASSWORD` (mínimo 8 caracteres) e um token aleatório de 32 ou mais caracteres para `JARVIS_NODE_TOKEN`. O token precisa ser igual ao `JARVIS_NODE_TOKEN` do `.env` no PC; gere-o, por exemplo, com `python -c "import secrets; print(secrets.token_urlsafe(32))"`. `secrets.h` é ignorado pelo Git e deve ficar fora de commits e ZIPs.
3. Envie o conteúdo de `esp32/data` para a partição LittleFS e grave `esp32.ino`. No Arduino IDE, use a ferramenta de upload LittleFS compatível com a versão instalada. Alternativamente, com PlatformIO instalado, abra `jarvis-node/esp32` e execute `pio run`, `pio run -t uploadfs` e `pio run -t upload`. O arquivo de segredos local precisa estar ao lado de `esp32.ino`; confirme que a partição selecionada tem espaço para os quatro arquivos web. O PlatformIO usa `src/esp32.ino` como symlink do sketch; no Windows, preserve symlinks ao extrair/obter os arquivos ou use Arduino IDE se não tiver suporte a symlink habilitado.
4. Abra o Serial Monitor em 115200 baud. Quando conectar ao roteador, copie `ESP32_STA_IP`.
5. No `.env` do JARVIS CORE, defina `JARVIS_NODE_WS_URL=ws://<ESP32_STA_IP>:81/` e o mesmo `JARVIS_NODE_TOKEN`. Por exemplo: `ws://192.168.1.50:81/`. Confirme que o PC e a interface STA do ESP32 estão na mesma LAN e que o firewall do Windows permite conexões locais de saída do Node.js. Não crie encaminhamento de porta no roteador.
6. Instale a dependência no diretório do projeto com `npm install` e inicie o JARVIS com o procedimento normal (`Start-JARVIS.ps1`). O log deve indicar `JARVIS NODE bridge: online`, sem imprimir o token.
7. Conecte o telefone a `JARVIS_NODE`, mantenha-se nessa rede mesmo que o sistema avise que não há internet e abra `http://192.168.4.1`.

## Áudio e microfone

O tom de inicialização começa somente após tocar em **INICIAR JARVIS**. A voz de saída usa a síntese do próprio navegador, quando disponível, e sai pelo telefone. O ESP32 não reproduz áudio. O reconhecimento de voz depende de suporte do navegador e de permissões; em alguns navegadores a Web Speech API pode encaminhar áudio a um serviço do fornecedor. Se isso não for aceitável ou não funcionar em `http://192.168.4.1`, use o campo de texto. A interface continua utilizável sem reconhecimento de voz.

## Credenciais Wi-Fi

A cópia clonada de `wifi-credential-recovery` contém apenas README e licença, não a implementação Python. O README descreve um executável PyArmor opaco; esse binário não foi baixado, executado nem integrado. Assim, `wifi-credentials.js` é uma implementação local nova, baseada somente nos comandos `netsh` que o README documenta, não uma reutilização do código original. Ela lê apenas perfis já armazenados no Windows e nunca é chamada pela bridge. Na interface desktop, o JARVIS pede o nome exato do SSID e depois uma confirmação explícita; só então revela o resultado na tela. A senha não é falada, registrada em logs ou salva no histórico do chat. Essa implementação requer validação em Windows, que não estava disponível neste ambiente.

## Checklist de validação no equipamento

- ESP32: gravar firmware e imagem LittleFS; conferir que `JARVIS_NODE` aparece; conectar o celular; abrir `http://192.168.4.1` e carregar HTML/CSS/JS.
- Rede/core: conferir `ESP32_STA_IP`; manter PC e ESP32 STA na mesma LAN; confirmar log bridge `online`; enviar `abra o Chrome`, `abra o Claude` e `abra o Manus`; verificar as duas aprovações, abertura no PC, resposta no telefone, fala pelo alto-falante móvel e reconexão após reiniciar o roteador.
- Áudio/voz: tocar em **INICIAR JARVIS** e verificar efeito curto e saudação; testar fala se Web Speech API/permissão estiver disponível; confirmar que texto funciona quando microfone/voz falha.
- Segurança: conferir que token AP e NODE são diferentes; conferir prova HMAC no pareamento; testar token errado; não criar redirecionamento de porta; confirmar que pedido de senha Wi-Fi no celular é recusado e que leitura local só aparece na interface desktop após confirmação.
- Wi-Fi local: no Windows, testar perfil salvo existente, SSID inexistente, cancelamento da confirmação e perfil sem chave; conferir que não houve fala, persistência em histórico ou registro da senha.

## Testes e limites desta entrega

Validações executadas nesta revisão: `npm run check`; 35 testes automatizados aprovados com `npm test`, incluindo o canal SSE HTTP real, a bridge WebSocket autenticada, comandos e destinos fixos Claude/Manus, bloqueio de fallback para dados privados e argumentos Hermes CLI restritos; compilação PlatformIO do firmware ESP32 e geração da imagem LittleFS concluídas em revisão anterior. Não havia placa ESP32 ou computador Windows físico conectado: gravação, associação real AP+STA, permissões/firewall do Windows, abertura efetiva do Chrome e consulta WLAN permanecem pendentes. Não exponha esta versão fora da LAN.

## Aprovação dupla para ações no computador

A bridge agora encaminha solicitações de consentimento nos dois sentidos. Uma ação pedida no celular mostra uma confirmação no próprio celular e, em seguida, uma confirmação no painel desktop do JARVIS. Uma ação iniciada no painel desktop solicita primeiro aprovação ao celular pela ponte ESP32 e depois mostra o pedido no PC. As ações expiram e são canceladas quando algum lado recusa, desconecta ou não responde; não há execução em caso de falha de canal.

Ações de navegador disponíveis: `browser_search` abre o Chrome com uma URL fixa de pesquisa Google; `open_web_app` aceita somente `claude` (`https://claude.ai/new`) e `manus` (`https://manus.im/app/`). O backend escolhe o destino pelo ID allowlisted e ignora URLs enviadas pelo cliente. Abrir aplicativos, pastas e esses sites exige aprovação no telefone e no PC. Não há shell irrestrito nem automação livre de mouse/teclado; o Chrome é aberto com a página solicitada, mas o conteúdo carregado não é inspecionado automaticamente. Para ativar as mudanças, mantenha as duas interfaces abertas, atualize o firmware ESP32 e envie novamente os quatro arquivos LittleFS.

O Hermes CLI agora pode responder pelo provedor/modelo configurado no próprio Hermes. O JARVIS lê somente `model.provider` e `model.default` (nunca a chave) e chama o CLI em `--safe-mode`, one-shot, com toolset web. O safe-mode desativa MCPs, plugins, hooks, configuração/regra de usuário; esse caminho não expõe terminal, arquivos, navegador automatizado, teclado/mouse ou computer-use. Ações locais continuam sendo encaminhadas pelas ações estruturadas do JARVIS e exigem as duas aprovações. O dispositivo físico não foi conectado nesta sessão, então o novo protocolo de aprovação ainda precisa ser validado no ESP32 real.
