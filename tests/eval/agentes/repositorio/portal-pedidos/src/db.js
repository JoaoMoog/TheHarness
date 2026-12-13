const mysql = require('mysql2/promise');
const { banco } = require('./config');

const pool = mysql.createPool({ ...banco, connectionLimit: 10 });

/** Sempre com parâmetros (?): nunca montar SQL juntando texto. */
async function consultar(sql, parametros = []) {
  const [linhas] = await pool.execute(sql, parametros);
  return linhas;
}

module.exports = { consultar };
