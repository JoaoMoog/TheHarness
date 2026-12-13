const repo = require('./pedidos.repository');
const { limiteAprovacao, freteGratisAPartirDe } = require('../config');

/** Desconto por volume: 5% a partir de 10 unidades do mesmo produto, 10% a partir de 50. */
function descontoPorVolume(quantidade) {
  if (quantidade >= 50) return 0.1;
  if (quantidade >= 10) return 0.05;
  return 0;
}

function calcularTotal(itens) {
  const produtos = itens.reduce((soma, item) => soma + item.preco * item.quantidade * (1 - descontoPorVolume(item.quantidade)), 0);
  const frete = produtos >= freteGratisAPartirDe ? 0 : 89.9;
  return { produtos: Math.round(produtos * 100) / 100, frete, total: Math.round((produtos + frete) * 100) / 100 };
}

async function criar(cliente, itens) {
  if (!Array.isArray(itens) || itens.length === 0) throw new Error('O pedido precisa de pelo menos um item.');
  if (cliente.bloqueado) throw new Error('Cliente bloqueado pelo financeiro.');
  const valores = calcularTotal(itens);
  const situacao = valores.total > limiteAprovacao ? 'aguardando-aprovacao' : 'aprovado';
  const id = await repo.inserir({ clienteId: cliente.id, ...valores, situacao, itens });
  return { id, ...valores, situacao };
}

async function aprovar(id, gerenteId) {
  await repo.mudarSituacao(id, 'aprovado', gerenteId);
  return { id, situacao: 'aprovado' };
}

const listarDoCliente = (clienteId) => repo.listarDoCliente(clienteId);

module.exports = { criar, aprovar, listarDoCliente, calcularTotal, descontoPorVolume };
