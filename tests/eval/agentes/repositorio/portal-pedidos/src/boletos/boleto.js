const FERIADOS = ['2026-01-01', '2026-04-03', '2026-04-21', '2026-05-01', '2026-09-07', '2026-10-12', '2026-11-02', '2026-11-15', '2026-11-20', '2026-12-25'];

const diaUtil = (data) => data.getUTCDay() !== 0 && data.getUTCDay() !== 6 && !FERIADOS.includes(data.toISOString().slice(0, 10));

/** O vencimento: N dias úteis depois da emissão. */
function vencimento(emissao, diasUteis = 5) {
  const data = new Date(emissao);
  let contados = 0;
  while (contados < diasUteis) {
    data.setUTCDate(data.getUTCDate() + 1);
    if (diaUtil(data)) contados++;
  }
  return data.toISOString().slice(0, 10);
}

/** Multa de 2% e juros de 1% ao mês (pro rata por dia) depois do vencimento. */
function valorAtualizado(valor, vencidoEm, hoje) {
  const dias = Math.max(0, Math.floor((new Date(hoje) - new Date(vencidoEm)) / 86400000));
  if (dias === 0) return valor;
  return Math.round(valor * (1.02 + 0.01 * (dias / 30)) * 100) / 100;
}

module.exports = { vencimento, valorAtualizado, diaUtil };
