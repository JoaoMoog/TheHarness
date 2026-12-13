const express = require('express');
const service = require('./pedidos.service');
const { somenteGerente } = require('../auth/middleware');

const router = express.Router();

router.get('/', async (req, res) => {
  res.json(await service.listarDoCliente(req.cliente.id));
});

router.post('/', async (req, res) => {
  try {
    res.status(201).json(await service.criar(req.cliente, req.body.itens));
  } catch (erro) {
    res.status(400).json({ erro: erro.message });
  }
});

router.post('/:id/aprovar', somenteGerente, async (req, res) => {
  res.json(await service.aprovar(Number(req.params.id), req.cliente.id));
});

module.exports = router;
