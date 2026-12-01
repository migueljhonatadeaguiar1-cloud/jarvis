'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.LOCALAPPDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-st-'));
process.env.JARVIS_PROVIDER = 'hermes'; process.env.JARVIS_FAST_CHAT = '1'; process.env.NVIDIA_API_KEY = 'k';
process.env.HERMES_CLI_PATH = path.join(os.tmpdir(), 'nao-existe'); process.env.HERMES_PROVIDER = 'x'; process.env.HERMES_MODEL = 'y';
const { mobileAssistant } = require('../../server');
const { executeBridgeRequest } = require('./bridge-client');

const sse = pieces => new ReadableStream({
  async start(controller) {
    const enc = new TextEncoder();
    for (const piece of pieces) { controller.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`)); await new Promise(r => setTimeout(r, 25)); }
    controller.enqueue(enc.encode('data: [DONE]\n\n')); controller.close();
  }
});
const streamingFetch = pieces => async () => ({ ok: true, body: sse(pieces), json: async () => ({}) });

test('resposta da API chega em pedaços e o texto final é a soma deles', async () => {
  const original = global.fetch; const pieces = ['Senhor, ', 'posso abrir aplicativos, ', 'tocar músicas no Spotify ', 'e responder perguntas.'];
  global.fetch = streamingFetch(pieces); const got = [];
  try {
    const r = await mobileAssistant('o que você pode fazer', [], { onDelta: t => got.push(t) });
    assert.equal(r.text, pieces.join(''));
    assert.ok(got.length >= 1); assert.equal(got.join(''), pieces.join(''));
  } finally { global.fetch = original; }
});

test('chamada de ferramenta em JSON NÃO é transmitida ao celular', async () => {
  const original = global.fetch; const got = []; let n = 0;
  global.fetch = async url => {
    if (String(url).includes('duckduckgo')) return { ok: true, text: async () => '<a class="result__a" href="https://e.com/a">T</a><a class="result__snippet">S</a>' };
    n++; return n === 1 ? { ok: true, body: sse(['{"tool", "web.search", ', '"args": {"query": "x y z"}}']), json: async () => ({}) } : { ok: true, body: sse(['Resposta ', 'final em português.']), json: async () => ({}) };
  };
  try {
    const r = await mobileAssistant('explique algo', [], { onDelta: t => got.push(t) });
    assert.equal(r.text, 'Resposta final em português.');
    assert.equal(got.join(''), 'Resposta final em português.'); assert.ok(!got.join('').includes('tool'));
  } finally { global.fetch = original; }
});

test('a ponte repassa os pedaços (type: delta) antes da resposta final', async () => {
  const frames = [];
  const invoke = { command: async (msg, hist, opts) => { opts.onDelta('Olá, '); opts.onDelta('Senhor.'); return { text: 'Olá, Senhor.' }; } };
  const out = await executeBridgeRequest({ type: 'request', id: 'abc', op: 'command', message: 'oi' }, invoke, { onDelta: t => frames.push(t) });
  assert.deepEqual(frames, ['Olá, ', 'Senhor.']); assert.equal(out, 'Olá, Senhor.');
});
