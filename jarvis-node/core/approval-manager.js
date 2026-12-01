'use strict';
const crypto = require('node:crypto');

// Política de aprovação:
//  - Ação pedida pelo celular: a confirmação no celular basta (o celular é a interface).
//  - Ação pedida pelo painel do PC: pede o celular se ele estiver conectado; senão confirma no próprio painel.
//  - requireDesktop=true (JARVIS_REQUIRE_DESKTOP_APPROVAL=1) restaura o modo antigo: celular E PC.
async function performWithDualApproval({ description, phoneApproved = false, requireDesktop = false, requestPhoneApproval, requestDesktopApproval, execute }) {
  let approvedSomewhere = phoneApproved === true;
  if (!approvedSomewhere && typeof requestPhoneApproval === 'function') {
    let acceptedOnPhone;
    try { acceptedOnPhone = await requestPhoneApproval({ description }); }
    catch (error) {
      if (typeof requestDesktopApproval !== 'function') throw error;
      acceptedOnPhone = null; // celular indisponível: tenta o painel do PC
    }
    if (acceptedOnPhone === true) approvedSomewhere = true;
    else if (acceptedOnPhone === false) throw new Error('Ação recusada no telefone; nada foi executado.');
  }
  if (!approvedSomewhere || requireDesktop) {
    if (typeof requestDesktopApproval !== 'function') {
      throw new Error(requireDesktop ? 'A interface desktop do JARVIS não está conectada; ação cancelada por segurança.' : 'Nenhum celular ou painel disponível para aprovar a ação; nada foi executado.');
    }
    const acceptedOnDesktop = await requestDesktopApproval({ description });
    if (acceptedOnDesktop !== true) throw new Error('Ação recusada no PC; nada foi executado.');
  }
  if (typeof execute !== 'function') throw new Error('Ação local indisponível; nada foi executado.');
  return execute();
}

function createApprovalManager({ timeoutMs = 30000, maxPending = 16 } = {}) {
  const clients = new Set();
  const pending = new Map();

  function publish(approval) {
    const frame = `event: computer-action-approval\ndata: ${JSON.stringify(approval)}\n\n`;
    for (const client of [...clients]) {
      try { client.write(frame); } catch { clients.delete(client); }
    }
  }
  function subscribe(req, res) {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      'connection': 'keep-alive',
      'x-accel-buffering': 'no'
    });
    res.write(': JARVIS approval channel ready\n\n');
    clients.add(res);
    for (const entry of pending.values()) res.write(`event: computer-action-approval\ndata: ${JSON.stringify(entry.approval)}\n\n`);
    const remove = () => clients.delete(res);
    res.once('close', remove);
    return remove;
  }
  function request({ description, id = crypto.randomUUID() }) {
    if (!clients.size) return Promise.reject(new Error('A interface desktop do JARVIS não está conectada; ação cancelada por segurança.'));
    if (pending.size >= maxPending) return Promise.reject(new Error('Fila de aprovações cheia; ação cancelada.'));
    if (typeof description !== 'string' || !description.trim() || description.length > 500) return Promise.reject(new Error('Descrição da ação inválida.'));
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(id) || pending.has(id)) return Promise.reject(new Error('Identificador de aprovação inválido ou duplicado.'));
    const approval = { id, description: description.trim(), expiresInMs: timeoutMs };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('Tempo esgotado aguardando aprovação no PC; nenhuma ação foi executada.'));
      }, timeoutMs);
      pending.set(id, { approval, timer, resolve, reject });
      publish(approval);
    });
  }
  function respond(id, approved) {
    if (typeof id !== 'string' || typeof approved !== 'boolean') throw new Error('Resposta de aprovação inválida.');
    const entry = pending.get(id);
    if (!entry) return false;
    pending.delete(id);
    clearTimeout(entry.timer);
    entry.resolve(approved);
    return true;
  }
  function close() {
    for (const [id, entry] of pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error('Canal de aprovação encerrado; nenhuma ação foi executada.'));
      pending.delete(id);
    }
    for (const client of clients) { try { client.end(); } catch {} }
    clients.clear();
  }
  return { subscribe, request, respond, close, get connectedClients() { return clients.size; }, get pendingCount() { return pending.size; } };
}

module.exports = { createApprovalManager, performWithDualApproval };
