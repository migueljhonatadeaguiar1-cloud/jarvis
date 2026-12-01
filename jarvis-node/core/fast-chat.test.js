'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.LOCALAPPDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-fc-'));
process.env.JARVIS_PROVIDER = 'hermes';
process.env.HERMES_CLI_PATH = path.join(os.tmpdir(), 'nao-existe-hermes');
process.env.HERMES_PROVIDER = 'x'; process.env.HERMES_MODEL = 'y';
const { mobileAssistant, needsLiveWeb } = require('../../server');

test('needsLiveWeb separa conhecimento geral de dados ao vivo', () => {
  assert.equal(needsLiveWeb('Quanto é 15% de 240?'), false);
  assert.equal(needsLiveWeb('Explique o que é uma API REST'), false);
  assert.equal(needsLiveWeb('Qual a cotação do dólar hoje?'), true);
  assert.equal(needsLiveWeb('pesquise sobre o Spotify'), true);
});

test('com JARVIS_FAST_CHAT=1 pergunta simples vai direto ao provedor de API, sem Hermes', async () => {
  process.env.JARVIS_FAST_CHAT = '1'; process.env.NVIDIA_API_KEY = 'k';
  const original = global.fetch; let calls = 0;
  global.fetch = async () => { calls++; return { ok: true, json: async () => ({ choices: [{ message: { content: 'resposta rápida' } }] }) }; };
  try {
    const r = await mobileAssistant('Quanto é 15% de 240?', []);
    assert.equal(r.text, 'resposta rápida'); assert.equal(calls, 1);
  } finally { global.fetch = original; }
});

test('pergunta com dados ao vivo e fast desligado usam o Hermes (aqui indisponível → erro claro)', async () => {
  const original = global.fetch; global.fetch = async () => { throw new Error('sem rede no teste'); };
  try {
    process.env.JARVIS_FAST_CHAT = '1';
    await assert.rejects(mobileAssistant('qual a cotação do dólar hoje', []), /Hermes|executável|iniciar/i);
    process.env.JARVIS_FAST_CHAT = '0';
    await assert.rejects(mobileAssistant('quanto é 2+2', []), /Hermes|iniciar/i);
  } finally { global.fetch = original; }
});
