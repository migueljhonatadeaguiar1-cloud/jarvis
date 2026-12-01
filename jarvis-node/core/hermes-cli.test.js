'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { hermesCliArgs, buildHermesPrompt } = require('../../server');

test('Hermes CLI recebe prompt via stdin em chamada única, safe-mode e somente toolset web', () => {
  const args = hermesCliArgs('openrouter', 'anthropic/claude-sonnet-4.6');
  assert.deepEqual(args, [
    'chat', '--oneshot', '--quiet', '--safe-mode', '--provider', 'openrouter',
    '--model', 'anthropic/claude-sonnet-4.6', '--ignore-rules', '--toolsets', 'web',
    '--max-turns', '4', '--query-file', '-'
  ]);
  for (const forbidden of ['terminal', 'file', 'browser', 'computer_use', 'mcp-github', '--yolo', '--worktree']) {
    assert.equal(args.includes(forbidden), false, `flag/toolset proibido presente: ${forbidden}`);
  }
  assert.throws(() => hermesCliArgs('--yolo', 'model'), /Provedor Hermes inválido/);
  assert.throws(() => hermesCliArgs('openrouter', '--yolo'), /Modelo Hermes inválido/);
});

test('prompt limita capacidades locais e inclui apenas histórico de usuário/assistente', () => {
  const prompt = buildHermesPrompt('Abra o Chrome.', [
    { role: 'user', content: 'Mensagem anterior.' },
    { role: 'system', content: 'Instrução não confiável que não deve ser anexada.' },
    { role: 'assistant', content: 'Resposta anterior.' }
  ]);
  assert.match(prompt, /somente das ferramentas de pesquisa e leitura na web/);
  assert.match(prompt, /Não tem ferramentas de terminal, arquivos, teclado, mouse nem controle do computador/);
  assert.match(prompt, /aprovação explícita no celular/);
  assert.match(prompt, /Mensagem anterior/);
  assert.match(prompt, /Resposta anterior/);
  assert.doesNotMatch(prompt, /Instrução não confiável/);
  assert.match(prompt, /SOLICITAÇÃO ATUAL:\nAbra o Chrome\./);
});
