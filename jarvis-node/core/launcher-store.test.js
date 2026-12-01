'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { createLauncherStore, parseSiteUrl, parseSpotifyLink, parseSpotifyExe } = require('./launcher-store');
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-')), 'launcher.json');

test('sites: normaliza, recusa esquemas perigosos e credenciais', () => {
  assert.equal(parseSiteUrl('youtube.com'), 'https://youtube.com/');
  assert.equal(parseSiteUrl('http://exemplo.com/a?b=1'), 'http://exemplo.com/a?b=1');
  for (const bad of ['javascript:alert(1)', 'file:///C:/Windows', 'https://user:pass@site.com', 'semponto', '', '--kiosk']) assert.throws(() => parseSiteUrl(bad), /inválido|aceitos|usuário|vazio/);
});

test('Spotify: aceita links web (com intl) e URIs; recusa o resto', () => {
  assert.deepEqual(parseSpotifyLink('https://open.spotify.com/track/08mG3Y1vljYA6bvDt4Wqkj?si=abc'), { type: 'track', id: '08mG3Y1vljYA6bvDt4Wqkj', uri: 'spotify:track:08mG3Y1vljYA6bvDt4Wqkj' });
  assert.equal(parseSpotifyLink('https://open.spotify.com/intl-pt/playlist/37i9dQZF1DXcBWIGoYBM5M').uri, 'spotify:playlist:37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(parseSpotifyLink('spotify:album:1A2B3C4D5E6F7G8H9I0J1K').type, 'album');
  for (const bad of ['https://evil.com/track/08mG3Y1vljYA6bvDt4Wqkj', 'https://spotify.link/abc', 'http://open.spotify.com/track/08mG3Y1vljYA6bvDt4Wqkj', 'musica', 'https://open.spotify.com/user/abc']) assert.throws(() => parseSpotifyLink(bad));
});

test('caminho do Spotify: só Spotify.exe existente', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-')), exe = path.join(dir, 'Spotify.exe'), other = path.join(dir, 'cmd.exe');
  fs.writeFileSync(exe, ''); fs.writeFileSync(other, '');
  assert.equal(parseSpotifyExe(exe, process.platform), process.platform === 'win32' ? exe : exe);
  assert.throws(() => parseSpotifyExe(other), /Spotify\.exe/);
  assert.throws(() => parseSpotifyExe(path.join(dir, 'Nada', 'Spotify.exe')), /Não encontrei/);
  assert.throws(() => parseSpotifyExe('Spotify.exe'), /caminho completo/);
});

test('store: adiciona, acha sem acento/caixa, bloqueia duplicado e remove', () => {
  const s = createLauncherStore(tmp());
  s.addSite('YouTube', 'youtube.com'); s.addMusic('Quero Te Encontrar', 'https://open.spotify.com/track/08mG3Y1vljYA6bvDt4Wqkj');
  assert.equal(s.findSite('youtube').url, 'https://youtube.com/');
  assert.equal(s.findMusic('quero te encontrar').uri, 'spotify:track:08mG3Y1vljYA6bvDt4Wqkj');
  assert.throws(() => s.addSite('YOUTUBE', 'youtube.com'), /Já existe/);
  s.removeSite('youtube'); assert.equal(s.findSite('YouTube'), null);
  assert.throws(() => s.removeSite('nada'), /não encontrado/);
});

test('store: limite de itens e arquivo corrompido não quebra', () => {
  const file = tmp(); const s = createLauncherStore(file);
  for (let i = 0; i < 12; i++) s.addSite(`Site ${i}`, `site${i}.com`);
  assert.throws(() => s.addSite('Extra', 'extra.com'), /Limite/);
  fs.writeFileSync(file, '{lixo'); assert.deepEqual(s.read().sites, []);
});

test('falha ao gravar gera erro legível com o caminho do arquivo', () => {
  const blocker = tmp(); fs.writeFileSync(blocker, 'x');
  const s = createLauncherStore(path.join(blocker, 'launcher.json')); // pasta "dentro de um arquivo": impossível gravar
  assert.throws(() => s.addSite('A', 'a.com'), /Não consegui gravar .*launcher\.json/);
});
