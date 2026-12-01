(() => {
  const $ = id => document.getElementById(id);
  const messages = $('messages'), input = $('chatInput');
  const TOKEN_KEY = 'jarvisNodeToken';
  let socket = null, reconnectTimer = null, token = '', nonce = '', authSentFor = '';
  let nodeAuth = false, coreOnline = false, failedAuth = 0, busy = false, history = [];
  let recognition = null, listening = false, state = 'idle', audioCtx = null;
  const pending = new Map();
  const catalog = { sites: [], music: [], apps: [] };
  try { token = localStorage.getItem(TOKEN_KEY) || ''; } catch {}

  /* ---------- Interface ---------- */
  const views = { pair: $('pairMode'), chat: $('chatMode'), voice: $('voiceMode'), settings: $('settingsMode') };
  let currentView = 'chat';
  function show(name) {
    currentView = name;
    for (const [key, el] of Object.entries(views)) el.hidden = key !== name;
    if (name === 'voice') requestAnimationFrame(() => orb.resize());
    if (name === 'settings') loadSettings();
  }
  function addMessage(kind, label, text) {
    const el = document.createElement('article'); el.className = `message message-${kind}`;
    const l = document.createElement('div'); l.className = 'message-label'; l.textContent = label;
    const p = document.createElement('p'); p.textContent = text;
    el.append(l, p); messages.appendChild(el); messages.scrollTop = messages.scrollHeight;
  }
  const STATE_LABELS = { idle: ['SISTEMA ONLINE', 'PRONTO'], listening: ['MICROFONE ATIVO', 'OUVINDO'], processing: ['PROCESSANDO', 'PROCESSANDO'], executing: ['EXECUTANDO TAREFA', 'EXECUTANDO'], speaking: ['JARVIS RESPONDENDO', 'FALANDO'], error: ['FALHA NA TAREFA', 'ERRO'] };
  function setState(next) { state = STATE_LABELS[next] ? next : 'idle'; orb.setState(state); refreshStatus(); }
  function refreshStatus() {
    const dot = $('liveDot'), sys = $('systemStatus'), conn = $('connectionState');
    let text, cls;
    if (!nodeAuth) { text = socket && socket.readyState === 1 ? 'AUTENTICANDO' : 'CONECTANDO'; cls = 'off'; conn.textContent = 'NODE: offline'; }
    else if (!coreOnline) { text = 'AGUARDANDO PC'; cls = 'warn'; conn.textContent = 'NODE: online · CORE: offline'; }
    else { text = STATE_LABELS[state][0]; cls = ''; conn.textContent = 'NODE: online · CORE: online'; }
    dot.className = `live-dot ${cls}`; sys.textContent = text;
    $('voiceState').textContent = STATE_LABELS[state][1];
    $('subhead').textContent = coreOnline ? 'Núcleo conectado. Ações no computador passam pela sua aprovação aqui no celular.' : 'O núcleo no computador ainda não respondeu. Reconectando automaticamente…';
  }

  /* ---------- Aprovação (substitui window.confirm) ---------- */
  function askApproval(text) {
    return new Promise(resolve => {
      const box = $('approval'); $('approvalText').textContent = text; box.hidden = false;
      const done = value => { box.hidden = true; $('approvalYes').onclick = $('approvalNo').onclick = null; resolve(value); };
      $('approvalYes').onclick = () => done(true); $('approvalNo').onclick = () => done(false);
    });
  }

  /* ---------- Conexão com o ESP32 ---------- */
  function authenticate(ws) {
    if (!token || !nonce || authSentFor === nonce || socket !== ws || ws.readyState !== 1) return;
    try { authSentFor = nonce; ws.send(JSON.stringify({ type: 'auth', role: 'phone', proof: window.JarvisPhoneAuth.hmacSha256Hex(token, nonce) })); }
    catch (error) { $('tokenError').textContent = error.message; show('pair'); }
  }
  function connect() {
    clearTimeout(reconnectTimer);
    if (!token) return;
    nodeAuth = false; coreOnline = false; nonce = ''; authSentFor = ''; refreshStatus();
    const ws = new WebSocket(`ws://${location.hostname}:81/`); socket = ws;
    let authed = false;
    ws.addEventListener('message', event => {
      let data; try { data = JSON.parse(event.data); } catch { return; }
      if (data.type === 'challenge' && typeof data.nonce === 'string') { nonce = data.nonce; authenticate(ws); refreshStatus(); return; }
      if (data.type === 'auth-ok' && data.role === 'phone') { authed = true; failedAuth = 0; nodeAuth = true; refreshStatus(); return; }
      if (data.type === 'status' && typeof data.coreConnected === 'boolean') { nodeAuth = true; const was = coreOnline; coreOnline = data.coreConnected; refreshStatus(); if (coreOnline && !was) loadCatalog(); return; }
      if (data.type === 'approval-request' && typeof data.id === 'string' && typeof data.description === 'string') {
        askApproval(`O computador solicita autorização:\n\n${data.description}`).then(approved => {
          if (socket === ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'approval-response', id: data.id, approved }));
          addMessage(approved ? 'system' : 'error', 'SISTEMA', approved ? 'Autorizado.' : 'Recusado. Nada foi executado.');
        });
        return;
      }
      if (data.type === 'delta' && typeof data.id === 'string' && typeof data.text === 'string') { pending.get(data.id)?.delta(data.text); return; }
      if (data.type === 'response' && typeof data.id === 'string') {
        const entry = pending.get(data.id); if (entry) { pending.delete(data.id); entry.finish(data); }
      }
    });
    ws.addEventListener('close', () => {
      if (socket !== ws) return;
      nodeAuth = false; coreOnline = false; refreshStatus();
      for (const entry of pending.values()) entry.finish({ ok: false, response: 'A conexão com o JARVIS NODE caiu. Reconectando…' });
      pending.clear();
      if (!authed && token && ++failedAuth >= 3) {
        failedAuth = 0;
        $('tokenError').textContent = 'O NODE recusou o token ou está inacessível. Confira se é o mesmo JARVIS_NODE_TOKEN do firmware.';
        show('pair'); return;
      }
      reconnectTimer = setTimeout(connect, 1500);
    });
    ws.addEventListener('error', () => { try { ws.close(); } catch {} });
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && token && (!socket || socket.readyState > 1)) connect(); });

  /* ---------- Pareamento ---------- */
  $('pairButton').addEventListener('click', () => {
    const value = $('nodeToken').value.trim();
    if (value.length < 32) { $('tokenError').textContent = 'O token precisa ter ao menos 32 caracteres.'; return; }
    token = value; $('tokenError').textContent = '';
    try { localStorage.setItem(TOKEN_KEY, token); } catch {}
    unlockAudio(); show('chat'); failedAuth = 0; try { socket?.close(); } catch {} connect();
  });
  $('forgetToken').addEventListener('click', () => {
    try { localStorage.removeItem(TOKEN_KEY); } catch {}
    token = ''; $('nodeToken').value = ''; try { socket?.close(); } catch {} socket = null; show('pair');
  });

  /* ---------- Áudio / voz ---------- */
  function unlockAudio() { try { audioCtx ||= new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === 'suspended') audioCtx.resume(); } catch {} }
  addEventListener('pointerdown', unlockAudio, { once: true });
  function speak(text) {
    if (!('speechSynthesis' in window)) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text.slice(0, 600)); u.lang = 'pt-BR'; u.rate = .96;
      u.onstart = () => setState('speaking'); u.onend = u.onerror = () => { if (state === 'speaking') setState('idle'); };
      speechSynthesis.speak(u);
    } catch {}
  }
  function toggleMic() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { $('transcript').textContent = 'Reconhecimento de voz indisponível neste navegador (ou exige HTTPS). Use o chat de texto.'; return; }
    if (recognition) { recognition.stop(); return; }
    try {
      recognition = new SR(); recognition.lang = 'pt-BR'; recognition.interimResults = false;
      $('micButton').classList.add('listening'); $('micLabel').textContent = 'OUVINDO… TOQUE PARA PARAR'; setState('listening');
      recognition.onresult = e => { const t = e.results?.[0]?.[0]?.transcript || ''; if (t) { $('transcript').textContent = t; send(t); } };
      recognition.onerror = () => { $('transcript').textContent = 'Não consegui ouvir. Tente de novo ou use o chat.'; };
      recognition.onend = () => { recognition = null; $('micButton').classList.remove('listening'); $('micLabel').textContent = 'INICIAR ESCUTA'; if (state === 'listening') setState('idle'); };
      recognition.start();
    } catch { recognition = null; $('transcript').textContent = 'O navegador não liberou o microfone.'; }
  }

  /* ---------- Comandos ---------- */
  function localAction(text) {
    const n = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const web = window.JarvisWebAppCommands?.parseOpenCommand(text);
    if (web) return web;
    const saved = catalogIntent(n, text);
    if (saved) return saved;
    const browser = /\b(chrome|navegador|barra de pesquisa)\b/.test(n);
    const typed = /\b(digite|digitar|digita)\b/.test(n) && /\b(pesquise|pesquisar|pesquisa|busque|buscar)\b/.test(n);
    if (browser || typed) {
      const m = text.match(/\b(?:(?:digite|digitar|digita)(?:\s+e\s+(?:pesquise|pesquisar|pesquisa|busque|buscar))?|pesquise|pesquisar|pesquisa|busque|buscar|procure)\s+(.+?)(?=\s+(?:no|na|pelo|pela)\s+(?:google\s+)?(?:chrome|navegador)\b|$)/i);
      const q = m?.[1].trim().replace(/^["“'`]+|["”'`]+$/g, '').trim();
      if (q) return { action: 'browser_search', query: q.slice(0, 200) };
    }
    if (/\b(toque|toca|tocar|coloque|reproduza|reproduzir|ouca|ouvir|play)\b/.test(n) && /\b(musica|faixa|cancao|spotify)\b/.test(n)) {
      const q = text.replace(/^.*?\b(?:toque|toca|tocar|coloque|reproduza|reproduzir|ou[cç]a|ouvir|play)\b/i, '').replace(/^\s*(?:a\s+)?(?:m[uú]sica|faixa|can[cç][aã]o)\s*/i, '').replace(/\s+(?:no|na)\s+spotify\b.*$/i, '').replace(/[.!?]+$/, '').trim();
      if (q) return { action: 'spotify_play', query: q.slice(0, 160) };
    }
    if (/\b(pare|parar|feche|fechar|encerre|encerrar)\b/.test(n) && /\bspotify\b/.test(n)) return { action: 'spotify_stop' };
    if (!/\b(abra|abrir|inicie|iniciar|execute|executar)\b/.test(n)) return null;
    const apps = [[/\b(vs code|visual studio code|vscode)\b/, 'vs code'], [/\b(chrome|google chrome)\b/, 'chrome'], [/\b(word|microsoft word)\b/, 'word'], [/\bexcel\b/, 'excel'], [/\b(powerpoint|power point)\b/, 'powerpoint'], [/\bspotify\b/, 'spotify'], [/\b(edge|microsoft edge)\b/, 'edge'], [/\b(hermes)\b/, 'hermes'], [/\b(calculadora)\b/, 'calculadora'], [/\b(bloco de notas|notepad)\b/, 'notepad'], [/\b(explorador de arquivos|explorer)\b/, 'explorador de arquivos']];
    for (const [re, name] of apps) if (re.test(n)) return { action: 'open_app', name };
    const f = n.match(/\b(?:abra|abrir) (?:a pasta )?(documentos|downloads|area de trabalho)\b/);
    if (f) return { action: 'open_folder', name: f[1] === 'area de trabalho' ? 'desktop' : f[1] };
    const generic = n.match(/\b(?:abra|abrir|inicie|iniciar|execute|executar)\s+(?:o|a|os|as)?\s*([a-z0-9][a-z0-9 +._-]{1,40})$/);
    if (generic && generic[1].trim().split(/\s+/).length <= 3) return { action: 'open_app', name: generic[1].trim() }; // apps cadastrados no PC
    return null;
  }
  /* ---------- Catálogo e configurações (guardados no PC) ---------- */
  const norm = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const esc = v => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function bestMatch(list, n) {
    let best = null;
    for (const name of list) { const k = norm(name); if (k && new RegExp(`(^|[^a-z0-9])${esc(k)}($|[^a-z0-9])`).test(n) && (!best || k.length > norm(best).length)) best = name; }
    return best;
  }
  function catalogIntent(n) {
    const play = /\b(toque|toca|tocar|coloque|colocar|reproduza|reproduzir|ouvir|ouca|play)\b/.test(n);
    const open = /\b(abra|abre|abrir|inicie|iniciar|acesse|acessar|execute|executar|va para|ir para|entre no|entre na)\b/.test(n);
    if (!play && !open) return null;
    const song = bestMatch(catalog.music, n); if (song) return { action: 'spotify_play', query: song };
    if (open) {
      const site = bestMatch(catalog.sites, n); if (site) return { action: 'open_site', name: site };
      const app = bestMatch(catalog.apps, n); if (app) return { action: 'open_app', name: app };
    }
    return null;
  }
  async function configCall(body, approved = false) {
    let raw;
    try { raw = await request({ op: 'config', body, phoneApproved: approved }); }
    catch (error) {
      if (/Opera[cç][aã]o desconhecida/i.test(error.message)) throw new Error('O JARVIS CORE no PC está desatualizado e não conhece as configurações. Copie os arquivos novos e rode .\\Restart-JARVIS.ps1 no PC.');
      throw error;
    }
    try { return JSON.parse(raw); } catch { throw new Error('Resposta de configuração inválida.'); }
  }
  async function loadCatalog() {
    try {
      for (const [kind, key] of [['sites', 'sites'], ['music', 'music'], ['apps', 'apps']]) catalog[key] = (await configCall({ cmd: 'list', kind })).items.map(i => i.n);
    } catch {}
  }
  function setSettingsStatus(text, error = false) { const el = $('settingsStatus'); el.textContent = text; el.className = `settings-status${error ? ' error' : ''}`; if (text) window.scrollTo({ top: 0, behavior: 'smooth' }); }
  function renderList(id, items, kind, removeCmd) {
    const box = $(id); box.textContent = '';
    if (!items.length) { const e = document.createElement('div'); e.className = 'item-empty'; e.textContent = 'Nada cadastrado ainda.'; box.appendChild(e); return; }
    for (const item of items) {
      const row = document.createElement('div'); row.className = 'item';
      const name = document.createElement('span'); name.className = 'item-name'; name.textContent = item.n;
      const hint = document.createElement('span'); hint.className = 'item-hint'; hint.textContent = item.h || '';
      const rm = document.createElement('button'); rm.className = 'item-remove'; rm.type = 'button'; rm.textContent = 'REMOVER';
      rm.addEventListener('click', async () => {
        try { await configCall({ cmd: removeCmd, name: item.n }, true); await loadSettings(true); setSettingsStatus(`✓ “${item.n}” removido.`); }
        catch (error) { setSettingsStatus(error.message, true); }
      });
      row.append(name, hint, rm); box.appendChild(row);
    }
  }
  async function loadSettings(keepStatus = false) {
    if (!nodeAuth || !coreOnline) { setSettingsStatus('O PC (CORE) está desconectado. Ligue o JARVIS no computador para editar.', true); return; }
    try {
      const [sites, music, apps, spotify] = await Promise.all([configCall({ cmd: 'list', kind: 'sites' }), configCall({ cmd: 'list', kind: 'music' }), configCall({ cmd: 'list', kind: 'apps' }), configCall({ cmd: 'list', kind: 'spotify' })]);
      catalog.sites = sites.items.map(i => i.n); catalog.music = music.items.map(i => i.n); catalog.apps = apps.items.map(i => i.n);
      renderList('siteList', sites.items, 'site', 'remove_site'); renderList('musicList', music.items, 'music', 'remove_music'); renderList('appList', apps.items, 'app', 'remove_app');
      $('spotifyPath').value = spotify.saved || '';
      $('spotifyDetected').textContent = spotify.detected ? `Detectado: ${spotify.detected}` : 'Detectado: Spotify.exe não encontrado automaticamente';
      $('settingsMeta').textContent = `CORE ${spotify.core || '?'} · arquivo: ${spotify.file || '—'}`;
      if (!keepStatus) setSettingsStatus('');
    } catch (error) { setSettingsStatus(error.message, true); }
  }
  async function saveSetting(label, body, confirmText, clear) {
    try {
      if (confirmText && !(await askApproval(confirmText))) return;
      const result = await configCall(body, true);
      for (const id of clear || []) $(id).value = '';
      await loadSettings(true);
      setSettingsStatus(`✓ Salvo no PC: ${label}${result.count ? ` (${result.count} cadastrados)` : ''}.`);
    } catch (error) { setSettingsStatus(error.message, true); }
  }
  $('settingsButton').addEventListener('click', () => { if (token) show(currentView === 'settings' ? 'chat' : 'settings'); });
  $('settingsBack').addEventListener('click', () => show('chat'));
  $('spotifySave').addEventListener('click', () => saveSetting('Caminho do Spotify', { cmd: 'set_spotify_path', path: $('spotifyPath').value }, `Usar este Spotify.exe?\n\n${$('spotifyPath').value.trim() || '(automático)'}`));
  $('spotifyAuto').addEventListener('click', () => { $('spotifyPath').value = ''; saveSetting('Modo automático', { cmd: 'set_spotify_path', path: '' }); });
  $('musicAdd').addEventListener('click', () => saveSetting('Música', { cmd: 'add_music', name: $('musicName').value, link: $('musicLink').value }, null, ['musicName', 'musicLink']));
  $('siteAdd').addEventListener('click', () => saveSetting('Site', { cmd: 'add_site', name: $('siteName').value, url: $('siteUrl').value }, null, ['siteName', 'siteUrl']));
  $('appAdd').addEventListener('click', () => saveSetting('Aplicativo', { cmd: 'add_app', name: $('appName').value, path: $('appPath').value }, `Permitir que o JARVIS abra este programa no PC?\n\n${$('appPath').value.trim()}`, ['appName', 'appPath']));

  function describe(a) {
    if (a.action === 'open_app') return `Abrir no computador: ${a.name}`;
    if (a.action === 'spotify_play') return `Tocar no Spotify: “${a.query}”`;
    if (a.action === 'open_site') return `Abrir o site no Chrome: ${a.name}`;
    if (a.action === 'spotify_stop') return 'Encerrar o Spotify';
    if (a.action === 'open_folder') return `Abrir a pasta: ${a.name}`;
    if (a.action === 'browser_search') return `Pesquisar no Chrome: “${a.query}”`;
    if (a.action === 'open_web_app') return `Abrir o site: ${a.service}`;
    return `Executar: ${a.action}`;
  }
  function request(frame, onDelta) {
    if (!nodeAuth || !socket || socket.readyState !== 1) return Promise.reject(new Error('Sem conexão com o JARVIS NODE. Reconectando…'));
    const id = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}${Math.random().toString(16).slice(2)}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    return new Promise((resolve, reject) => {
      let timer;
      // O limite conta a partir da última atividade: enquanto chegam pedaços da resposta, o pedido segue vivo.
      const arm = () => { clearTimeout(timer); timer = setTimeout(() => { pending.delete(id); reject(new Error('O JARVIS CORE não respondeu a tempo (2 min). Se isso se repetir, veja o core.log no PC.')); }, 130000); };
      arm();
      pending.set(id, {
        finish: d => { clearTimeout(timer); d.ok ? resolve(d.response) : reject(new Error(d.response || 'Falha ao processar.')); },
        delta: text => { arm(); if (onDelta) onDelta(text); }
      });
      socket.send(JSON.stringify({ ...frame, type: 'request', id }));
    });
  }
  // Mensagem do JARVIS que "se escreve" na tela, como no ChatGPT: o texto chega em pedaços (ou de uma vez)
  // e é revelado de forma suave por um buffer, com cursor piscando.
  function createStreamMessage() {
    const el = document.createElement('article'); el.className = 'message message-system streaming';
    const label = document.createElement('div'); label.className = 'message-label'; label.textContent = 'J.A.R.V.I.S.';
    const p = document.createElement('p'); const textNode = document.createTextNode(''); const cursor = document.createElement('span'); cursor.className = 'cursor'; cursor.textContent = '▍';
    p.append(textNode, cursor); el.append(label, p); messages.appendChild(el); messages.scrollTop = messages.scrollHeight;
    const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let target = '', shown = 0, raf = 0, done = false, whenDone = () => {};
    function step() {
      raf = 0;
      const backlog = target.length - shown;
      if (backlog > 0) {
        shown = Math.min(target.length, shown + (reduced ? backlog : Math.max(1, Math.ceil(backlog / 32))));
        textNode.data = target.slice(0, shown); $('transcript').textContent = textNode.data;
        const nearBottom = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 80; if (nearBottom) messages.scrollTop = messages.scrollHeight;
      }
      if (shown < target.length) raf = requestAnimationFrame(step);
      else if (done) { cursor.remove(); el.classList.remove('streaming'); whenDone(); }
    }
    const kick = () => { if (!raf) raf = requestAnimationFrame(step); };
    return {
      push(text) { target += text; kick(); },
      finish(finalText) {
        let i = 0; while (i < shown && i < finalText.length && target[i] === finalText[i]) i++; shown = i; // a resposta final é a oficial
        target = finalText; done = true; kick();
        return new Promise(resolve => { whenDone = resolve; });
      },
      discard() { cancelAnimationFrame(raf); el.remove(); }
    };
  }
  async function send(text) {
    const value = (text || '').trim(); if (!value || busy) return;
    busy = true; $('sendButton').disabled = true; addMessage('user', 'SENHOR', value); input.value = ''; autosize();
    const t0 = Date.now(); const tick = setInterval(() => { $('chatHint').textContent = `Pensando… ${Math.round((Date.now() - t0) / 1000)}s`; }, 1000); $('chatHint').textContent = 'Pensando… 0s';
    try {
      const action = localAction(value); let reply, stream = null;
      if (action) {
        setState('processing');
        if (!(await askApproval(describe(action)))) { addMessage('error', 'SISTEMA', 'Ação recusada. Nada foi executado.'); return; }
        setState('executing');
        reply = await request({ op: 'action', body: action, phoneApproved: true });
      } else {
        setState('processing'); stream = createStreamMessage();
        try { reply = await request({ op: 'command', message: value, history: history.slice(-10) }, text => { if (state === 'processing') setState('speaking'); stream.push(text); }); }
        catch (error) { stream.discard(); throw error; }
      }
      if (stream) { const animation = stream.finish(reply); history.push({ role: 'user', content: value }, { role: 'assistant', content: reply }); history = history.slice(-10); speak(reply); await animation; if (state === 'speaking' || state === 'processing') setState('idle'); return; }
      addMessage('system', 'J.A.R.V.I.S.', reply); $('transcript').textContent = reply;
      history.push({ role: 'user', content: value }, { role: 'assistant', content: reply }); history = history.slice(-10);
      setState('idle'); speak(reply);
    } catch (error) { addMessage('error', 'SISTEMA', error.message); $('transcript').textContent = error.message; setState('error'); setTimeout(() => state === 'error' && setState('idle'), 2500); }
    finally { clearInterval(tick); $('chatHint').textContent = 'Toque em ENVIAR'; busy = false; $('sendButton').disabled = false; }
  }
  function autosize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 160) + 'px'; }
  input.addEventListener('input', autosize);
  $('chatForm').addEventListener('submit', e => { e.preventDefault(); send(input.value); });
  document.querySelectorAll('[data-prompt]').forEach(b => b.addEventListener('click', () => send(b.dataset.prompt)));
  $('voiceModeButton').addEventListener('click', () => show('voice'));
  $('chatModeButton').addEventListener('click', () => show('chat'));
  $('micButton').addEventListener('click', toggleMic);

  /* ---------- Esfera (canvas 2D, sem bibliotecas: funciona offline no AP) ---------- */
  const orb = (() => {
    const canvas = $('orbCanvas'), ctx = canvas.getContext('2d');
    const cfg = { idle: [.002, 0], listening: [.008, .16], processing: [.011, .23], executing: [.016, .28], speaking: [.014, .3], error: [.001, .42] };
    const N = 650, R = 60, pts = [], rings = [];
    for (let i = 0; i < N; i++) {
      const th = Math.random() * 6.2832, ph = Math.acos(2 * Math.random() - 1), r = R * (.2 + .8 * Math.sqrt(Math.random()));
      pts.push({ x: r * Math.sin(ph) * Math.cos(th), y: r * Math.sin(ph) * Math.sin(th), z: r * Math.cos(ph), c: Math.random() });
    }
    for (let i = 0; i < 5; i++) rings.push({ r: R * (.4 + i * .15), a: Math.random() * 3.14, b: Math.random() * 3.14 });
    let w = 0, h = 0, dpr = 1, ry = 0, rx = 0, st = 'idle', zoom = 1, drag = null, moved = false;
    function resize() { const b = canvas.getBoundingClientRect(); if (b.width < 2) return; dpr = Math.min(devicePixelRatio || 1, 2); w = b.width; h = b.height; canvas.width = w * dpr; canvas.height = h * dpr; }
    function rot(x, y, z, ax, ay) { const cy = Math.cos(ay), sy = Math.sin(ay), cx = Math.cos(ax), sx = Math.sin(ax); let X = x * cy + z * sy, Z = -x * sy + z * cy, Y = y * cx - Z * sx; Z = y * sx + Z * cx; return [X, Y, Z]; }
    function frame(t) {
      requestAnimationFrame(frame);
      if (views.voice.hidden || w < 2) return;
      const [speed, pulseAmp] = cfg[st] || cfg.idle;
      if (!drag) { ry += speed; rx += .001; }
      const pulse = pulseAmp * (.65 + .35 * Math.sin(t * .008));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#020204'; ctx.fillRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2, scale = Math.min(w, h) / 150 * zoom, cam = 180;
      ctx.globalCompositeOperation = 'lighter';
      for (const p of pts) {
        const [x, y, z] = rot(p.x, p.y, p.z, rx, ry), f = cam / (cam - z), s = f * scale;
        ctx.fillStyle = `rgba(255,${136 + p.c * 68 | 0},0,${.35 + .5 * Math.min(1, f - .4)})`; ctx.fillRect(cx + x * s, cy + y * s, 1.6 + f * .6, 1.6 + f * .6);
      }
      ctx.strokeStyle = 'rgba(255,170,0,.4)'; ctx.lineWidth = 1;
      for (const g of rings) {
        ctx.beginPath();
        for (let i = 0; i <= 48; i++) { const a = i / 48 * 6.2832, [x, y, z] = rot(g.r * Math.cos(a), g.r * Math.sin(a), 0, g.a + rx, g.b + ry), f = cam / (cam - z); const X = cx + x * f * scale, Y = cy + y * f * scale; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }
        ctx.stroke();
      }
      const cr = (6 + pulse * 14) * scale, glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, cr * 4.5);
      glow.addColorStop(0, 'rgba(255,255,255,.95)'); glow.addColorStop(.18, 'rgba(255,170,0,.65)'); glow.addColorStop(1, 'rgba(255,85,0,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, cy, cr * 4.5, 0, 6.2832); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; moved = false; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 3) moved = true; ry += dx * .006; rx += dy * .006; drag = { x: e.clientX, y: e.clientY }; });
    canvas.addEventListener('pointerup', () => { drag = null; if (!moved) toggleMic(); });
    canvas.addEventListener('pointercancel', () => { drag = null; });
    canvas.addEventListener('wheel', e => { e.preventDefault(); zoom = Math.max(.5, Math.min(2.5, zoom - e.deltaY * .001)); }, { passive: false });
    addEventListener('resize', resize); if ('ResizeObserver' in window) new ResizeObserver(resize).observe(canvas);
    requestAnimationFrame(frame);
    return { resize, setState(s) { st = s; } };
  })();

  /* ---------- Início ---------- */
  if (token) { show('chat'); connect(); } else show('pair');
  refreshStatus();
})();
