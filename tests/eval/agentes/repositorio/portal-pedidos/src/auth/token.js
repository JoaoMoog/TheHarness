const crypto = require('crypto');

async function verificarToken(token) {
  if (!token) throw new Error('sem token');
  const [corpo, assinatura] = token.split('.');
  const esperado = crypto.createHmac('sha256', process.env.TOKEN_SEGREDO).update(corpo).digest('base64url');
  if (assinatura !== esperado) throw new Error('assinatura inválida');
  return JSON.parse(Buffer.from(corpo, 'base64url').toString('utf8'));
}

module.exports = { verificarToken };
