# Atualização: JARVIS 24h + aprovação só no celular

## Passo a passo
1. Substitua os arquivos do projeto (mantenha seu `.env` e seu `jarvis-node/esp32/secrets.h`).
2. **ESP32** (Arduino IDE): confira o `secrets.h` (o firmware agora lê as credenciais só dele — antes estavam copiadas dentro do `.ino`),
   envie o LittleFS (Ctrl+Shift+P → Upload LittleFS) e depois o firmware (Upload).
3. **PC** (PowerShell, uma única vez): `cd C:\jarvis` e `.\Install-JARVIS-Autostart.ps1 -KeepAwake`
   A partir daí o CORE sobe sozinho ao entrar no Windows, sem janela, e reinicia se cair. Log: `%LOCALAPPDATA%\JARVIS\logs\core.log`.
   Para remover: `.\Install-JARVIS-Autostart.ps1 -Remove`.
4. **Celular**: abra `http://10.0.0.58` (porta 80; a 81 é só o WebSocket). Informe o token uma vez; ele fica salvo.

## LED azul (GPIO2)
- Aceso fixo: PC (CORE) **e** celular conectados.
- Piscando devagar: só um dos dois.
- Apagado: nenhum.

## Aprovação
Ação pedida pelo celular = um toque em AUTORIZAR no celular. Não precisa mais de painel aberto no PC.
Para voltar ao modo antigo (celular + PC): `JARVIS_REQUIRE_DESKTOP_APPROVAL=1` no `.env`.

## Correções adicionais (Hermes, VS Code, Spotify)
- **Hermes:** o JARVIS lia o modelo com um tempo de 6 s e sem memória; qualquer lentidão gerava "Não consegui ler o provedor/modelo…". Agora o limite é 25 s, o último perfil válido fica em cache por 10 min e a mensagem de erro mostra o motivo e o caminho do `hermes.exe`.
  Para eliminar a consulta de vez, defina no `.env`: `HERMES_PROVIDER=...` e `HERMES_MODEL=...` (os mesmos de `hermes model`). Se o hermes não estiver no PATH do Windows: `HERMES_CLI_PATH=C:\caminho\hermes.exe`.
- **VS Code:** o `code` do Windows é um `.cmd`, que o Node não executa. Agora o JARVIS localiza o `Code.exe`.
- **Spotify:** "abrir o Spotify" e "tocar <música>" agora são comandos locais no celular (não vão mais para o Hermes). O Spotify abre a busca da música; iniciar a reprodução sozinho exigiria a API oficial do Spotify.
- Outros apps: Excel, PowerPoint, Edge e qualquer app cadastrado em Configurações.

## Menu de configurações no celular (⚙)
Toque no ⚙ no topo do site do celular. Tudo é salvo **no PC** (`%LOCALAPPDATA%\JARVIS\launcher.json` e `apps.json`), não no celular.
- **Spotify:** caminho do `Spotify.exe` (ou "usar automático").
- **Músicas:** nome + link do Spotify (música, álbum, playlist, artista). Diga "toque <nome>".
- **Sites:** nome + endereço. Diga "abra <nome>".
- **Aplicativos:** nome + caminho do `.exe`. Diga "abra <nome>". O celular pede confirmação ao adicionar.
Só é necessário enviar o LittleFS de novo (a pasta `esp32/data` mudou); o firmware não mudou.

## Correção importante
- O `server.js` do pacote anterior tinha um trecho duplicado por erro meu, e a cópia antiga (sem a correção do VS Code) acabava valendo. Corrigido neste pacote.
- A ponte bloqueava `spotify_play`/`spotify_stop` vindos do celular. Agora são permitidos (junto com `open_site`).

