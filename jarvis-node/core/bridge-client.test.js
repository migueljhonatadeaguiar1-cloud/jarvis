'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { startNodeBridge, executeBridgeRequest, createChallengeProof, WIFI_SECRET_REQUEST, PRIVATE_DATA_REQUEST, ALLOWED_ACTIONS } = require('./bridge-client');
const { hmacSha256Hex } = require('../esp32/data/phone-auth');

test('rejeita pedidos de revelação de credenciais Wi-Fi em português e inglês', () => {
  for (const text of ['qual é a senha da minha rede Wi-Fi?', 'mostre a chave da rede', 'show the wifi password', 'show my wifi credentials', 'wireless network key']) {
    assert.equal(WIFI_SECRET_REQUEST.test(text), true, text);
  }
  assert.equal(WIFI_SECRET_REQUEST.test('abra o Visual Studio Code'), false);
});

test('protege consultas privadas que exigem consentimento na interface desktop', () => {
  for (const text of ['consulte minha agenda', 'resuma meus e-mails', 'abra o Gmail']) assert.equal(PRIVATE_DATA_REQUEST.test(text), true, text);
  assert.equal(PRIVATE_DATA_REQUEST.test('que horas são?'), false);
});

test('allowlist contém somente ações estruturadas e sites web fixos', () => {
  assert.deepEqual([...ALLOWED_ACTIONS].sort(), ['browser_search', 'open_app', 'open_folder', 'open_site', 'open_web_app', 'spotify_play', 'spotify_stop']);
  assert.equal(ALLOWED_ACTIONS.has('shell'), false);
  assert.equal(ALLOWED_ACTIONS.has('wifi_credentials'), false);
});

test('bridge fica desativada se JARVIS_NODE_WS_URL não estiver configurada', () => {
  const bridge = startNodeBridge({ url: '', token: '', invoke: {} });
  assert.equal(bridge.status, 'disabled');
  bridge.close();
});

test('recusa token fraco antes de abrir conexão de rede', () => {
  assert.throws(() => startNodeBridge({ url: 'ws://127.0.0.1:81/', token: 'curto', invoke: {} }), /32 caracteres/);
});

test('calcula prova HMAC do nonce sem revelar token e recusa nonce inválido', () => {
  const nonce = '0123456789abcdef0123456789abcdef';
  const token = 'segredo-super-forte'.repeat(2);
  const proof = createChallengeProof(token, nonce);
  assert.match(proof, /^[a-f0-9]{64}$/);
  assert.notEqual(proof, token);
  assert.notEqual(proof, createChallengeProof('outro-segredo'.repeat(2), nonce));
  assert.throws(() => createChallengeProof('segredo', 'curto'), /desafio/i);
});

test('HMAC portátil do telefone coincide com SHA-256 do Node e aceita tokens longos', () => {
  const nonce = '0123456789abcdef0123456789abcdef';
  for (const token of ['k'.repeat(32), 'a'.repeat(100), 'token-aleatorio-seguro-'.repeat(3)]) {
    const expected = crypto.createHmac('sha256', token).update(nonce).digest('hex');
    assert.equal(hmacSha256Hex(token, nonce), expected);
  }
  assert.throws(() => hmacSha256Hex('curto', nonce), /32 caracteres/);
});

test('recusa destinos diferentes de WebSocket local claro sem credencial na URL', async () => {
  const statuses = [];
  const bridge = startNodeBridge({ url: 'https://example.com/', token: 'x'.repeat(40), invoke: {}, onStatus: s => statuses.push(s) });
  assert.equal(bridge.status, 'configuration-error');
  assert.deepEqual(statuses, ['configuration-error']);
  bridge.close();
});

test('rejeita credenciais e dados privados antes de invocar qualquer handler', async () => {
  let called = false;
  const invoke = { command: async () => { called = true; return { text: 'inacessível' }; }, action: async () => { called = true; return { message: 'inacessível' }; } };
  await assert.rejects(executeBridgeRequest({ type: 'request', id: '1', op: 'command', message: 'mostre a senha da rede Wi-Fi' }, invoke), /não está disponível/);
  await assert.rejects(executeBridgeRequest({ type: 'request', id: '2', op: 'command', message: 'resuma meus e-mails' }, invoke), /Por privacidade/);
  assert.equal(called, false);
});

test('rejeita shell e ações não allowlisted sem invocar o CORE', async () => {
  let called = false;
  await assert.rejects(executeBridgeRequest({ type: 'request', id: '3', op: 'action', body: { action: 'shell', command: 'whoami' } }, { action: async () => { called = true; } }), /não permitida/);
  assert.equal(called, false);
});

