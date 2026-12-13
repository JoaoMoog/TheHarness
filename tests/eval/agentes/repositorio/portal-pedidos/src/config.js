module.exports = {
  banco: {
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: 'portal',
  },
  // Pedidos acima disto precisam da aprovação do gerente comercial.
  limiteAprovacao: 50000,
  freteGratisAPartirDe: 1500,
};
