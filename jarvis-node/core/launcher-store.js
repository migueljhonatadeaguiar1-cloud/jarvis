'use strict';
// Catálogo pessoal de sites, músicas do Spotify e caminho do Spotify, gerenciado pelo celular.
// Fica no PC (não no celular): o CORE só abre o que está aqui e valida tudo antes de salvar.
const fs = require('fs');
const path = require('path');

const LIMITS = { sites: 12, music: 12 };
const norm = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

function cleanName(value, label) {
  const name = String(value || '').trim().replace(/\s+/g, ' ');
  if (!name || name.length > 40) throw new Error(`${label}: use de 1 a 40 caracteres.`);
  if (/[\u0000-\u001f<>"]/.test(name)) throw new Error(`${label}: contém caracteres não permitidos.`);
  return name;
}

function parseSiteUrl(value) {
  const raw = String(value || '').trim();
  if (!raw || raw.length > 300) throw new Error('Endereço do site vazio ou longo demais.');
  let url;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`); } catch { throw new Error('Endereço do site inválido.'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Somente endereços http:// ou https:// são aceitos.');
  if (url.username || url.password) throw new Error('O endereço não pode conter usuário ou senha.');
  if (!url.hostname.includes('.') && url.hostname !== 'localhost') throw new Error('Endereço do site inválido.');
  return url.href;
}

function parseSpotifyLink(value) {
  const raw = String(value || '').trim();
  const kinds = 'track|album|playlist|artist|episode|show';
  let match = raw.match(new RegExp(`^spotify:(${kinds}):([A-Za-z0-9]{10,30})$`));
  if (!match) {
    let url; try { url = new URL(raw); } catch { throw new Error('Cole o link completo do Spotify (open.spotify.com/…).'); }
    if (url.protocol !== 'https:' || url.hostname !== 'open.spotify.com') throw new Error('Use um link do Spotify que comece com https://open.spotify.com/ (links curtos spotify.link não são aceitos).');
    match = url.pathname.match(new RegExp(`^/(?:intl-[a-z-]+/)?(?:embed/)?(${kinds})/([A-Za-z0-9]{10,30})/?$`));
    if (!match) throw new Error('Link do Spotify não reconhecido. Use o link de uma música, álbum, playlist, artista ou podcast.');
  }
  return { type: match[1], id: match[2], uri: `spotify:${match[1]}:${match[2]}` };
}

function parseSpotifyExe(value, platform = process.platform) {
  const file = String(value || '').trim().replace(/^"|"$/g, '');
  const isAbs = platform === 'win32' ? path.win32.isAbsolute(file) : path.isAbsolute(file);
  const base = (platform === 'win32' ? path.win32 : path).basename(file).toLowerCase();
  if (!isAbs || base !== 'spotify.exe') throw new Error('Informe o caminho completo do Spotify.exe (ex.: C:\\Users\\você\\AppData\\Roaming\\Spotify\\Spotify.exe).');
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error('Não encontrei o Spotify.exe nesse caminho.');
  return file;
}

function createLauncherStore(file) {
  function read() {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      return {
        sites: Array.isArray(data.sites) ? data.sites.filter(s => s && typeof s.name === 'string' && typeof s.url === 'string') : [],
        music: Array.isArray(data.music) ? data.music.filter(m => m && typeof m.name === 'string' && typeof m.uri === 'string') : [],
        spotifyPath: typeof data.spotifyPath === 'string' ? data.spotifyPath : ''
      };
    } catch { return { sites: [], music: [], spotifyPath: '' }; }
  }
  function write(data) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temp, JSON.stringify(data, null, 2), 'utf8');
      fs.renameSync(temp, file);
    } catch (error) { throw new Error(`Não consegui gravar ${file}: ${error.code || error.message}`); }
  }
  const same = (a, b) => norm(a) === norm(b);
  return {
    read,
    file,
    addSite(name, url) {
      const data = read(), clean = cleanName(name, 'Nome do site'), href = parseSiteUrl(url);
      if (data.sites.some(s => same(s.name, clean))) throw new Error('Já existe um site com esse nome.');
      if (data.sites.length >= LIMITS.sites) throw new Error(`Limite de ${LIMITS.sites} sites atingido.`);
      data.sites.push({ name: clean, url: href }); write(data); return data.sites;
    },
    removeSite(name) {
      const data = read(), next = data.sites.filter(s => !same(s.name, name));
      if (next.length === data.sites.length) throw new Error('Site não encontrado.');
      data.sites = next; write(data); return next;
    },
    addMusic(name, link) {
      const data = read(), clean = cleanName(name, 'Nome da música'), parsed = parseSpotifyLink(link);
      if (data.music.some(m => same(m.name, clean))) throw new Error('Já existe uma música/playlist com esse nome.');
      if (data.music.length >= LIMITS.music) throw new Error(`Limite de ${LIMITS.music} músicas atingido.`);
      data.music.push({ name: clean, uri: parsed.uri, type: parsed.type }); write(data); return data.music;
    },
    removeMusic(name) {
      const data = read(), next = data.music.filter(m => !same(m.name, name));
      if (next.length === data.music.length) throw new Error('Música não encontrada.');
      data.music = next; write(data); return next;
    },
    setSpotifyPath(value) {
      const data = read();
      data.spotifyPath = value && String(value).trim() ? parseSpotifyExe(value) : '';
      write(data); return data.spotifyPath;
    },
    spotifyPath() { const p = read().spotifyPath; return p && fs.existsSync(p) ? p : ''; },
    findSite(name) { return read().sites.find(s => same(s.name, name)) || null; },
    findMusic(name) { return read().music.find(m => same(m.name, name)) || null; }
  };
}

module.exports = { createLauncherStore, parseSiteUrl, parseSpotifyLink, parseSpotifyExe, cleanName, norm, LIMITS };
