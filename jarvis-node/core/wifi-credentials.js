'use strict';

const { spawn } = require('child_process');

const MAX_OUTPUT = 64 * 1024;
const TIMEOUT_MS = 8000;

function runNetsh(args) {
  if (process.platform !== 'win32') return Promise.reject(new Error('A recuperação local de credenciais está disponível somente no Windows.'));
  return new Promise((resolve, reject) => {
    const child = spawn('netsh.exe', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], shell: false });
    const chunks = [];
    let total = 0, settled = false;
    const finish = (error, output) => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      error ? reject(error) : resolve(output);
    };
    const timer = setTimeout(() => { child.kill(); finish(new Error('A consulta local de Wi-Fi excedeu o tempo limite.')); }, TIMEOUT_MS);
    child.stdout.on('data', chunk => {
      total += chunk.length;
      if (total > MAX_OUTPUT) { child.kill(); finish(new Error('A resposta do utilitário do Windows excedeu o limite permitido.')); return; }
      chunks.push(chunk);
    });
    child.once('error', () => finish(new Error('Não foi possível iniciar o utilitário WLAN do Windows.')));
    child.once('close', code => {
      if (code !== 0) return finish(new Error('O Windows não conseguiu consultar os perfis WLAN armazenados.'));
      // netsh usa a página de códigos ativa do Windows. CP-1252 cobre a maioria das instalações pt-BR.
      finish(null, Buffer.concat(chunks).toString('latin1'));
    });
  });
}

function cleanProfile(value) {
  if (typeof value !== 'string') throw new Error('Informe o SSID da rede ou deixe vazio para consultar a rede atual.');
  const profile = value.trim();
  if (profile.length > 128 || /[\r\n\0]/.test(profile)) throw new Error('Nome de rede inválido.');
  return profile;
}

async function getActiveProfile() {
  const output = await runNetsh(['wlan', 'show', 'interfaces']);
  const match = output.match(/^\s*SSID\s*:\s*(.*?)\s*$/im);
  const profile = match?.[1]?.trim();
  if (!profile) throw new Error('Não consegui identificar a rede Wi-Fi atual. Informe o nome exato da rede salva.');
  return profile;
}

async function recoverSavedWifiCredential(requestedProfile = '') {
  let profile = cleanProfile(requestedProfile);
  if (!profile) profile = await getActiveProfile();
  const output = await runNetsh(['wlan', 'show', 'profile', `name=${profile}`, 'key=clear']);
  const key = output.match(/^\s*(?:Key Content|Conte[uú]do da Chave|Contenido de la clave)\s*:\s*(.*?)\s*$/im)?.[1]?.trim();
  if (!key) throw new Error('Não encontrei uma chave legível nesse perfil. A rede pode não ter senha armazenada ou o Windows não a disponibilizou.');
  return { profile, password: key };
}

module.exports = { recoverSavedWifiCredential, cleanProfile };
