const { consultar } = require('../db');

function buscarPorDocumento(documento) {
  return consultar('SELECT id, nome, documento, bloqueado FROM clientes WHERE documento = ?', [documento.replace(/\D/g, '')]);
}

/** O financeiro bloqueia o cliente com boleto vencido há mais de 30 dias. */
function bloquear(clienteId, motivo) {
  return consultar('UPDATE clientes SET bloqueado = 1, motivo_bloqueio = ? WHERE id = ?', [motivo, clienteId]);
}

module.exports = { buscarPorDocumento, bloquear };
