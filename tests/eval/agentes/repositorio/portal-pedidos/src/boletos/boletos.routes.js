const express = require('express');
const { consultar } = require('../db');
const { valorAtualizado } = require('./boleto');

const router = express.Router();

/** Segunda via: só os boletos do próprio cliente. */
router.get('/:id/segunda-via', async (req, res) => {
  const [boleto] = await consultar('SELECT id, valor, vencimento, linha_digitavel FROM boletos WHERE id = ? AND cliente_id = ?', [req.params.id, req.cliente.id]);
  if (!boleto) return res.status(404).json({ erro: 'Boleto não encontrado.' });
  res.json({ ...boleto, valorAtualizado: valorAtualizado(boleto.valor, boleto.vencimento, new Date()) });
});

module.exports = router;
