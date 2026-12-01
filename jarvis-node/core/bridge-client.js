'use strict';

const WebSocket = require('ws');
const crypto = require('crypto');
const WIFI_SECRET_REQUEST = /\b(senhas?|passwords?|passphrases?|chaves?|keys?|credenciais?|credentials?)\b.*\b(wi[ -]?fi|wireless|redes?|networks?|internet)\b|\b(wi[ -]?fi|wireless|redes?|networks?)\b.*\b(senhas?|passwords?|passphrases?|chaves?|keys?|credenciais?|credentials?)\b/i;
const PRIVATE_DATA_REQUEST = /\b(agenda|calend[aá]rios?|gmail|e-?mails?|caixa de entrada|inbox)\b/i;
const ALLOWED_ACTIONS = new Set(['open_app', 'open_folder', 'browser_search', 'open_web_app', 'open_site', 'spotify_play', 'spotify_stop']);
const CONFIG_COMMANDS = new Set(['list', 'add_site', 'remove_site', 'add_music', 'remove_music', 'add_app', 'remove_app', 'set_spotify_path']);

function createChallengeProof(token, nonce) {
  if (typeof token !== 'string' || typeof nonce !== 'string' || !/^[a-f0-9]{32}$/i.test(nonce)) throw new Error('Desafio de autenticação inválido.');
  return crypto.createHmac('sha256', token).update(nonce.toLowerCase(), 'ascii').digest('hex');
}

async function executeBridgeRequest(data, invoke, context = {}) {
  if (!data || data.type !== 'request' || typeof data.id !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(data.id)) throw new Error('Solicitação JARVIS NODE inválida.');
  if (data.op === 'command') {
    if (typeof data.message !== 'string' || !data.message.trim() || data.message.length > 2000) throw new Error('Comando inválido ou muito longo.');
    if (WIFI_SECRET_REQUEST.test(data.message)) throw new Error('A consulta de credenciais Wi-Fi não está disponível pela interface NODE. Consulte a interface desktop, que exige confirmação local.');
    if (PRIVATE_DATA_REQUEST.test(data.message)) throw new Error('Por privacidade, consultas à Agenda e ao Gmail permanecem disponíveis apenas na interface desktop, que solicita confirmação por ação.');
    const history = Array.isArray(data.history)
      ? data.history.filter(item => item && ['user', 'assistant'].includes(item.role) && typeof item.content === 'string').slice(-6).map(item => ({ role: item.role, content: item.content.slice(0, 1000) }))
      : [];
    const result = await invoke.command(data.message.trim(), history, { onDelta: context.onDelta });
    const answer = result.text || 'O JARVIS não retornou uma resposta.';
    // A ESP32 descarta quadros acima de 4096 bytes: corta com folga para a resposta nunca se perder.
    return Buffer.byteLength(answer) > 3300 ? `${answer.slice(0, 1400)}… (resposta cortada para caber no celular)` : answer;
  }
  if (data.op === 'action') {
    if (!data.body || typeof data.body !== 'object' || !ALLOWED_ACTIONS.has(data.body.action)) throw new Error('Ação não permitida pela ponte JARVIS NODE.');
    if (data.phoneApproved !== true) throw new Error('Ação sem aprovação explícita no telefone; nada foi executado.');
    const result = await invoke.action(data.body, { source: 'phone', phoneApproved: true });
    return result.message || 'Ação concluída.';
  }
  if (data.op === 'config') {
    if (!data.body || typeof data.body !== 'object' || !CONFIG_COMMANDS.has(data.body.cmd)) throw new Error('Comando de configuração não permitido.');
    if (data.body.cmd !== 'list' && data.phoneApproved !== true) throw new Error('Alteração sem confirmação no celular; nada foi salvo.');
    if (typeof invoke.config !== 'function') throw new Error('Configuração indisponível neste CORE.');
    const result = await invoke.config(data.body);
    return JSON.stringify(result).slice(0, 3000);
  }
  throw new Error('Operação desconhecida.');
}

