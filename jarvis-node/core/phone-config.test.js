'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.LOCALAPPDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-la-'));
const { phoneConfig, localAction } = require('../../server');

test('celular cadastra site e música; lista compacta cabe no limite de 4 KB da ESP32', () => {
  phoneConfig({ cmd: 'add_site', name: 'YouTube', url: 'youtube.com' });
  phoneConfig({ cmd: 'add_music', name: 'Quero te encontrar', link: 'https://open.spotify.com/track/08mG3Y1vljYA6bvDt4Wqkj' });
  const sites = phoneConfig({ cmd: 'list', kind: 'sites' }), music = phoneConfig({ cmd: 'list', kind: 'music' });
  assert.deepEqual(sites.items, [{ n: 'YouTube', h: 'youtube.com' }]);
  assert.deepEqual(music.items, [{ n: 'Quero te encontrar', h: 'track' }]);
  for (let i = 0; i < 12; i++) try { phoneConfig({ cmd: 'add_site', name: `Um site com nome bem longo numero ${i}`.slice(0, 40), url: `um-dominio-longo-${i}.exemplo.com.br` }); } catch {}
  assert.ok(Buffer.byteLength(JSON.stringify(phoneConfig({ cmd: 'list', kind: 'sites' }))) < 1500);
});

test('cadastros inválidos são recusados e remoção funciona', () => {
  assert.throws(() => phoneConfig({ cmd: 'add_site', name: 'x', url: 'javascript:alert(1)' }));
  assert.throws(() => phoneConfig({ cmd: 'add_music', name: 'x', link: 'https://evil.com/track/08mG3Y1vljYA6bvDt4Wqkj' }));
  assert.throws(() => phoneConfig({ cmd: 'add_app', name: 'Shell', path: 'C:\\Windows\\System32\\cmd.exe' }));
  assert.throws(() => phoneConfig({ cmd: 'set_spotify_path', path: '/bin/sh' }), /Spotify\.exe/);
  phoneConfig({ cmd: 'remove_site', name: 'youtube' });
  assert.equal(phoneConfig({ cmd: 'list', kind: 'sites' }).items.some(i => i.n === 'YouTube'), false);
});

test('open_site recusa site não cadastrado', async () => {
  await assert.rejects(localAction({ action: 'open_site', name: 'inexistente' }), /cadastrado|Windows/);
});