## Se o menu ⚙ "não salva"
1. **Reinicie o CORE** depois de copiar arquivos novos: `.\Restart-JARVIS.ps1`. O Node só lê o código ao iniciar; a tarefa em segundo plano continua rodando a versão antiga até ser reiniciada (o instalador não reinicia uma tarefa já ativa).
2. Abra o ⚙: a linha cinza mostra a versão do CORE (`0.3-config`) e o arquivo onde tudo é gravado. Se aparecer outra coisa, ou um aviso "CORE desatualizado", o passo 1 resolve.
3. Ao salvar, o celular só mostra "✓ Salvo no PC" depois que o CORE leu o arquivo de volta no disco. Qualquer falha de permissão aparece com o caminho do arquivo.
4. Cada gravação também é registrada em `%LOCALAPPDATA%\JARVIS\logs\core.log`.

## Perguntas simples lentas / sem resposta
**Causa:** cada pergunta abria um processo novo do Hermes CLI (partida a frio + ferramenta web + até 4 rodadas). A ESP32 e o celular desistiam do pedido aos 45 s, então respostas mais lentas se perdiam.
**Correções:**
- Tempo limite de perguntas à IA: 130 s na ESP32 e no celular (**regrave o firmware**); aprovação de ações continua em 45 s.
- O celular mostra "Pensando… Ns" enquanto espera.
- O CORE registra no `core.log` quanto cada resposta levou e por qual caminho (`JARVIS chat: hermes em 38.2s`).
- **Opcional, para respostas em 2–5 s:** no `.env`, `JARVIS_FAST_CHAT=1` (e uma chave de API, ex. `NVIDIA_API_KEY`). Perguntas de conhecimento geral vão direto à API; pesquisas e dados ao vivo (hoje, cotação, notícias, "pesquise…") continuam no Hermes. Se a API falhar, cai no Hermes. Isso envia essas perguntas ao provedor de nuvem; por isso vem desligado.
Depois de editar o `.env`, rode `.\Restart-JARVIS.ps1`.

## Hora/data, pesquisa e código na resposta
- **Hora e data** ("que horas são", "que dia é hoje") agora são respondidas na hora pelo relógio do PC, sem IA e sem internet (fuso `America/Sao_Paulo`; mude com `JARVIS_TIMEZONE` no `.env`). Perguntas como "que horas começa o jogo?" ou "que horas são em Tóquio" não são sequestradas: vão para a IA.
- Toda IA agora recebe a data e a hora atuais no prompt, e a instrução de nunca responder com JSON ou chamadas de ferramenta.
- **Pesquisa na web:** para perguntas com dados ao vivo, o JARVIS pesquisa sozinho e entrega os resultados à IA, em vez de depender de ela saber usar ferramentas.
- **Rede de segurança:** se a IA ainda assim escrever algo como `{"tool", "web.search", ...}`, o JARVIS executa a pesquisa por ela e pede a resposta de novo; nunca mostra o código ao Senhor.
- **Respostas longas:** a ESP32 descarta mensagens acima de 4096 bytes, o que fazia respostas grandes sumirem. O CORE agora corta com folga (≈3,3 KB) e avisa.

## Resposta "escrevendo" em tempo real (streaming)
- O PC recebe a resposta da IA em pedaços (APIs como NVIDIA/OpenAI-compatíveis; no Hermes CLI, conforme ele imprimir) e os envia ao celular a cada ~90 ms.
- A **ESP32 repassa** cada pedaço (`type: "delta"`) e renova o tempo limite a cada pedaço, então o limite passa a contar a partir da última atividade.
- O celular mostra o texto se escrevendo com cursor piscando. Se a resposta chegar toda de uma vez (hora/data, Hermes sem streaming), a animação de digitação é feita no próprio celular.
- Chamadas de ferramenta em JSON nunca são transmitidas; a resposta final é sempre a versão oficial e corrige o que apareceu.
- Respeita "reduzir movimento" do celular (mostra sem animação).
- **Precisa regravar o firmware da ESP32 e enviar o LittleFS.** Rode também `.\Restart-JARVIS.ps1`.
- Para ganhar velocidade real (não só animação), use `JARVIS_FAST_CHAT=1`: o Hermes CLI costuma imprimir tudo no final.
