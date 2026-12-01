'use strict';
(function attachWebAppCommands(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.JarvisWebAppCommands = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null), function createWebAppCommands() {
  const WEB_APPS = Object.freeze({
    claude: Object.freeze({ id: 'claude', label: 'Claude', url: 'https://claude.ai/new' }),
    manus: Object.freeze({ id: 'manus', label: 'Manus', url: 'https://manus.im/app/' })
  });

  function normalize(text) {
    return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  function getWebApp(id) {
    return typeof id === 'string' ? WEB_APPS[id.trim().toLowerCase()] || null : null;
  }

  function parseOpenCommand(text) {
    const normalized = normalize(text);
    if (!/\b(?:abra|abre|abrir|inicie|iniciar|execute|executar|acesse|acessar)\b/.test(normalized)) return null;
    const asksClaude = /\bclaude(?:\s+(?:ai|ia))?\b/.test(normalized);
    const asksManus = /\bmanus(?:\s+im)?\b/.test(normalized);
    if (asksClaude === asksManus) return null;
    return { action: 'open_web_app', service: asksClaude ? 'claude' : 'manus' };
  }

  return { WEB_APPS, getWebApp, normalize, parseOpenCommand };
});
