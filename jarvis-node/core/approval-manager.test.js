'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createApprovalManager } = require('./approval-manager');

function client() {
  const req = new EventEmitter(), res = new EventEmitter();
  res.frames = [];
  res.writeHead = (status, headers) => { res.status = status; res.headers = headers; };
  res.write = frame => { res.frames.push(frame); return true; };
  res.end = () => {};
  return { req, res };
}

test('aprovação é transmitida ao painel desktop e só resolve após consentimento', async () => {
  const manager = createApprovalManager({ timeoutMs: 1000 });
  const browser = client();
  manager.subscribe(browser.req, browser.res);
  const result = manager.request({ id: 'request-1', description: 'Abrir Chrome' });
  assert.match(browser.res.frames.at(-1), /computer-action-approval/);
  assert.match(browser.res.frames.at(-1), /Abrir Chrome/);
  assert.equal(manager.respond('request-1', true), true);
  assert.equal(await result, true);
  assert.equal(manager.pendingCount, 0);
  manager.close();
});

test('recusa cancela e conexão desktop ausente falha fechada', async () => {
  const manager = createApprovalManager({ timeoutMs: 1000 });
  await assert.rejects(manager.request({ description: 'Pesquisar na web' }), /interface desktop.*cancelada/);
  const browser = client(); manager.subscribe(browser.req, browser.res);
  const result = manager.request({ id: 'request-2', description: 'Pesquisar na web' });
  assert.equal(manager.respond('request-2', false), true);
  assert.equal(await result, false);
  assert.equal(manager.respond('request-2', true), false);
  manager.close();
});

test('aprovação expira sem executar e impede IDs duplicados', async () => {
  const manager = createApprovalManager({ timeoutMs: 35 });
  const browser = client(); manager.subscribe(browser.req, browser.res);
  const first = manager.request({ id: 'request-3', description: 'Abrir Chrome' });
  await assert.rejects(manager.request({ id: 'request-3', description: 'Abrir outra coisa' }), /duplicado/);
  await assert.rejects(first, /Tempo esgotado.*nenhuma ação foi executada/);
  assert.equal(manager.pendingCount, 0);
  manager.close();
});

test('modo estrito (requireDesktop) exige telefone e PC, nessa ordem', async () => {
  const { performWithDualApproval } = require('./approval-manager');
  const steps = [];
  const result = await performWithDualApproval({
    description: 'Abrir Chrome', requireDesktop: true,
    requestPhoneApproval: async request => { steps.push(['phone', request.description]); return true; },
    requestDesktopApproval: async request => { steps.push(['desktop', request.description]); return true; },
    execute: async () => { steps.push(['execute']); return 'feito'; }
  });
  assert.equal(result, 'feito');
  assert.deepEqual(steps, [['phone', 'Abrir Chrome'], ['desktop', 'Abrir Chrome'], ['execute']]);
});

test('modo estrito falha fechado sem painel desktop, mesmo com voto do telefone', async () => {
  const { performWithDualApproval } = require('./approval-manager');
  let executed = false;
  await assert.rejects(performWithDualApproval({ description: 'x', requireDesktop: true, phoneApproved: true, execute: async () => { executed = true; } }), /interface desktop/);
  await assert.rejects(performWithDualApproval({ description: 'x', requireDesktop: true, phoneApproved: true, requestDesktopApproval: async () => false, execute: async () => { executed = true; } }), /PC/);
  assert.equal(executed, false);
});

test('ação originada no celular executa só com o voto do celular, sem painel desktop', async () => {
  const { performWithDualApproval } = require('./approval-manager');
  let phoneAsked = false, executed = false;
  const result = await performWithDualApproval({
    description: 'Abrir Word', phoneApproved: true,
    requestPhoneApproval: async () => { phoneAsked = true; return true; },
    execute: async () => { executed = true; return 'ok'; }
  });
  assert.equal(result, 'ok');
  assert.equal(phoneAsked, false);
  assert.equal(executed, true);
});

test('recusa no telefone cancela e não consulta o PC', async () => {
  const { performWithDualApproval } = require('./approval-manager');
  let desktopAsked = false, executed = false;
  await assert.rejects(performWithDualApproval({
    description: 'Abrir Chrome',
    requestPhoneApproval: async () => false,
    requestDesktopApproval: async () => { desktopAsked = true; return true; },
    execute: async () => { executed = true; }
  }), /telefone/);
  assert.equal(desktopAsked, false);
  assert.equal(executed, false);
});

test('sem celular nem painel nada executa; sem celular, o painel do PC aprova', async () => {
  const { performWithDualApproval } = require('./approval-manager');
  let executed = false;
  await assert.rejects(performWithDualApproval({ description: 'x', execute: async () => { executed = true; } }), /Nenhum celular ou painel/);
  assert.equal(executed, false);
  const result = await performWithDualApproval({
    description: 'x',
    requestPhoneApproval: async () => { throw new Error('celular desconectado'); },
    requestDesktopApproval: async () => true,
    execute: async () => 'feito'
  });
  assert.equal(result, 'feito');
});

test('assinatura SSE real permanece ativa após completar o GET e recebe pedido posterior', async () => {
  const http = require('node:http');
  const manager = createApprovalManager({ timeoutMs: 1000 });
  let streamed = '';
  let resolveFrame;
  const frameReceived = new Promise(resolve => { resolveFrame = resolve; });
  const server = http.createServer((req, res) => manager.subscribe(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let request;
  try {
    const connected = new Promise((resolve, reject) => {
      request = http.get(`http://127.0.0.1:${server.address().port}/events`, res => {
        res.on('data', chunk => {
          streamed += chunk.toString();
          if (streamed.includes('approval channel ready')) resolve();
          if (streamed.includes('Pesquisar no Chrome')) resolveFrame();
        });
      });
      request.once('error', reject);
    });
    await connected;
    assert.equal(manager.connectedClients, 1);
    const pending = manager.request({ id: 'http-sse-1', description: 'Pesquisar no Chrome' }).then(value => ({ value }), error => ({ error }));
    await Promise.race([frameReceived, new Promise((_, reject) => setTimeout(() => reject(new Error('SSE frame timeout')), 1500))]);
    assert.match(streamed, /Pesquisar no Chrome/);
    manager.respond('http-sse-1', true);
    const decision = await pending;
    if (decision.error) throw decision.error;
    assert.equal(decision.value, true);
  } finally {
    request?.destroy();
    manager.close();
    await new Promise(resolve => server.close(resolve));
  }
});
