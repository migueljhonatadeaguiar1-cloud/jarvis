# Guia passo a passo: instalar e usar o JARVIS NODE com ESP32

Este roteiro presume que você usa **Windows 11** e uma placa ESP32 comum do tipo **ESP32 Dev Module / ESP32-WROOM-32**. O firmware incluído está configurado para essa família de placa. Se sua placa for ESP32-C3, ESP32-S3 ou outro modelo, não grave ainda: o perfil de placa pode precisar de ajuste.

O ESP32 não roda o modelo de IA. Ele cria uma rede Wi-Fi para o telefone e faz a ponte com o JARVIS CORE no computador. Não é necessário soldar fios: basta um cabo USB que transmita dados.

## 1. Baixe os arquivos do JARVIS

Baixe o ZIP atualizado do projeto e extraia-o diretamente em `C:\`. O ZIP criará a pasta `C:\jarvis`. O pacote não contém `.env` nem `secrets.h`. Não apague sua instalação antiga; se for atualizar uma pasta existente, faça cópias de segurança desses dois arquivos locais antes de substituir os fontes.

Crie o arquivo local `secrets.h` copiando o modelo `secrets.example.h` que vem no projeto. O arquivo `secrets.h` é ignorado pelo Git e não é incluído no lançamento; preencha-o somente no seu computador antes de compilar.

```text
C:\jarvis\jarvis-node\esp32\secrets.h
```

Essa pasta deve conter lado a lado `esp32.ino`, `platformio.ini`, `secrets.example.h`, o `secrets.h` local que você acabou de criar e a pasta `data`.

Abra `secrets.h` no Bloco de Notas. Preencha os campos com os dados da sua própria instalação antes de gravar a placa:

1. Em `JARVIS_AP_PASSWORD`, escolha uma senha própria com pelo menos 8 caracteres. Ela será a senha da rede criada pelo ESP32, chamada `JARVIS_NODE`. Não reutilize a senha do roteador.
2. Gere um token aleatório no PowerShell depois de instalar Node.js, usando:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

3. Copie o token gerado para `JARVIS_NODE_TOKEN` em `secrets.h`. Guarde-o: o mesmo token será configurado localmente no `.env` do JARVIS no computador. Não o envie a ninguém nem o publique.

Os valores `JARVIS_STA_SSID` e `JARVIS_STA_PASSWORD` correspondem ao roteador doméstico. O ESP32 clássico usado neste projeto conecta-se a Wi-Fi de **2,4 GHz**, não a uma rede exclusivamente 5 GHz [5]. Se o roteador usa um único nome para 2,4 e 5 GHz, geralmente pode funcionar; se não conectar, habilite uma rede 2,4 GHz no roteador.

## 2. Instale os programas no Windows

### Node.js para o JARVIS no computador

Instale o **Node.js LTS** pelo instalador `.msi` da página oficial [4]. O projeto exige Node.js 20 ou superior; use a versão LTS oferecida pelo site. Depois da instalação, feche e abra novamente o PowerShell e confirme:

```powershell
node --version
npm --version
```

### Arduino IDE para gravar o ESP32

Baixe e instale o **Arduino IDE 2** pela página oficial [1]. Em seguida, abra o IDE e adicione o pacote de placas da Espressif:

1. Abra **File > Preferences** (ou **Arquivo > Preferências**).
2. Em **Additional boards manager URLs**, adicione a URL estável abaixo:

```text
https://espressif.github.io/arduino-esp32/package_esp32_index.json
```

3. Abra o **Boards Manager**, procure `esp32` e instale o pacote publicado por **Espressif Systems**. Essas são as instruções oficiais da Espressif [2].
4. Abra o **Library Manager** e instale `WebSockets` por Markus Sattler e `ArduinoJson` versão 7. `WiFi`, `WebServer` e `LittleFS` vêm com o pacote de placas ESP32; não os instale como bibliotecas separadas.

### Ferramenta para enviar os arquivos da interface (LittleFS)

Além do firmware, é preciso enviar quatro arquivos web do diretório `esp32/data` para o sistema de arquivos LittleFS do ESP32. Para isso, instale o plugin LittleFS para Arduino IDE 2 [3]:

1. Baixe o arquivo `.vsix` mais recente na página de [releases do plugin](https://github.com/earlephilhower/arduino-littlefs-upload/releases/latest).
2. Feche o Arduino IDE.
3. No Explorador de Arquivos, abra `%USERPROFILE%\.arduinoIDE\plugins`. Se a pasta `plugins` não existir, crie-a.
4. Copie o `.vsix` para essa pasta e abra novamente o Arduino IDE.

O plugin é compatível com Arduino IDE 2.2.1 ou superior. Para enviar arquivos, abra a paleta com **Ctrl+Shift+P** e escolha **Upload LittleFS to Pico/ESP8266/ESP32** [3].

## 3. Grave o firmware e a interface no ESP32

1. Conecte o ESP32 ao computador com um cabo USB de dados. Cabo que só carrega não funciona.
2. No Arduino IDE, use **File > Open** e abra:

```text
C:\jarvis\jarvis-node\esp32\esp32.ino
```

3. Em **Tools > Board**, selecione **ESP32 Dev Module**. Em **Tools > Port**, selecione a porta `COM` que apareceu quando conectou a placa. Se não aparecer nenhuma porta, teste outro cabo USB e, se necessário, instale o driver USB indicado pelo fabricante da sua placa.
4. Escolha uma tabela de partições que inclua uma partição de sistema de arquivos, como **Default 4MB with spiffs**. Não escolha uma opção “No OTA / No SPIFFS” ou equivalente sem sistema de arquivos.
5. Primeiro envie a interface: pressione **Ctrl+Shift+P**, escolha **Upload LittleFS to Pico/ESP8266/ESP32** e aguarde a conclusão. Isso envia `data/index.html`, `data/app.js`, `data/styles.css` e `data/web-app-commands.js`.
6. Depois grave o firmware: clique no botão **Upload** (seta para a direita). Se aparecer “Connecting…” e não avançar, mantenha pressionado o botão **BOOT** da placa durante o início da gravação e solte quando começar a transferir.
7. Abra o **Serial Monitor**, selecione **115200 baud** e pressione **EN/RESET** na placa. Aguarde a tentativa de conexão. Quando ela entrar no roteador, o monitor mostrará `ESP32_STA_IP=` seguido de um endereço IP. Anote esse endereço.

Se o monitor disser que a STA está offline, verifique o nome e a senha do roteador em `secrets.h`, confirme que a rede 2,4 GHz está ativa e reinicie a placa.

## 4. Configure o JARVIS CORE no PC

O ESP32 precisa do JARVIS CORE ligado no mesmo computador. O PC deve continuar conectado ao roteador doméstico; não conecte o PC à rede `JARVIS_NODE`.

1. Abra o PowerShell e entre na pasta extraída do projeto. Por exemplo:

```powershell
cd C:\jarvis
```

2. Instale as dependências uma vez:

```powershell
npm install
```

3. Se ainda não existir um arquivo `.env`, crie-o a partir do exemplo:

```powershell
Copy-Item .env.example .env
```

Se você já tinha `.env`, **não o substitua**: abra-o e acrescente ou atualize somente estas duas linhas:

```text
JARVIS_NODE_WS_URL=ws://IP_DO_ESP32:81/
JARVIS_NODE_TOKEN=<TOKEN_ALEATORIO_DE_PELO_MENOS_32_CARACTERES>
```

Troque `IP_DO_ESP32` pelo endereço anotado no Serial Monitor. O token precisa ser exatamente igual ao valor de `JARVIS_NODE_TOKEN` no `secrets.h` local. Não coloque a senha do roteador nessas linhas.

4. Inicie o JARVIS:

```powershell
.\Start-JARVIS.ps1
```

Deixe essa janela aberta. O script deve iniciar o servidor e abrir `http://127.0.0.1:3000`. No terminal, procure a mensagem `JARVIS NODE bridge: online`. Se o Firewall do Windows perguntar, permita o Node.js somente em redes privadas/domésticas; não crie redirecionamento de portas no roteador.