function startNodeBridge({ url, token, invoke, onStatus = () => {}, log = message => console.warn(`JARVIS NODE bridge: ${message}`) }) {
  if (!url) return { close() {}, get status() { return 'disabled'; }, requestPhoneApproval() { return Promise.reject(new Error('JARVIS NODE não está configurado.')); } };
  if (!token || token.length < 32) throw new Error('JARVIS_NODE_TOKEN deve ter pelo menos 32 caracteres.');
  let lastLogged = '';
  const logOnce = message => { if (message !== lastLogged) { lastLogged = message; try { log(message); } catch {} } };
  let socket = null, authenticatedSocket = null, stopped = false, timer = null, delay = 1000, status = 'connecting';
  const pendingPhoneApprovals = new Map();

  function rejectPendingPhoneApprovals(message) {
    for (const [id, entry] of pendingPhoneApprovals) {
      clearTimeout(entry.timer); pendingPhoneApprovals.delete(id);
      entry.reject(new Error(message));
    }
  }
  function requestPhoneApproval({ id = crypto.randomUUID(), description }) {
    const ws = authenticatedSocket;
    if (!ws || ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error('Celular/ESP32 desconectado; a ação foi cancelada.'));
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(id) || pendingPhoneApprovals.has(id)) return Promise.reject(new Error('Identificador de aprovação inválido ou duplicado.'));
    if (typeof description !== 'string' || !description.trim() || description.length > 500) return Promise.reject(new Error('Descrição da ação inválida.'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingPhoneApprovals.delete(id);
        reject(new Error('Tempo esgotado aguardando aprovação no telefone; nenhuma ação foi executada.'));
      }, 40000);
      pendingPhoneApprovals.set(id, { resolve, reject, timer });
      try { ws.send(JSON.stringify({ type: 'approval-request', id, description: description.trim() })); }
      catch (error) { clearTimeout(timer); pendingPhoneApprovals.delete(id); reject(new Error(error.message || 'Não foi possível solicitar aprovação ao telefone.')); }
    });
  }

  const setStatus = next => { status = next; try { onStatus(next); } catch {} };
  const connect = () => {
    if (stopped) return;
    let target;
    try {
      target = new URL(url);
      if (target.protocol !== 'ws:' || target.username || target.password || target.search || target.hash) throw new Error();
    } catch {
      setStatus('configuration-error');
      return;
    }
    setStatus('connecting');
    const ws = new WebSocket(target.href, { perMessageDeflate: false, maxPayload: 16 * 1024 });
    socket = ws;
    let authenticated = false;
    const timeout = setTimeout(() => ws.terminate(), 8000);
    // Heartbeat: detecta ESP32 reiniciado/travado (sem FIN TCP) e reconecta sozinho.
    let alive = true;
    ws.on('pong', () => { alive = true; });
    const heartbeat = setInterval(() => {
      if (!alive) { ws.terminate(); return; }
      alive = false;
      try { ws.ping(); } catch {}
    }, 15000);
    if (heartbeat.unref) heartbeat.unref();
    ws.on('message', async raw => {
      let data;
      try { data = JSON.parse(raw.toString('utf8')); } catch { return; }
      if (!authenticated) {
        if (data.type === 'challenge' && typeof data.nonce === 'string') {
          try { ws.send(JSON.stringify({ type: 'auth', role: 'core', proof: createChallengeProof(token, data.nonce) })); }
          catch { ws.close(1008, 'invalid challenge'); }
          return;
        }
        if (data.type !== 'auth-ok') { ws.close(1008, 'auth required'); return; }
        authenticated = true;
        authenticatedSocket = ws;
        clearTimeout(timeout);
        delay = 1000;
        setStatus('online');
        return;
      }
      if (data.type === 'approval-response' && typeof data.id === 'string' && typeof data.approved === 'boolean') {
        const entry = pendingPhoneApprovals.get(data.id);
        if (entry) { pendingPhoneApprovals.delete(data.id); clearTimeout(entry.timer); entry.resolve(data.approved); }
        return;
      }
      try {
        const validId = typeof data.id === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(data.id);
        // Streaming: pedaços da resposta seguem para o celular conforme ficam prontos (a resposta final continua sendo a versão oficial).
        const onDelta = text => { if (validId && typeof text === 'string' && text && ws.readyState === WebSocket.OPEN) { try { ws.send(JSON.stringify({ type: 'delta', id: data.id, text })); } catch {} } };
        const response = await executeBridgeRequest(data, invoke, { onDelta });
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'response', id: data.id, ok: true, response }));
      } catch (error) {
        if (ws.readyState === WebSocket.OPEN && typeof data.id === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(data.id)) ws.send(JSON.stringify({ type: 'response', id: data.id, ok: false, response: error.message || 'Falha ao executar a solicitação.' }));
      }
    });
    ws.on('error', error => logOnce(`falha ao conectar em ${target.host}: ${error.code || error.message}${error.code === 'ECONNREFUSED' || error.code === 'ETIMEDOUT' || error.code === 'EHOSTUNREACH' ? ' (confira o IP em JARVIS_NODE_WS_URL e se a ESP32 está ligada na mesma rede)' : ''}`));
    ws.on('unexpected-response', (_req, res) => logOnce(`a ESP32 respondeu HTTP ${res.statusCode} em vez de WebSocket (porta errada? use :81)`));
    ws.on('close', () => {
      clearTimeout(timeout); clearInterval(heartbeat);
      if (!authenticated) logOnce('a ESP32 fechou a conexão antes de autenticar (JARVIS_NODE_TOKEN diferente do secrets.h?)');
      if (socket === ws) socket = null;
      if (authenticatedSocket === ws) { authenticatedSocket = null; rejectPendingPhoneApprovals('A conexão com o celular caiu; nenhuma ação foi executada.'); }
      if (!stopped) {
        setStatus('offline');
        timer = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 30000);
      }
    });
  };
  connect();
  return {
    close() { stopped = true; clearTimeout(timer); socket?.close(); rejectPendingPhoneApprovals('Bridge encerrada; nenhuma ação foi executada.'); setStatus('stopped'); },
    requestPhoneApproval,
    get status() { return status; }
  };
}

module.exports = { startNodeBridge, executeBridgeRequest, createChallengeProof, WIFI_SECRET_REQUEST, PRIVATE_DATA_REQUEST, ALLOWED_ACTIONS };
