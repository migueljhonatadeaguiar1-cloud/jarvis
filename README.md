# JARVIS (prototype)

**Local** personal assistant inspired by J.A.R.V.I.S., for Windows 11: a web interface with an animated 3D sphere, chat, Portuguese voice, restricted local actions, an optional Ollama local-model engine, and integrations (Hermes Agent, Google Calendar/Gmail, Spotify, and the [M-Search+](https://github.com/migueljhonatadeaguiar1-cloud/msearch-plus) search engine).

> ⚠️ **Prototype.** Built and tested on a single Windows computer. Expect rough edges, and read the [Security](#security) section before connecting accounts or agents.
>
> 🇧🇷 The assistant itself (UI labels, speech recognition, voice, voice commands) is in **Brazilian Portuguese**. UI labels are quoted below in Portuguese, with an English gloss where helpful.

## Melhorias da versão 2.0.6 (comparação com a versão anterior no GitHub)

> A identificação **2.0.6** segue o esquema do autor: **2** representa a geração oficial do JARVIS, e **06** identifica a etapa de desenvolvimento desta versão.

- **JARVIS NODE no celular:** integração completa com ESP32 em modo AP+STA, interface web móvel, autenticação por token e ponte entre o celular e o JARVIS CORE no PC.
- **Execução contínua no Windows:** scripts para iniciar o CORE em segundo plano ao entrar no Windows, mantê-lo ativo, reiniciá-lo após falhas e registrar logs; também há scripts para instalar e remover a inicialização automática.
- **Aprovação mais simples e segura:** ações solicitadas pelo celular podem ser autorizadas com um toque no próprio celular; a exigência adicional de aprovação no desktop continua disponível como opção.
- **Configurações e atalhos gerenciados pelo celular:** cadastro e persistência no PC de aplicativos, sites, músicas e caminho do Spotify, com confirmação ao adicionar aplicativos.
- **Respostas mais rápidas e resistentes a lentidão:** opção de chat rápido por API para perguntas gerais, Hermes como contingência, maior tolerância a respostas demoradas e indicação de espera no celular.
- **Streaming de respostas:** texto aparece progressivamente no celular, com renovação do tempo limite enquanto chegam partes da resposta e respeito à preferência de reduzir movimento.
- **Hora, data e pesquisa melhor tratadas:** hora/data locais respondidas sem chamada à IA; perguntas atuais recebem pesquisa web; chamadas de ferramenta em JSON não são exibidas como resposta ao usuário.
- **Respostas longas e integrações corrigidas:** limite de tamanho tratado para a ESP32; correções para detectar o executável do VS Code no Windows e para comandos do Spotify recebidos pelo celular.
- **Mais cobertura de testes e documentação:** novos testes automatizados para aprovações, ponte, credenciais Wi-Fi, configurações, provedores, streaming e comandos móveis; guia de instalação da ESP32 e notas de atualização incluídos.
- **Publicação mais segura:** o firmware lê Wi-Fi e token apenas do `secrets.h` local; o repositório traz somente um modelo vazio, os exemplos `.env` não contêm chaves reais e a dependência WebSocket foi atualizada sem alertas no `npm audit`.

> A opção de chat rápido envia perguntas gerais ao provedor de nuvem configurado e permanece desligada por padrão no exemplo publicado. Configure segredos apenas localmente; os modelos públicos não incluem `.env` nem `secrets.h`.

## Features

- **Chat and voice:** text input and browser speech recognition (`pt-BR`); spoken replies through Voice Studio (local Piper, or OpenAI as an option).
- **Three.js sphere** that reacts to states: idle, listening, processing, executing, and speaking.
- **Multiple AI providers:** Hermes Agent CLI, NVIDIA NIM, Groq, OpenRouter, DeepSeek, Gemini, and OpenAI. Cloud keys stay on the backend; Hermes CLI uses the provider credentials already configured in Hermes itself.
- **Local-first inference option:** Ollama models run on the Windows PC; the JARVIS backend restricts the Ollama endpoint to loopback, sends no cloud API key, and can list installed models from settings.
- **Controlled local actions:** open VS Code, Word, File Explorer, Calculator, and Notepad; open Chrome at the fixed Claude and Manus destinations; create a Python project and `.docx` files; open applications you register yourself. Computer actions require the existing phone-and-PC approvals.
- **Opening briefing** with headlines (Google News Brasil and BBC News Brasil via RSS).
- **Google Calendar and Gmail** (Gmail is read-only), always with per-action confirmation.
- **Local search** through M-Search+, plus web search for factual questions, with source links.
- **Voice activation** ("open JARVIS") through the local Windows speech recognizer.
- **JARVIS NODE (optional):** ESP32 in AP+STA mode serves a lightweight mobile interface and forwards authenticated requests to JARVIS CORE on the PC. The model stays on the PC; the ESP32 is the network/UI bridge, not an LLM host.

## Requirements

- Windows 11 (local actions and the `.ps1` scripts are Windows-specific)
- Node.js 20+ (`npm install` installs the WebSocket dependency used by JARVIS NODE)
- Python 3.10+ (Voice Studio and M-Search+)
- Optional: Ollama for local LLM inference, Hermes Agent, a Google Cloud account (OAuth), Spotify desktop, and an ESP32 for JARVIS NODE

## Installation

```powershell
# 1. Clone both projects side by side
git clone https://github.com/migueljhonatadeaguiar1-cloud/jarvis.git
git clone https://github.com/migueljhonatadeaguiar1-cloud/msearch-plus.git

# 2. Configure JARVIS
cd jarvis
Copy-Item .env.example .env      # edit .env and fill in the keys you plan to use

# 3. Voice and search dependencies
py -3 -m pip install -r jarvis-voice-studio\requirements.txt
py -3 -m pip install -r ..\msearch-plus\requirements.txt

# 4. Download the voice model (see below), then start
.\Start-JARVIS.ps1
```

`Start-JARVIS.ps1` creates `.env` if it is missing, starts the backend, and opens `http://127.0.0.1:3000`. Alternative: `node server.js`.

### Voice model (Piper, pt-BR)

The neural model is **not in the repository** (63 MB). Download `pt_BR-faber-medium.onnx` from
[rhasspy/piper-voices › pt/pt_BR/faber/medium](https://huggingface.co/rhasspy/piper-voices/tree/main/pt/pt_BR/faber/medium)
and save it to `jarvis-voice-studio/models/` (the `.onnx.json` is already there). Expected SHA-256 of the `.onnx`:
`858555e3a064209c57088fe6bd70c4c3dc54d03eaa00c45d5ecaf43a33f95aa7`.

## Configuration (`.env`)

`.env` lives next to `server.js` and **must never be published** (it is already in `.gitignore`). See every variable in [`.env.example`](.env.example).

| Variable | Purpose |
|---|---|
| `JARVIS_PROVIDER` | Active provider (`hermes`, `ollama`, `nvidia`, `groq`, `openrouter`, `deepseek`, `gemini`, `openai`) |
| `<PROVIDER>_API_KEY` / `<PROVIDER>_MODEL` | Key and model for each provider |
| `OLLAMA_BASE_URL`, `OLLAMA_MODEL` | Ollama local endpoint and exact model name; no API key is used |
| `HERMES_CLI_PATH` | Optional explicit path to the Hermes CLI executable; normally discovered from `PATH` or the Windows install directory |
| `HERMES_API_SERVER_KEY`, `HERMES_API_BASE_URL` | Optional gateway connection test only; normal JARVIS chat uses the CLI |
| `HERMES_SHORTCUT_PATH` | Hermes Desktop shortcut (default: `Desktop\Hermes.lnk`) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth (the token is written by the connect flow) |
| `PORT` | Local port (default 3000) |
| `SEARCH_PLUS_DIR` | M-Search+ folder (default: `../msearch-plus`) |
| `JARVIS_VOICE_STUDIO_DIR` | Voice Studio folder (default: `./jarvis-voice-studio`) |
| `JARVIS_PYTHON` | Path to Python, if `python` does not resolve |

Health status without exposing keys: `http://127.0.0.1:3000/api/health`.

## Local inference with Ollama

Install Ollama for Windows, start its local service, and download a model that fits the PC, for example `ollama pull qwen3:4b`. In JARVIS, open **Configurações → Provedor de IA**, select **Ollama (local)**, enter the exact model name shown by `ollama list`, and use **TESTAR OLLAMA E LISTAR MODELOS**. The default endpoint is `http://127.0.0.1:11434/v1`; JARVIS accepts only HTTP loopback addresses, so this provider cannot be pointed at an arbitrary network host from the settings UI.

When Ollama is selected, ordinary model requests go to the local model and do not require an API key. If Ollama fails, JARVIS does not silently send the conversation to another cloud provider. The computer's RAM/VRAM and the chosen model determine speed and answer quality; a local model may be less capable than a cloud model. Structured JARVIS actions remain separately controlled by the existing local allowlist and confirmations. Web search, Google connectors, optional cloud voice, and explicitly delegated Hermes tasks are separate services and may use their own external configuration and consent.

## Hermes Agent CLI

When **Hermes CLI (local)** is selected, JARVIS reads only `model.provider` and `model.default` from Hermes (not its credentials), then passes those identifiers explicitly to an isolated one-shot run. Install Hermes on Windows using the [official installation guide](https://hermes-agent.nousresearch.com/docs/getting-started/installation), then run `hermes setup` and `hermes model` in PowerShell to configure its provider. Those provider credentials belong in Hermes' own local setup, not in this repository or the JARVIS chat.

For safety, JARVIS invokes `hermes chat` with `--safe-mode`, explicit provider/model, `--toolsets web`, `--ignore-rules` and a four-tool-turn limit. Safe mode disables MCP servers, plugins, hooks, user config and injected rules; the web toolset permits research/read-only web access. The call is one-shot, and no `--yolo` flag is used. Custom providers requiring a URL/key on the process command line are refused; choose a built-in Hermes provider instead. JARVIS local actions remain limited to its structured allowlist and require approval on both the phone and PC. This is not unrestricted Hermes computer control.

Choose **Hermes CLI (local)** under **CONFIGURAÇÕES → Provedor de IA**, leave the optional gateway key blank, and use **TESTAR HERMES CLI (WEB-ONLY)**. If Hermes is not installed/configured or fails, JARVIS does not silently send the prompt to another AI provider. The optional `API_SERVER_KEY` field only tests a separate local Hermes gateway; it does not route JARVIS chat through that gateway. See the [Hermes CLI reference](https://hermes-agent.nousresearch.com/docs/reference/cli-commands) and [toolsets reference](https://hermes-agent.nousresearch.com/docs/reference/toolsets-reference).

## Google Calendar and Gmail (optional)

1. In Google Cloud, create an OAuth client of type **Web application** and enable the **Calendar** and **Gmail** APIs.
2. Authorized JavaScript origin: `http://127.0.0.1:3000`.
3. Authorized redirect URI: `http://127.0.0.1:3000/oauth/google/callback`.
4. Enter the Client ID and Secret under **CONECTORES E APIs** (connectors and APIs) and click **CONECTAR CONTA GOOGLE** (connect Google account). In testing mode, add your account as a test user.

Scopes: `calendar.events.owned` (read/create/change events) and `gmail.readonly` (list the 8 most recent messages and read a selected one). JARVIS **does not send, archive, or delete email**. Nothing is read at startup: each query requires its own confirmation, also validated on the backend. After approval, relevant records are sent only to the currently selected AI provider to compose the answer; these private-data requests do not fall back to another provider if the selected one fails.

## Voice (JARVIS Voice Studio)

Folder [`jarvis-voice-studio/`](jarvis-voice-studio): a Tkinter app plus a local bridge used by the backend.

- **Local (default):** Piper with the Faber pt-BR model, 100% offline; text never leaves the computer.
- **OpenAI (optional):** `gpt-4o-mini-tts`; asks for confirmation before each request and may incur costs. The key is stored in the **Windows Credential Manager**, never in JSON, process arguments, or logs.
- Preferences and history in `%APPDATA%\JarvisVoiceStudio`.
- Open it from **CONECTORES E APIs → ABRIR VOICE STUDIO** or run `jarvis-voice-studio\run.bat`.
- Python usage: `from jarvis_voice_studio import falar` (see the code in `jarvis_voice_studio/`).

What was tested, and what was not, is documented in [`jarvis-voice-studio/TESTING.md`](jarvis-voice-studio/TESTING.md).

## Security

- The backend listens **only on `127.0.0.1`**. Do not expose the port to the network.
- The Ollama adapter is restricted to local loopback. The ESP32 bridge authenticates its connection to JARVIS CORE, but its WebSocket traffic is not encrypted by TLS on a trusted home LAN; see [`jarvis-node/README.md`](jarvis-node/README.md) before enabling it.
- JARVIS provider keys and tokens stay in the local `.env` and are **never returned to the browser**. Hermes provider credentials remain in Hermes' own local configuration.
- In direct mode, the browser can only trigger **structured tools**; there is no free-form shell, no administrative commands, and no deleting or overwriting documents. Claude and Manus use fixed URLs; arbitrary web destinations are not accepted. New Word files get a unique name in `Documents\JARVIS`.
- Extra applications are registered by you (name + path to the `.exe`) and stored in `%LOCALAPPDATA%\JARVIS\apps.json`. Terminals and interpreters (`cmd`, `powershell`, `python`, `node`, …) are blocked.
- **Hermes CLI boundary:** the JARVIS integration explicitly selects only Hermes' read-only `web` toolset and ignores local rule/skill injection. It does not expose terminal, files, automated browsing, keyboard/mouse or computer-use tools to this JARVIS path.
- Never commit `.env`, `apps.json`, or tokens. If a key leaks, revoke it with the provider.

## Opening briefing and Spotify

When the page opens, JARVIS reads public headlines and can open the Spotify desktop app with a fixed track, setting only its own audio session to 45% (`Set-SpotifyVolume.ps1`) and closing it when the briefing ends (`Stop-Spotify.ps1`). This is a personal behavior of the prototype: edit or remove it in `server.js` and `public/app.js` if you don't want it. Browsers may block audio without a click; use **OUVIR BRIEFING** (listen to briefing).

## Voice activation

```powershell
.\Install-OpenJarvisShortcut.ps1                   # creates the shortcut
.\Install-OpenJarvisShortcut.ps1 -InstallOnStartup # optional: start with Windows
.\Stop-OpenJarvisListener.ps1                      # stops listening
```

After starting the shortcut, say "open JARVIS" or "abrir JARVIS". It uses the local Windows speech recognizer (no audio is sent to external services); it requires an installed speech resource under *Settings → Time & language → Language & region* and microphone access.

## Troubleshooting

- **Local voice unavailable:** confirm the `.onnx` is in `jarvis-voice-studio/models/` and that `piper-tts` is installed.
- **Voice Studio or M-Search+ not found:** set `JARVIS_VOICE_STUDIO_DIR` / `SEARCH_PLUS_DIR` and, if needed, `JARVIS_PYTHON`.
- **Port in use:** set `PORT=3001` in `.env`.
- **VS Code won't open:** check `code --version` in PowerShell.
- **API error:** check the key, model, quota, and selected provider.
- **Quick check:** `npm run check` validates the CORE and mobile JavaScript; `npm test` runs the automated suite. `Check-JARVIS-Node.ps1` is also available on Windows.

## Structure

```text
jarvis/
├─ server.js               local backend: providers, OAuth, authorized tools
├─ public/                 interface (HTML/CSS/JS), Three.js sphere, chat
├─ jarvis-voice-studio/    speech synthesis (local Piper / optional OpenAI) and bridge
├─ jarvis-node/            ESP32 AP+STA firmware, mobile UI, authenticated PC bridge
├─ *.ps1                   start, check, voice shortcut, Spotify
├─ .env.example            variable names, no credentials
├─ jarvis-node/esp32/secrets.example.h  safe local-configuration template
└─ TODO.md
```

The search engine lives in a separate repository: [msearch-plus](../msearch-plus).

## Limitations

- Local actions are Windows-only; there is no continuous listening in the browser.
- Three.js and OrbitControls load from a CDN: offline, the sphere does not render (chat and automation keep working).
- Multi-key rotation per provider was not ported: there is one key per provider.
- OpenAI voice generation has not been validated with a real key.

## Third-party licenses

- Faber voice (pt-BR): dataset CC0, model MIT, via [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices). See `jarvis-voice-studio/models/VOICE-LICENSE.md`.
- `piper-tts` runtime: **GPL-3.0**. Keep this in mind when choosing the project's license.
- Choose a license for JARVIS before publishing (add a `LICENSE` file).