O JARVIS também precisa de um provedor de conversa configurado nas **Configurações** — Hermes CLI, Ollama local ou NVIDIA NIM. A ponte ESP32 não substitui esse provedor. Se ainda não configurou o Hermes CLI, siga a seção 5 antes de testar conversas.

## 5. Configure Hermes CLI, NVIDIA, Gmail e Agenda

O código do JARVIS inclui Hermes CLI, NVIDIA NIM e OAuth Google para Gmail/Agenda. Porém, na cópia de projeto que preparei, **não existe `.env` nem credenciais das suas contas**. Não consigo confirmar a configuração existente no seu Windows. Nenhuma chave foi inventada nem adicionada ao ZIP.

### Hermes CLI (opção recomendada para este JARVIS)

Se o Hermes ainda não estiver instalado no computador, abra o PowerShell e execute o instalador oficial para Windows [6]:

```powershell
iex (irm https://hermes-agent.nousresearch.com/install.ps1)
```

Feche e abra novamente o PowerShell e confira `hermes --version`. Depois configure **seu próprio provedor e modelo** no Hermes:

```powershell
hermes setup
hermes model
```

Siga as telas oficiais do Hermes para escolher o provedor/modelo e colocar a chave solicitada **na configuração do Hermes**. Essa chave não precisa ser colocada no JARVIS nem enviada nesta conversa. Algumas escolhas usam serviço cloud e podem ter custos conforme a conta/provedor.

Inicie o JARVIS, abra **Configurações → Provedor de IA**, selecione **Hermes CLI (local)** e clique em **TESTAR HERMES CLI (WEB-ONLY)**. Não preencha `API_SERVER_KEY`: ela só é necessária para testar um gateway Hermes separado. Em instalações padrão, o JARVIS encontra `hermes` pelo PATH; se não encontrar, abra um novo PowerShell ou configure `HERMES_CLI_PATH` no `.env` com o caminho do executável.

