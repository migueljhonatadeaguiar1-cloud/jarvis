'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanProfile, recoverSavedWifiCredential } = require('./wifi-credentials');

test('aceita SSID vazio para resolver a rede ativa ou um nome explícito', () => {
  assert.equal(cleanProfile(''), '');
  assert.equal(cleanProfile(' Minha Rede '), 'Minha Rede');
});

test('recusa nome de perfil inválido, longo ou com controle de linha', () => {
  assert.throws(() => cleanProfile(null), /SSID/);
  assert.throws(() => cleanProfile('x'.repeat(129)), /inválido/);
  assert.throws(() => cleanProfile('Rede\nname=outra'), /inválido/);
});

test('não executa netsh em sistemas diferentes do Windows', async () => {
  if (process.platform === 'win32') return;
  await assert.rejects(recoverSavedWifiCredential('Rede de teste'), /somente no Windows/i);
});