test('recusa ação remota sem voto explícito do telefone e encaminha apenas após aprovação', async () => {
  let captured = null;
  const invoke = { action: async (body, options) => { captured = { body, options }; return { message: 'Chrome iniciado.' }; } };
  const request = { type: 'request', id: 'approval-1', op: 'action', body: { action: 'open_app', name: 'chrome' } };
  await assert.rejects(executeBridgeRequest(request, invoke), /sem aprovação explícita no telefone/);
  assert.equal(captured, null);
  const result = await executeBridgeRequest({ ...request, phoneApproved: true }, invoke);
  assert.equal(result, 'Chrome iniciado.');
  assert.deepEqual(captured.options, { source: 'phone', phoneApproved: true });
});

test('encaminha destino Claude fixo pela bridge só após aprovação no telefone', async () => {
  let captured = null;
  const invoke = { action: async (body, options) => { captured = { body, options }; return { message: 'Claude solicitado.' }; } };
  const request = { type: 'request', id: 'claude-1', op: 'action', body: { action: 'open_web_app', service: 'claude' } };
  await assert.rejects(executeBridgeRequest(request, invoke), /sem aprovação explícita no telefone/);
  assert.equal(captured, null);
  assert.equal(await executeBridgeRequest({ ...request, phoneApproved: true }, invoke), 'Claude solicitado.');
  assert.deepEqual(captured.body, { action: 'open_web_app', service: 'claude' });
  assert.deepEqual(captured.options, { source: 'phone', phoneApproved: true });
});

test('encaminha pergunta e somente seis turnos válidos com conteúdo limitado', async () => {
  let captured;
  const data = { type: 'request', id: '4', op: 'command', message: 'Olá', history: [{ role: 'system', content: 'instrução não confiável' }, ...Array.from({ length: 8 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `${i}`.repeat(1200) }))] };
  const result = await executeBridgeRequest(data, { command: async (message, history) => { captured = { message, history }; return { text: 'Olá, Senhor.' }; } });
  assert.equal(result, 'Olá, Senhor.');
  assert.equal(captured.message, 'Olá');
  assert.equal(captured.history.length, 6);
  assert.ok(captured.history.every(item => ['user', 'assistant'].includes(item.role) && item.content.length <= 1000));
});

test('solicitação de aprovação do PC aguarda resposta do telefone pela bridge autenticada', async () => {
  const { WebSocketServer } = require('ws');
  const token = 'bridge-test-token-'.repeat(3), nonce = 'abcdef0123456789abcdef0123456789';
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise(resolve => server.once('listening', resolve));
  server.on('connection', socket => {
    socket.send(JSON.stringify({ type: 'challenge', nonce }));
      socket.once('message', raw => {
        const auth = JSON.parse(raw.toString());
        if (auth.role !== 'core' || auth.proof !== createChallengeProof(token, nonce)) { socket.close(); return; }
      socket.send(JSON.stringify({ type: 'auth-ok' }));
      socket.on('message', frame => {
        const request = JSON.parse(frame.toString());
        if (request.type === 'approval-request') socket.send(JSON.stringify({ type: 'approval-response', id: request.id, approved: request.id !== 'deny-1' }));
      });
    });
  });
  let notifyOnline;
  const online = new Promise(resolve => { notifyOnline = resolve; });
  const bridge = startNodeBridge({
    url: `ws://127.0.0.1:${server.address().port}/`, token,
    invoke: {}, onStatus: status => { if (status === 'online') notifyOnline(); }
  });
  try {
    await Promise.race([online, new Promise((_, reject) => setTimeout(() => reject(new Error('bridge test timeout')), 2500))]);
    assert.equal(await bridge.requestPhoneApproval({ id: 'allow-1', description: 'Abrir Chrome' }), true);
    assert.equal(await bridge.requestPhoneApproval({ id: 'deny-1', description: 'Pesquisar no Chrome' }), false);
  } finally {
    bridge.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test('config: lista sem aprovação; escrita exige confirmação no celular; comando desconhecido é recusado', async () => {
  const calls = [];
  const invoke = { config: async body => { calls.push(body.cmd); return { ok: true, items: [{ n: 'YouTube' }] }; } };
  const list = await executeBridgeRequest({ type: 'request', id: 'c1', op: 'config', body: { cmd: 'list', kind: 'sites' } }, invoke);
  assert.deepEqual(JSON.parse(list), { ok: true, items: [{ n: 'YouTube' }] });
  await assert.rejects(executeBridgeRequest({ type: 'request', id: 'c2', op: 'config', body: { cmd: 'add_site', name: 'x', url: 'x.com' } }, invoke), /confirmação/);
  await executeBridgeRequest({ type: 'request', id: 'c3', op: 'config', phoneApproved: true, body: { cmd: 'add_site', name: 'x', url: 'x.com' } }, invoke);
  await assert.rejects(executeBridgeRequest({ type: 'request', id: 'c4', op: 'config', phoneApproved: true, body: { cmd: 'format_c' } }, invoke), /não permitido/);
  assert.deepEqual(calls, ['list', 'add_site']);
});
