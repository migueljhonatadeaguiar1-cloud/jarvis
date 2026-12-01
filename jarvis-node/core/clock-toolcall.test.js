'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.LOCALAPPDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-ct-'));
process.env.JARVIS_PROVIDER = 'hermes'; process.env.JARVIS_FAST_CHAT = '1'; process.env.NVIDIA_API_KEY = 'k';
process.env.HERMES_CLI_PATH = path.join(os.tmpdir(), 'nao-existe-hermes'); process.env.HERMES_PROVIDER = 'x'; process.env.HERMES_MODEL = 'y';
const { mobileAssistant, localFactAnswer, looksLikeToolCall, systemPromptNow } = require('../../server');

const NOW = new Date('2026-11-21T17:32:00Z'); // 14:32 em Brasília

test('hora e data vêm do relógio do PC', () => {
  assert.match(localFactAnswer('que horas são?', NOW).text, /são 14h32 \(horário de Brasília\)/);
  assert.match(localFactAnswer('Qual é a hora', NOW).text, /14h32/);
  const both = localFactAnswer('que dia é hoje', NOW).text;
  assert.match(both, /sábado, 21 de novembro de 2026/);
  assert.match(localFactAnswer('que horas são e que dia é hoje', NOW).text, /14h32.*sábado/);
});

test('perguntas sobre outros assuntos com "hora" não são sequestradas', () => {
  assert.equal(localFactAnswer('que horas começa o jogo do Brasil?', NOW), null);
  assert.equal(localFactAnswer('que horas são em Tóquio', NOW), null);
  assert.equal(localFactAnswer('explique o que é um relógio atômico', NOW), null);
});

test('prompt de sistema inclui data/hora e proíbe chamadas de ferramenta em texto', () => {
  const p = systemPromptNow(NOW);
  assert.match(p, /21 de novembro de 2026, 14:32/); assert.match(p, /NUNCA escreva chamadas de ferramenta/);
});

test('detecta a chamada de ferramenta vazada (exemplo real) e ignora texto normal', () => {
  assert.equal(looksLikeToolCall('{"tool", "web.search", "args": {"query": "horário atual Brasil UTC-3 agora", "max_results": 5}}'), true);
  assert.equal(looksLikeToolCall('{"tool":"web.search","args":{"query":"x"}}'), true);
  assert.equal(looksLikeToolCall('Senhor, a capital da França é Paris.'), false);
  assert.equal(looksLikeToolCall('Use {"name": 1} em JSON.'), false);
});

test('mobileAssistant: hora responde sem IA; chamada vazada vira pesquisa + resposta real', async () => {
  const original = global.fetch; const calls = [];
  global.fetch = async (url, init) => {
    calls.push(String(url));
    if (String(url).includes('duckduckgo')) return { ok: true, text: async () => '<a class="result__a" href="https://exemplo.com/a">Resultado Teste</a><a class="result__snippet">O Brasil tem 5 mil municípios.</a>' };
    const n = calls.filter(u => u.includes('/chat/completions')).length;
    return { ok: true, json: async () => ({ choices: [{ message: { content: n === 1 ? '{"tool", "web.search", "args": {"query": "quantos municipios tem o brasil", "max_results": 5}}' : 'Senhor, o Brasil possui cerca de 5 mil municípios.' } }] }) };
  };
  try {
    const t = await mobileAssistant('que horas são', []); assert.match(t.text, /Senhor, são \d+h\d\d/); assert.equal(calls.length, 0);
    const r = await mobileAssistant('explique quantos municipios existem', []);
    assert.equal(r.text, 'Senhor, o Brasil possui cerca de 5 mil municípios.');
    assert.equal(calls.filter(u => u.includes('duckduckgo')).length, 1);
    assert.equal(calls.filter(u => u.includes('/chat/completions')).length, 2);
  } finally { global.fetch = original; }
});

test('resposta longa é cortada abaixo do limite de 4096 bytes da ESP32', async () => {
  const original = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: 'áéíóú '.repeat(2000) } }] }) });
  try { const r = await mobileAssistant('conte uma historia longa', []); assert.ok(Buffer.byteLength(r.text) < 3400); assert.match(r.text, /cortada/); }
  finally { global.fetch = original; }
});