Neste modo, o JARVIS lê do Hermes somente os nomes de provedor e modelo (`model.provider` e `model.default`), nunca a chave. Em seguida, chama `hermes chat` em uma única resposta com `--safe-mode`, que desativa MCPs, plugins, hooks, perfil/configuração e regras injetadas; usa apenas o conjunto web de pesquisa/leitura. Provedores customizados que exigem enviar URL/chave como argumentos são recusados; selecione um provedor nativo oferecido pelo Hermes. O Hermes **não** recebe ferramentas de terminal, arquivos, navegação automatizada, teclado, mouse ou controle geral do PC por esta integração. Ações locais continuam sendo as ações estruturadas do JARVIS e precisam de aprovação no telefone e no PC. Portanto, isso não é controle irrestrito do computador.

### NVIDIA NIM (alternativa)

No JARVIS, selecione **NVIDIA NIM**, cole sua própria API key no campo protegido e salve. O modelo padrão já está no projeto. Sem uma chave sua, o provedor não autentica. Não envie a chave nesta conversa.

### Gmail e Google Agenda

Exigem um projeto seu no Google Cloud, as APIs Gmail e Calendar habilitadas e credenciais OAuth do tipo **Web application**. Cadastre o URI de redirecionamento `http://127.0.0.1:3000/oauth/google/callback`. Depois, em **Configurações**, informe o Client ID e Client Secret e clique em **CONECTAR CONTA GOOGLE** para entrar e consentir no próprio Google. Gmail fica em leitura; Agenda permite consultar e gerenciar eventos conforme os escopos do app.

Para cada consulta privada, o JARVIS pede confirmação. Após autorização, os dados necessários podem ser enviados ao provedor/modelo escolhido dentro do Hermes (ou ao provedor ativo no JARVIS) para formular a resposta. Se esse modelo for cloud, o conteúdo sai do PC e é processado pelo serviço do provedor. A consulta não faz fallback para outro provedor. Não autorize se não concordar com esse envio; mantenha as chaves somente nas telas locais de configuração.

## 6. Conecte o telefone e faça o primeiro teste

1. No telefone, conecte-se à rede Wi-Fi **JARVIS_NODE** e informe a senha que você definiu em `JARVIS_AP_PASSWORD`. O telefone pode avisar que essa rede não tem internet; escolha permanecer conectado. Essa rede serve para falar com o ESP32.
2. Ainda no telefone, abra o navegador e acesse `http://192.168.4.1`.
3. Mantenha aberta a página do JARVIS no PC (`http://127.0.0.1:3000`) e a página NODE no telefone.
4. No telefone, teste uma ação simples, como **“abra o Chrome”**. Confirme no telefone e depois aprove o mesmo pedido no painel do PC. O Chrome só deve abrir depois das duas aprovações.
5. Para uma pesquisa, diga ou digite **“pesquise [termo] no Chrome”**. O termo será mostrado para aprovação antes de abrir a busca. O JARVIS inicia a pesquisa, mas não verifica automaticamente os resultados da página.

O JARVIS NODE não dá controle irrestrito de mouse, teclado ou terminal ao agente. As ações disponíveis são limitadas e pedem autorização no telefone e no PC. O ESP32 é uma ponte de rede e interface; o processamento da IA continua no computador ou no provedor que você configurar.

## Se algo não funcionar

Se a página `192.168.4.1` não abrir, confirme que o telefone continua conectado a `JARVIS_NODE`, reenvie os arquivos LittleFS e reinicie a placa. Se o JARVIS mostrar a bridge desconectada, confira se o PC e o ESP32 estão no mesmo roteador, se o IP em `JARVIS_NODE_WS_URL` está correto e se o token coincide nos dois arquivos. A rede do roteador não deve usar a mesma sub-rede `192.168.4.0/24` reservada pelo projeto para o Access Point do ESP32.

Não exponha as portas do JARVIS ou do ESP32 à internet, não encaminhe a porta 81 no roteador e mantenha `secrets.h` e `.env` fora do Git e de qualquer ZIP compartilhado. A bridge usa WebSocket sem TLS e deve ficar somente na sua rede doméstica confiável. Como a senha do roteador foi compartilhada na conversa, considere trocá-la se outras pessoas puderem acessar esse histórico.

## Referências

[1]: https://www.arduino.cc/en/software "Downloads oficiais do Arduino IDE"
[2]: https://docs.espressif.com/projects/arduino-esp32/en/latest/installing.html "Instalação oficial do Arduino-ESP32"
[3]: https://github.com/earlephilhower/arduino-littlefs-upload "Plugin LittleFS para Arduino IDE 2"
[4]: https://nodejs.org/en/download "Downloads oficiais do Node.js"
[5]: https://documentation.espressif.com/esp32_datasheet_en.pdf "Datasheet oficial da série ESP32"
[6]: https://hermes-agent.nousresearch.com/docs/getting-started/installation "Instalação oficial do Hermes Agent CLI"
[7]: https://hermes-agent.nousresearch.com/docs/reference/cli-commands "Referência oficial de comandos Hermes CLI"
[8]: https://hermes-agent.nousresearch.com/docs/reference/toolsets-reference "Referência oficial de toolsets do Hermes"
