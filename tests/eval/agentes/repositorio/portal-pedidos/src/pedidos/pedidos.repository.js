const { consultar } = require('../db');

async function inserir(pedido) {
  const linhas = await consultar(
    'INSERT INTO pedidos (cliente_id, produtos, frete, total, situacao) VALUES (?, ?, ?, ?, ?)',
    [pedido.clienteId, pedido.produtos, pedido.frete, pedido.total, pedido.situacao],
  );
  for (const item of pedido.itens) {
    await consultar('INSERT INTO pedido_itens (pedido_id, produto_id, quantidade, preco) VALUES (?, ?, ?, ?)', [linhas.insertId, item.produtoId, item.quantidade, item.preco]);
  }
  return linhas.insertId;
}

function listarDoCliente(clienteId) {
  return consultar('SELECT id, total, situacao, criado_em FROM pedidos WHERE cliente_id = ? ORDER BY criado_em DESC LIMIT 100', [clienteId]);
}

function mudarSituacao(id, situacao, por) {
  return consultar('UPDATE pedidos SET situacao = ?, aprovado_por = ? WHERE id = ?', [situacao, por, id]);
}

module.exports = { inserir, listarDoCliente, mudarSituacao };
