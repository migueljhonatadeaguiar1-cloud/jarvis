'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { chat, ollamaBaseUrl, testOllamaConnection } = require('../../server');

function listen(handler) {
  const server = http.createServer(handler);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${address.port}/v1` });
    });
  });
}
function close(server) { return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }

test('Ollama aceita apenas URL HTTP em loopback com base /v1', () => {
  assert.equal(ollamaBaseUrl('http://127.0.0.1:11434/v1'), 'http://127.0.0.1:11434/v1');
  assert.equal(ollamaBaseUrl('http://localhost:11434/v1/'), 'http://localhost:11434/v1');
  assert.equal(ollamaBaseUrl('http://[::1]:11434/v1'), 'http://[::1]:11434/v1');
  for (const url of [
    'https://127.0.0.1:11434/v1',
    'http://example.com:11434/v1',
    'http://127.0.0.1:11434/admin',
    'http://user:pass@127.0.0.1:11434/v1',
    'http://127.0.0.1:11434/v1?next=https://example.com'
  ]) assert.throws(() => ollamaBaseUrl(url), /Por segurança/);
});

test('teste de conexão lista modelos via endpoint local /v1/models', async () => {
  const { server, baseUrl } = await listen((req, res) => {
    assert.equal(req.url, '/v1/models');
    assert.equal(req.headers.authorization, undefined);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: [{ id: 'qwen3:4b' }, { id: 'llama3.2:3b' }] }));
  });
  try {
    const result = await testOllamaConnection(baseUrl, 'qwen3:4b');
    assert.deepEqual(result.models, ['qwen3:4b', 'llama3.2:3b']);
    assert.equal(result.modelInstalled, true);
  } finally { await close(server); }
});

test('chat usa Ollama local sem enviar chave nem sair do endpoint loopback', async () => {
  const previous = Object.fromEntries(['JARVIS_PROVIDER', 'OLLAMA_BASE_URL', 'OLLAMA_MODEL'].map(key => [key, process.env[key]]));
  const { server, baseUrl } = await listen(async (req, res) => {
    assert.equal(req.method, 'POST');
    assert.equal(req.url, '/v1/chat/completions');
    assert.equal(req.headers.authorization, undefined);
    let raw = ''; for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    assert.equal(body.model, 'qwen3:4b');
    assert.equal(body.messages.at(-1).content, 'Responda em português.');
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: 'Resposta de teste local.' } }] }));
  });
  process.env.JARVIS_PROVIDER = 'ollama';
  process.env.OLLAMA_BASE_URL = baseUrl;
  process.env.OLLAMA_MODEL = 'qwen3:4b';
  try {
    const result = await chat('Responda em português.');
    assert.deepEqual(result, { text: 'Resposta de teste local.', provider: 'ollama' });
  } finally {
    await close(server);
    for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
});

test('falha do Ollama selecionado não faz fallback cloud nem transmite a mensagem', async () => {
  const keys = ['JARVIS_PROVIDER', 'OLLAMA_BASE_URL', 'OLLAMA_MODEL', 'OPENAI_API_KEY'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const originalFetch = global.fetch;
  let externalRequests = 0;
  const { server, baseUrl } = await listen((req, res) => {
    res.writeHead(503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'local model unavailable' }));
  });
  process.env.JARVIS_PROVIDER = 'ollama';
  process.env.OLLAMA_BASE_URL = baseUrl;
  process.env.OLLAMA_MODEL = 'qwen3:4b';
  process.env.OPENAI_API_KEY = 'test-key-must-not-be-used';
  global.fetch = async (url, options) => {
    if (!String(url).startsWith(new URL(baseUrl).origin)) { externalRequests++; throw new Error('External request blocked by test.'); }
    return originalFetch(url, options);
  };
  try {
    await assert.rejects(chat('Esta mensagem deve permanecer local.'), /Ollama \(local\): HTTP 503/);
    assert.equal(externalRequests, 0);
  } finally {
    global.fetch = originalFetch;
    await close(server);
    for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
});

test('opção noFallback impede enviar dados privados a outro provedor cloud', async () => {
  const keys = ['JARVIS_PROVIDER', 'NVIDIA_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'DEEPSEEK_API_KEY', 'GEMINI_API_KEY', 'OPENAI_API_KEY', 'OLLAMA_MODEL', 'HERMES_API_SERVER_KEY'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const originalFetch = global.fetch;
  const requests = [];
  for (const key of keys) delete process.env[key];
  process.env.JARVIS_PROVIDER = 'nvidia';
  process.env.NVIDIA_API_KEY = 'test-nvidia-key';
  process.env.GROQ_API_KEY = 'fallback-must-not-be-used';
  global.fetch = async url => {
    requests.push(String(url));
    return { ok: false, status: 503, json: async () => ({ error: 'unavailable' }) };
  };
  try {
    await assert.rejects(chat('contexto privado de teste', [], { noFallback: true }), /NVIDIA NIM: HTTP 503/);
    assert.equal(requests.length, 1);
    assert.match(requests[0], /^https:\/\/integrate\.api\.nvidia\.com\/v1\/chat\/completions$/);
  } finally {
    global.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
});
