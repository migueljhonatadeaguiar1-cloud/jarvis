'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getWebApp, parseOpenCommand } = require('../../public/web-app-commands');

test('reconhece pedidos para abrir Claude/Claude AI e Manus em português', () => {
  assert.deepEqual(parseOpenCommand('Abra o Claude'), { action: 'open_web_app', service: 'claude' });
  assert.deepEqual(parseOpenCommand('abrir Claude AI'), { action: 'open_web_app', service: 'claude' });
  assert.deepEqual(parseOpenCommand('abre o Manus'), { action: 'open_web_app', service: 'manus' });
  assert.deepEqual(parseOpenCommand('acesse o Manus IM'), { action: 'open_web_app', service: 'manus' });
});

test('não converte menção casual nem pedido ambíguo em ação', () => {
  assert.equal(parseOpenCommand('Gosto do Claude'), null);
  assert.equal(parseOpenCommand('Pesquise Manus no Google'), null);
  assert.equal(parseOpenCommand('Abra Claude e Manus'), null);
});

test('mapeia somente IDs allowlisted aos dois destinos fixos', () => {
  assert.deepEqual(getWebApp('claude'), { id: 'claude', label: 'Claude', url: 'https://claude.ai/new' });
  assert.deepEqual(getWebApp('MANUS'), { id: 'manus', label: 'Manus', url: 'https://manus.im/app/' });
  assert.equal(getWebApp('https://example.com'), null);
  assert.equal(getWebApp('chrome'), null);
});
