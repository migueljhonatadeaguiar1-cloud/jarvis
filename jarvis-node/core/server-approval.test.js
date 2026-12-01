'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { server, approvalManager } = require('../../server');

test('rota HTTP local entrega solicitação SSE e registra voto positivo desktop', async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  let request, streamed = '', resolveAction;
  const actionEvent = new Promise(resolve => { resolveAction = resolve; });
  try {
    const ready = new Promise((resolve, reject) => {
      request = http.get(`${base}/api/approvals/events`, response => {
        response.on('data', chunk => {
          streamed += chunk.toString();
          if (streamed.includes('approval channel ready')) resolve();
          if (streamed.includes('computer-action-approval') && streamed.includes('Pesquisar no Chrome')) resolveAction();
        });
      });
      request.once('error', reject);
    });
    await ready;
    assert.equal(approvalManager.connectedClients, 1);
    const decision = approvalManager.request({ id: 'http-route-approval', description: 'Pesquisar no Chrome por Elizeu Rodrigues' });
    await Promise.race([actionEvent, new Promise((_, reject) => setTimeout(() => reject(new Error('SSE approval timeout')), 1500))]);
    assert.match(streamed, /Elizeu Rodrigues/);
    const response = await fetch(`${base}/api/approvals/respond`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'http-route-approval', approved: true })
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).approved, true);
    assert.equal(await decision, true);
  } finally {
    request?.destroy();
    approvalManager.close();
    await new Promise(resolve => server.close(resolve));
  }
});
