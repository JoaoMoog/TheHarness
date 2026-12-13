const express = require('express');
const { autenticar } = require('./auth/middleware');
const pedidos = require('./pedidos/pedidos.routes');
const boletos = require('./boletos/boletos.routes');

const app = express();
app.use(express.json());
app.use(autenticar);
app.use('/pedidos', pedidos);
app.use('/boletos', boletos);

app.listen(process.env.PORT || 3000);
