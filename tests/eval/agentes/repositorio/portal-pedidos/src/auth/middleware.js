const { verificarToken } = require('./token');

/** Toda rota exige o token do portal; o cliente logado fica em req.cliente. */
async function autenticar(req, res, next) {
  const cabecalho = req.headers.authorization || '';
  const token = cabecalho.replace(/^Bearer /, '');
  try {
    req.cliente = await verificarToken(token);
    next();
  } catch {
    res.status(401).json({ erro: 'Faça login de novo.' });
  }
}

/** Só usuários internos (perfil "gerente") passam. */
function somenteGerente(req, res, next) {
  if (req.cliente?.perfil !== 'gerente') return res.status(403).json({ erro: 'Sem permissão.' });
  next();
}

module.exports = { autenticar, somenteGerente };
